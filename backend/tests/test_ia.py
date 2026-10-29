"""Testes da Etapa 11: assistente de IA para gestão.

Nenhum teste chama o Groq de verdade. O Groq é simulado com
httpx.MockTransport, injetado no lugar da dependência obter_cliente_http_ia,
e cada teste programa as respostas que o modelo vai dar.
"""

from __future__ import annotations

import ast
import dataclasses
import json
import logging
import pathlib
import re
import threading
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import httpx
import jwt
import pytest
from cryptography.fernet import Fernet

from app import config as modulo_config
from app.db import criar_conexao
from app.erros import Conflito
from app.modulos.agenda.horarios_livres import intervalos_livres
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.agenda.schemas import AgendamentoCriar
from app.modulos.agenda.servico import ServicoAgenda
from app.modulos.configuracao.repositorio import RepositorioHorarioAtendimento
from app.modulos.financeiro.repositorio import RepositorioCobranca
from app.modulos.ia import repositorio as modulo_repositorio_ia
from app.modulos.ia import router as router_ia
from app.modulos.ia.funcoes import (
    AVISO_SEM_FILTRO_DE_PACIENTE,
    DESCRICAO_DAS_FUNCOES,
    FUNCOES_COM_FILTRO_DE_PACIENTE,
    REGRA_HORARIOS_LIVRES,
    REGRA_PACIENTE_NO_PARAMETRO,
    REGRA_PERIODOS,
    REGRA_SEM_TERMO_TECNICO,
    REGRA_SUGESTAO_SEMPRE,
    TEXTO_AGENDAMENTO_SEM_PACIENTE,
    TEXTO_CANCELAMENTO_SEM_PACIENTE,
    TEXTO_PACIENTE_NAO_IDENTIFICADO,
    REGRA_TEXTO_SIMPLES,
    Contexto,
    executar,
    instrucao_de_sistema,
)
from app.modulos.ia.groq import TEMPO_LIMITE_SEGUNDOS, obter_cliente_http_ia
from app.modulos.ia.schemas import AprovacaoAgendamento
from app.modulos.ia.servico import RESPOSTA_FORA_DE_ESCOPO, ServicoAssistente
from app.modulos.pacientes.repositorio import RepositorioPaciente
from app.seguranca.token import (
    MENSAGEM_PROPOSTA_INVALIDA,
    MENSAGEM_PROPOSTA_VENCIDA,
    MENSAGEM_TOKEN_INVALIDO,
    criar_proposta,
    criar_token,
    ler_proposta,
)
from app.tempo import hoje, periodos_de_referencia
from tests.test_agenda import (  # noqa: F401  (c é fixture)
    SEGUNDA,
    _esperar_bloqueio,
    c,
    gravar,
    local,
    logado,
)
from tests.test_clinico import sessao_ok
from tests.test_pacientes import gravar_paciente
from tests.test_usuarios import (  # noqa: F401  (cliente é fixture)
    cliente,
    token_de,
)

ID_INEXISTENTE = "00000000-0000-0000-0000-000000000000"
MODELO = "openai/gpt-oss-120b"
FUSO = ZoneInfo("America/Sao_Paulo")


# --------------------------------------------------------------------------
# Groq simulado
# --------------------------------------------------------------------------


def _resposta_do_modelo(mensagem: dict, entrada: int, saida: int) -> httpx.Response:
    return httpx.Response(200, json={
        "id": "resposta",
        "object": "chat.completion",
        "choices": [{"index": 0, "message": mensagem, "finish_reason": "stop"}],
        "usage": {"prompt_tokens": entrada, "completion_tokens": saida,
                  "total_tokens": entrada + saida},
    })


def chama(nome: str, *, entrada=100, saida=20, **argumentos):
    """O modelo chama uma função."""
    def responder(requisicao):
        return _resposta_do_modelo({
            "role": "assistant", "content": None,
            "tool_calls": [{"id": "chamada-1", "type": "function",
                            "function": {"name": nome, "arguments": json.dumps(argumentos)}}],
        }, entrada, saida)
    return responder


def chama_duas(entrada=100, saida=20):
    """O modelo chama duas funções de uma vez, apesar da instrução."""
    def responder(requisicao):
        return _resposta_do_modelo({
            "role": "assistant", "content": None,
            "tool_calls": [
                {"id": "chamada-1", "type": "function",
                 "function": {"name": "cobrancas_pendentes", "arguments": "{}"}},
                {"id": "chamada-2", "type": "function",
                 "function": {"name": "resumo_financeiro",
                              "arguments": '{"de": "2026-01-01", "ate": "2026-01-31"}'}},
            ],
        }, entrada, saida)
    return responder


def texto(conteudo: str = "Resposta redigida pelo modelo.", *, entrada=150, saida=30):
    def responder(requisicao):
        return _resposta_do_modelo({"role": "assistant", "content": conteudo}, entrada, saida)
    return responder


def com_status(codigo: int):
    def responder(requisicao):
        return httpx.Response(codigo, json={"error": {"message": "falha simulada"}})
    return responder


def lento(requisicao):
    raise httpx.ReadTimeout("Groq lento", request=requisicao)


def fora_do_ar(requisicao):
    raise httpx.ConnectError("Groq fora do ar", request=requisicao)


def invalida(requisicao):
    return httpx.Response(200, content=b"isto nao e json")


class GroqFalso:
    """Imita o endpoint de chat do Groq. Cada chamada consome a próxima resposta do roteiro.

    Guarda cada requisição recebida, para os testes inspecionarem o que saiu do
    sistema.
    """

    def __init__(self) -> None:
        self.requisicoes: list[httpx.Request] = []
        self.roteiro: list = []

    def programar(self, *respostas) -> None:
        self.roteiro.extend(respostas)

    def __call__(self, requisicao: httpx.Request) -> httpx.Response:
        self.requisicoes.append(requisicao)
        assert self.roteiro, "O teste não programou a resposta do modelo."
        return self.roteiro.pop(0)(requisicao)

    def corpos(self) -> list[dict]:
        return [json.loads(r.content) for r in self.requisicoes]

    def resultado_enviado(self) -> dict:
        """A mensagem tool da última segunda chamada: o que a função mandou ao modelo."""
        mensagem = self.corpos()[-1]["messages"][-1]
        assert mensagem["role"] == "tool"
        return json.loads(mensagem["content"])


@pytest.fixture
def ia_ligada(monkeypatch):
    ligada = dataclasses.replace(modulo_config.config, ia_chave_api="chave-de-teste")
    monkeypatch.setattr(modulo_config, "config", ligada)
    return ligada


@pytest.fixture
def groq(cliente, ia_ligada):
    """Groq simulado, no lugar do cliente HTTP de verdade."""
    falso = GroqFalso()

    def cliente_http():
        with httpx.Client(transport=httpx.MockTransport(falso)) as http:
            yield http

    cliente.app.dependency_overrides[obter_cliente_http_ia] = cliente_http
    return falso


# --------------------------------------------------------------------------
# Apoio
# --------------------------------------------------------------------------


def perguntar(cliente, quem, pergunta="Como está minha agenda?", mencoes=None):
    return cliente.post(
        "/api/ia/perguntas", json={"texto": pergunta, "mencoes": mencoes or {}},
        headers=token_de(quem),
    )


def perguntar_ok(cliente, quem, pergunta="Como está minha agenda?", mencoes=None) -> dict:
    resposta = perguntar(cliente, quem, pergunta, mencoes)
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def consultar(cliente, groq, quem, funcao: str, **argumentos) -> dict:
    """Pergunta em que o modelo chama a função e depois redige a resposta."""
    groq.programar(chama(funcao, **argumentos), texto())
    return perguntar_ok(cliente, quem)


def no_formato(momento: datetime) -> str:
    """Data e hora no formato que o modelo usa: AAAA-MM-DDTHH:MM, no horário da clínica."""
    return momento.astimezone(FUSO).strftime("%Y-%m-%dT%H:%M")


def sugerir_agendamento(cliente, groq, c, inicio: datetime, *, quem=None, paciente=None):
    paciente = paciente or c.paciente
    groq.programar(
        chama("sugerir_agendamento", paciente="P1", inicio=no_formato(inicio),
              modalidade="presencial"),
        texto("Enviei a sugestão para você aprovar."),
    )
    return perguntar_ok(cliente, quem or c.ana, "Marque @P1 na segunda às 9h",
                        {"P1": str(paciente["id"])})


def sugerir_cancelamento(cliente, groq, c, inicio: datetime, *, quem=None):
    groq.programar(
        chama("sugerir_cancelamento", paciente="P1", inicio=no_formato(inicio)),
        texto("Enviei a sugestão de cancelamento para você aprovar."),
    )
    return perguntar_ok(cliente, quem or c.ana, "Cancele o horário de @P1",
                        {"P1": str(c.paciente["id"])})


def corpo_agendamento(sugestao: dict, **mudancas) -> dict:
    proposta = sugestao["sugestao"]["proposta"]
    dados = {
        "tipo": "agendamento",
        "token": sugestao["sugestao"]["token"],
        "paciente_id": proposta["paciente_id"],
        "inicio": proposta["inicio"],
        "modalidade": proposta["modalidade"],
    }
    dados.update(mudancas)
    return dados


def corpo_cancelamento(sugestao: dict, **mudancas) -> dict:
    dados = {
        "tipo": "cancelamento",
        "token": sugestao["sugestao"]["token"],
        "agendamento_id": sugestao["sugestao"]["proposta"]["agendamento_id"],
        "origem": "profissional",
    }
    dados.update(mudancas)
    return dados


def aprovar(cliente, quem, interacao_id, corpo_json: dict):
    return cliente.post(f"/api/ia/sugestoes/{interacao_id}/aprovar", json=corpo_json,
                        headers=token_de(quem))


def descartar(cliente, quem, interacao_id):
    return cliente.post(f"/api/ia/sugestoes/{interacao_id}/descartar", headers=token_de(quem))


def interacoes(conexao) -> list[dict]:
    with conexao.cursor() as cursor:
        cursor.execute("SELECT * FROM interacao_ia ORDER BY solicitado_em, id")
        linhas = cursor.fetchall()
    conexao.commit()
    return linhas


def interacao(conexao, interacao_id) -> dict:
    with conexao.cursor() as cursor:
        cursor.execute("SELECT * FROM interacao_ia WHERE id = %s", (interacao_id,))
        linha = cursor.fetchone()
    conexao.commit()
    return linha


def auditoria_completa(conexao) -> list[dict]:
    with conexao.cursor() as cursor:
        cursor.execute(
            "SELECT acao, entidade, entidade_id::text, usuario_id::text, origem "
            "FROM log_auditoria ORDER BY id"
        )
        linhas = cursor.fetchall()
    conexao.commit()
    return linhas


def agendamentos_de(conexao, paciente) -> list[dict]:
    with conexao.cursor() as cursor:
        cursor.execute(
            "SELECT id, inicio, status, origem_cancelamento FROM agendamento "
            "WHERE paciente_id = %s ORDER BY inicio", (paciente["id"],),
        )
        linhas = cursor.fetchall()
    conexao.commit()
    return linhas


def gravar_atendimento(conexao, paciente, psicologo, inicio, *, status="agendado",
                       origem=None) -> str:
    """Grava direto por SQL, em qualquer status e com qualquer origem de cancelamento."""
    cancelado = status == "cancelado"
    with conexao.cursor() as cursor:
        cursor.execute(
            "INSERT INTO agendamento (paciente_id, psicologo_id, inicio, fim, modalidade, status, "
            "cancelado_em, origem_cancelamento) VALUES (%s, %s, %s, %s, 'presencial', %s, %s, %s) "
            "RETURNING id",
            (paciente["id"], psicologo["id"], inicio, inicio + timedelta(hours=1), status,
             datetime.now(timezone.utc) if cancelado else None,
             (origem or "profissional") if cancelado else None),
        )
        agendamento_id = str(cursor.fetchone()["id"])
    conexao.commit()
    return agendamento_id


def gravar_cobranca(conexao, agendamento_id, valor, *, pago=None, cancelada=False,
                    registrado_por=None) -> str:
    with conexao.cursor() as cursor:
        cursor.execute(
            "INSERT INTO cobranca (agendamento_id, valor, cancelada, motivo_cancelamento) "
            "VALUES (%s, %s, %s, %s) RETURNING id",
            (agendamento_id, Decimal(valor), cancelada,
             "isencao" if cancelada else None),
        )
        cobranca_id = str(cursor.fetchone()["id"])
        if pago:
            cursor.execute(
                "INSERT INTO pagamento (cobranca_id, valor, data_pagamento, forma_pagamento, "
                "registrado_por) VALUES (%s, %s, current_date, 'pix', %s)",
                (cobranca_id, Decimal(pago), registrado_por["id"]),
            )
    conexao.commit()
    return cobranca_id


# --------------------------------------------------------------------------
# 1. Configuração, permissões e validação da pergunta
# --------------------------------------------------------------------------


def test_sem_chave_as_rotas_respondem_503_e_o_resto_funciona(cliente, conexao, c):
    assert modulo_config.config.ia_configurada is False

    pergunta = perguntar(cliente, c.ana)
    aprovacao = aprovar(cliente, c.ana, ID_INEXISTENTE, {
        "tipo": "cancelamento", "token": "x", "agendamento_id": ID_INEXISTENTE,
        "origem": "profissional",
    })
    descarte = descartar(cliente, c.ana, ID_INEXISTENTE)

    for resposta in (pergunta, aprovacao, descarte):
        assert resposta.status_code == 503, resposta.text
        assert resposta.json() == {
            "detalhe": "O assistente de IA não está configurado neste servidor."
        }
    assert interacoes(conexao) == []
    assert cliente.get("/api/agendamentos", headers=token_de(c.ana)).status_code == 200


@pytest.mark.parametrize("perfil", ["secretaria", "admin"])
def test_secretaria_e_administrador_recebem_403(cliente, conexao, groq, c, perfil):
    quem = getattr(c, perfil)
    respostas = [
        perguntar(cliente, quem),
        aprovar(cliente, quem, ID_INEXISTENTE, {
            "tipo": "cancelamento", "token": "x", "agendamento_id": ID_INEXISTENTE,
            "origem": "profissional",
        }),
        descartar(cliente, quem, ID_INEXISTENTE),
    ]

    for resposta in respostas:
        assert resposta.status_code == 403, resposta.text
        assert resposta.json() == {"detalhe": "Só o psicólogo pode usar o assistente de IA."}
    assert groq.requisicoes == []
    assert interacoes(conexao) == []


def test_psicologo_com_acesso_administrativo_usa_o_assistente(cliente, groq, c):
    resposta = consultar(cliente, groq, c.carla, "cobrancas_pendentes")

    assert resposta["resultado"] == "respondido"


@pytest.mark.parametrize("pergunta, mensagem", [
    ("", "Escreva a pergunta."),
    ("   ", "Escreva a pergunta."),
    ("x" * 501, "A pergunta pode ter no máximo 500 caracteres."),
])
def test_pergunta_vazia_ou_longa_da_422(cliente, conexao, groq, c, pergunta, mensagem):
    resposta = perguntar(cliente, c.ana, pergunta)

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == mensagem
    assert resposta.json()["erros"][0]["campo"] == "texto"
    assert groq.requisicoes == []


def test_pergunta_com_500_caracteres_e_aceita(cliente, groq, c):
    groq.programar(texto())

    assert perguntar(cliente, c.ana, "x" * 500).status_code == 200


def test_mencao_com_marcador_invalido_da_422(cliente, groq, c):
    resposta = perguntar(cliente, c.ana, "Agenda de @Joana",
                         {"Joana": str(c.paciente["id"])})

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"].startswith("Menção inválida")
    assert groq.requisicoes == []


def test_mencao_de_paciente_inexistente_da_422_sem_chamar_o_modelo(cliente, conexao, groq, c):
    resposta = perguntar(cliente, c.ana, "Agenda de @P1", {"P1": ID_INEXISTENTE})

    assert resposta.status_code == 422
    assert resposta.json() == {"detalhe": "Um dos pacientes mencionados não foi encontrado."}
    assert groq.requisicoes == []
    assert interacoes(conexao) == []


# --------------------------------------------------------------------------
# 2. Registro de cada caso em interacao_ia
# --------------------------------------------------------------------------


def test_consulta_respondida_registra_metadados_e_auditoria(cliente, conexao, groq, c):
    groq.programar(
        chama("resumo_atendimentos", de="2026-01-01", ate="2026-01-31", entrada=100, saida=20),
        texto("Você não teve atendimentos em janeiro.", entrada=150, saida=30),
    )

    resposta = perguntar_ok(cliente, c.ana, "Quantos atendimentos tive em janeiro?")

    assert resposta["resultado"] == "respondido"
    assert resposta["texto"] == "Você não teve atendimentos em janeiro."
    assert resposta["sugestao"] is None
    assert resposta["dados"]["total"] == 0
    [linha] = interacoes(conexao)
    assert str(linha["id"]) == resposta["interacao_id"]
    assert str(linha["usuario_id"]) == str(c.ana["id"])
    assert linha["tipo_uso"] == "consulta_gestao"
    assert linha["resultado"] == "respondido"
    assert linha["funcao_chamada"] == "resumo_atendimentos"
    assert linha["modelo"] == MODELO
    assert (linha["tokens_entrada"], linha["tokens_saida"]) == (250, 50)
    assert linha["decidido_em"] is None
    assert auditoria_completa(conexao) == [{
        "acao": "criar", "entidade": "interacao_ia", "entidade_id": resposta["interacao_id"],
        "usuario_id": str(c.ana["id"]), "origem": "interface",
    }]


def test_solicitado_em_e_o_momento_em_que_a_pergunta_chegou(cliente, conexao, groq, c):
    antes = datetime.now(timezone.utc)
    groq.programar(chama("cobrancas_pendentes"), texto())

    perguntar_ok(cliente, c.ana)

    [linha] = interacoes(conexao)
    # Gravado no fim, mas com o momento da chegada, anterior ao da gravação
    with conexao.cursor() as cursor:
        cursor.execute("SELECT min(ocorrido_em) AS gravado FROM log_auditoria")
        gravado = cursor.fetchone()["gravado"]
    conexao.commit()
    assert linha["solicitado_em"] < gravado
    assert abs(linha["solicitado_em"] - antes) < timedelta(seconds=30)


def test_sugestao_fica_pendente_com_token_e_proposta_para_a_tela(cliente, conexao, groq, c):
    resposta = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    assert resposta["resultado"] == "pendente"
    assert resposta["texto"] == "Enviei a sugestão para você aprovar."
    assert resposta["dados"] == {"situacao": "enviada_para_aprovacao"}
    sugestao = resposta["sugestao"]
    assert sugestao["tipo"] == "agendamento"
    assert sugestao["proposta"] == {
        "tipo": "agendamento",
        "paciente_id": str(c.paciente["id"]),
        "paciente_nome": c.paciente["nome_completo"],
        "paciente_nome_social": None,
        "inicio": local(SEGUNDA, "09:00").isoformat(),
        "modalidade": "presencial",
    }
    assert resposta["funcao"] == "sugerir_agendamento"
    conteudo = ler_proposta(sugestao["token"])
    assert conteudo["interacao_id"] == resposta["interacao_id"]
    assert conteudo["usuario_id"] == str(c.ana["id"])
    # O token leva só ids, nunca o nome do paciente
    assert c.paciente["nome_completo"] not in json.dumps(conteudo)
    [linha] = interacoes(conexao)
    assert (linha["tipo_uso"], linha["resultado"]) == ("sugestao_agenda", "pendente")
    assert linha["funcao_chamada"] == "sugerir_agendamento"
    assert linha["decidido_em"] is None
    assert agendamentos_de(conexao, c.paciente) == []


def test_sem_funcao_a_resposta_e_fixa_e_fica_fora_de_escopo(cliente, conexao, groq, c):
    groq.programar(texto("O quadro do paciente sugere ansiedade generalizada.",
                         entrada=80, saida=15))

    resposta = perguntar_ok(cliente, c.ana, "O que você acha do quadro do paciente?")

    assert resposta["texto"] == RESPOSTA_FORA_DE_ESCOPO
    assert RESPOSTA_FORA_DE_ESCOPO == (
        "Só consigo ajudar com perguntas sobre agenda e finanças. Para agendar ou cancelar, "
        "cite o paciente com @ e informe o dia e o horário."
    )
    assert "ansiedade" not in json.dumps(resposta)
    assert resposta["resultado"] == "fora_escopo"
    assert resposta["funcao"] is None
    assert resposta["dados"] is None and resposta["sugestao"] is None
    assert len(groq.requisicoes) == 1
    [linha] = interacoes(conexao)
    assert (linha["tipo_uso"], linha["resultado"]) == ("consulta_gestao", "fora_escopo")
    assert linha["funcao_chamada"] is None
    assert (linha["tokens_entrada"], linha["tokens_saida"]) == (80, 15)


@pytest.mark.parametrize("roteiro, mensagem, tokens", [
    ([fora_do_ar],
     "O assistente não está disponível agora. Tente de novo em alguns minutos.", (None, None)),
    ([lento],
     "O assistente demorou demais para responder. Tente de novo em instantes.", (None, None)),
    ([com_status(429)],
     "O assistente atingiu o limite de uso do provedor. Tente de novo em alguns minutos.",
     (None, None)),
    ([com_status(500)],
     "O assistente não está disponível agora. Tente de novo em alguns minutos.", (None, None)),
    ([invalida],
     "O assistente devolveu uma resposta que não pôde ser usada. Tente perguntar de novo.",
     (None, None)),
    ([chama_duas(entrada=100, saida=20)],
     "O assistente devolveu uma resposta que não pôde ser usada. Tente perguntar de novo.",
     (100, 20)),
    ([chama("cobrancas_pendentes", entrada=100, saida=20),
      chama("resumo_financeiro", de="2026-01-01", ate="2026-01-31", entrada=150, saida=30)],
     "O assistente devolveu uma resposta que não pôde ser usada. Tente perguntar de novo.",
     (250, 50)),
    ([chama("apagar_tudo", entrada=100, saida=20)],
     "O assistente devolveu uma resposta que não pôde ser usada. Tente perguntar de novo.",
     (100, 20)),
    ([chama("cobrancas_pendentes", entrada=100, saida=20), lento],
     "O assistente demorou demais para responder. Tente de novo em instantes.", (100, 20)),
], ids=["fora_do_ar", "tempo_limite", "429", "500", "invalida", "duas_funcoes",
        "funcao_depois_do_resultado", "funcao_desconhecida", "segunda_chamada_lenta"])
def test_falha_do_modelo_registra_erro_e_responde_503(
    cliente, conexao, groq, c, roteiro, mensagem, tokens
):
    groq.programar(*roteiro)

    resposta = perguntar(cliente, c.ana)

    assert resposta.status_code == 503
    assert resposta.json() == {"detalhe": mensagem}
    [linha] = interacoes(conexao)
    assert (linha["tipo_uso"], linha["resultado"]) == ("consulta_gestao", "erro")
    assert linha["funcao_chamada"] is None
    assert linha["modelo"] == MODELO
    assert (linha["tokens_entrada"], linha["tokens_saida"]) == tokens
    assert [(a["acao"], a["entidade"]) for a in auditoria_completa(conexao)] == [
        ("criar", "interacao_ia")
    ]


def test_cada_chamada_tem_tempo_limite_de_20_segundos(cliente, groq, c):
    consultar(cliente, groq, c.ana, "cobrancas_pendentes")

    assert TEMPO_LIMITE_SEGUNDOS == 20
    assert len(groq.requisicoes) == 2
    for requisicao in groq.requisicoes:
        assert requisicao.extensions["timeout"] == {
            "connect": 20, "read": 20, "write": 20, "pool": 20,
        }


def test_requisicao_ao_groq_pede_uma_funcao_sem_paralelo(cliente, groq, c):
    consultar(cliente, groq, c.ana, "cobrancas_pendentes")

    primeira, segunda = groq.corpos()
    assert str(groq.requisicoes[0].url) == "https://api.groq.com/openai/v1/chat/completions"
    assert groq.requisicoes[0].headers["Authorization"] == "Bearer chave-de-teste"
    assert primeira["model"] == MODELO
    assert primeira["parallel_tool_calls"] is False
    assert primeira["tool_choice"] == "auto"
    assert segunda["tool_choice"] == "none"
    assert {f["function"]["name"] for f in primeira["tools"]} == {
        "resumo_atendimentos", "resumo_financeiro", "cobrancas_pendentes", "horarios_livres",
        "faltas_no_periodo", "sugerir_agendamento", "sugerir_cancelamento",
    }
    # Cada pergunta é independente (D-E11-4): só a instrução e a pergunta
    assert [m["role"] for m in primeira["messages"]] == ["system", "user"]
    assert [m["role"] for m in segunda["messages"]] == ["system", "user", "assistant", "tool"]


def test_instrucao_traz_a_data_de_hoje_no_fuso_da_clinica(cliente, groq, c, monkeypatch):
    """Com um fuso em que a data costuma ser diferente da UTC, a data enviada é a desse fuso."""
    fuso = "Pacific/Kiritimati"
    monkeypatch.setattr(
        modulo_config, "config",
        dataclasses.replace(modulo_config.config, fuso_horario=fuso),
    )
    groq.programar(texto())

    perguntar_ok(cliente, c.ana)

    instrucao = groq.corpos()[0]["messages"][0]
    assert instrucao["role"] == "system"
    esperado = datetime.now(ZoneInfo(fuso)).date()
    assert esperado == hoje()
    assert esperado.isoformat() in instrucao["content"]
    assert f"{esperado:%d/%m/%Y}" in instrucao["content"]
    assert fuso in instrucao["content"]


def test_periodos_de_referencia_em_datas_variadas():
    """F7: os períodos que vão ao modelo, com a semana de segunda a domingo."""
    quarta = periodos_de_referencia(date(2026, 10, 7))
    assert quarta == {
        "hoje": (date(2026, 10, 7), date(2026, 10, 7)),
        "esta semana": (date(2026, 10, 5), date(2026, 10, 11)),
        "semana passada": (date(2026, 9, 28), date(2026, 10, 4)),
        "semana que vem": (date(2026, 10, 12), date(2026, 10, 18)),
        "este mês": (date(2026, 10, 1), date(2026, 10, 31)),
        "mês passado": (date(2026, 9, 1), date(2026, 9, 30)),
        "próximos 7 dias": (date(2026, 10, 7), date(2026, 10, 13)),
    }
    # Domingo é o último dia da semana dele
    domingo = periodos_de_referencia(date(2026, 10, 11))
    assert domingo["esta semana"] == (date(2026, 10, 5), date(2026, 10, 11))
    assert domingo["semana que vem"] == (date(2026, 10, 12), date(2026, 10, 18))
    # Dia 1º de março: o mês passado é fevereiro, com 28 dias em 2026
    primeiro = periodos_de_referencia(date(2026, 3, 1))
    assert primeiro["este mês"] == (date(2026, 3, 1), date(2026, 3, 31))
    assert primeiro["mês passado"] == (date(2026, 2, 1), date(2026, 2, 28))
    # Virada de ano: em janeiro, o mês passado é dezembro do ano anterior, e a
    # semana passada atravessa o ano
    janeiro = periodos_de_referencia(date(2027, 1, 1))
    assert janeiro["mês passado"] == (date(2026, 12, 1), date(2026, 12, 31))
    assert janeiro["esta semana"] == (date(2026, 12, 28), date(2027, 1, 3))
    assert janeiro["semana passada"] == (date(2026, 12, 21), date(2026, 12, 27))
    assert janeiro["este mês"] == (date(2027, 1, 1), date(2027, 1, 31))


def test_instrucao_leva_os_periodos_calculados_na_data_da_pergunta(cliente, groq, c, monkeypatch):
    """F7: a mesma pergunta sobre "esta semana" sempre recebe as mesmas datas."""
    monkeypatch.setattr("app.modulos.ia.servico.hoje", lambda: date(2026, 10, 7))
    groq.programar(texto())

    perguntar_ok(cliente, c.ana, "Quantos atendimentos tive essa semana?")

    instrucao = groq.corpos()[0]["messages"][0]["content"]
    assert "Hoje é quarta-feira, 07/10/2026 (2026-10-07)" in instrucao
    for linha in (
        "- hoje: de 2026-10-07 a 2026-10-07",
        "- esta semana: de 2026-10-05 a 2026-10-11",
        "- semana passada: de 2026-09-28 a 2026-10-04",
        "- semana que vem: de 2026-10-12 a 2026-10-18",
        "- este mês: de 2026-10-01 a 2026-10-31",
        "- mês passado: de 2026-09-01 a 2026-09-30",
        "- próximos 7 dias: de 2026-10-07 a 2026-10-13",
    ):
        assert linha in instrucao
    assert REGRA_PERIODOS in instrucao


def test_instrucao_pede_o_paciente_no_parametro_e_sugestao_sempre(cliente, groq, c):
    """0.22.0: o paciente citado vai no parâmetro "paciente"; pedido de agendamento ou
    cancelamento sempre chama a sugestão; nada de "marcador" nem @P1 de exemplo."""
    groq.programar(texto())

    perguntar_ok(cliente, c.ana)

    instrucao = groq.corpos()[0]["messages"][0]["content"]
    assert REGRA_PACIENTE_NO_PARAMETRO in instrucao
    assert REGRA_SUGESTAO_SEMPRE in instrucao
    assert REGRA_SEM_TERMO_TECNICO in instrucao
    assert '"citar o paciente com @"' in instrucao
    # A frase antiga, que fazia o modelo desistir de chamar função, saiu
    assert "não filtram por paciente" not in instrucao


def test_parametro_paciente_e_opcional_nas_funcoes():
    """O "paciente" é opcional nas quatro funções filtráveis e nas duas sugestões."""
    parametros = {f["function"]["name"]: f["function"]["parameters"] for f in DESCRICAO_DAS_FUNCOES}
    for nome in (*FUNCOES_COM_FILTRO_DE_PACIENTE, "sugerir_agendamento", "sugerir_cancelamento"):
        assert "paciente" in parametros[nome]["properties"], nome
        assert "paciente" not in parametros[nome]["required"], nome
        # Aceita null: o modelo manda "paciente": null sem paciente citado (0.23.1)
        assert parametros[nome]["properties"]["paciente"]["type"] == ["string", "null"], nome
    assert "paciente" not in parametros["horarios_livres"]["properties"]
    assert parametros["sugerir_agendamento"]["required"] == ["inicio", "modalidade"]


# --------------------------------------------------------------------------
# Filtro por paciente (0.22.0)
# --------------------------------------------------------------------------

_SEMANA = {"de": "2026-01-05", "ate": "2026-01-11"}


@pytest.fixture
def dois_pacientes(conexao, c):
    """Na semana de 05/01/2026: da Ana com o paciente, da Ana com outro e do Bruno com o
    paciente. Só o primeiro conta no filtro."""
    outro = gravar_paciente(conexao, nome="Bianca Torres")
    do_paciente = gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(5, "09:00"),
                                     status="realizado")
    falta_do_paciente = gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(6, "09:00"),
                                           status="falta")
    do_outro = gravar_atendimento(conexao, outro, c.ana, _em_janeiro(7, "09:00"),
                                  status="realizado")
    falta_do_outro = gravar_atendimento(conexao, outro, c.ana, _em_janeiro(8, "09:00"),
                                        status="falta")
    do_bruno = gravar_atendimento(conexao, c.paciente, c.bruno, _em_janeiro(5, "10:00"),
                                  status="realizado")
    gravar_cobranca(conexao, do_paciente, "150.00")
    gravar_cobranca(conexao, falta_do_paciente, "75.00")
    gravar_cobranca(conexao, do_outro, "200.00", pago="50.00", registrado_por=c.secretaria)
    gravar_cobranca(conexao, falta_do_outro, "90.00")
    gravar_cobranca(conexao, do_bruno, "300.00")
    return outro


def _com_mencao(cliente, quem, c, pergunta="Como está @P1?"):
    return perguntar_ok(cliente, quem, pergunta, {"P1": str(c.paciente["id"])})


@pytest.mark.parametrize("funcao, argumentos, so_do_paciente, todos", [
    ("resumo_atendimentos", _SEMANA, {"total": 2}, {"total": 4}),
    ("resumo_financeiro", _SEMANA,
     {"quantidade_cobrancas": 2, "total_cobrado": "225.00"},
     {"quantidade_cobrancas": 4, "total_cobrado": "515.00"}),
    ("faltas_no_periodo", _SEMANA,
     {"faltas": {"com_cobranca": 1, "sem_cobranca": 0}},
     {"faltas": {"com_cobranca": 2, "sem_cobranca": 0}}),
    ("cobrancas_pendentes", {},
     {"quantidade": 2, "total_em_aberto": "225.00"},
     {"quantidade": 4, "total_em_aberto": "465.00"}),
])
def test_funcoes_filtram_pelo_paciente_e_pelo_psicologo(
    cliente, groq, c, dois_pacientes, funcao, argumentos, so_do_paciente, todos
):
    groq.programar(chama(funcao, paciente="P1", **argumentos), texto("Pronto, @P1."))
    filtrada = _com_mencao(cliente, c.ana, c)
    enviado_filtrado = groq.resultado_enviado()
    groq.programar(chama(funcao, **argumentos), texto())
    sem_filtro = perguntar_ok(cliente, c.ana, "E no total?")

    for chave, valor in so_do_paciente.items():
        assert filtrada["dados"][chave] == valor, chave
    for chave, valor in todos.items():
        assert sem_filtro["dados"][chave] == valor, chave
    # A tela recebe o paciente filtrado; o modelo, só os números
    assert filtrada["dados"]["paciente"] == {
        "id": str(c.paciente["id"]),
        "nome_completo": c.paciente["nome_completo"],
        "nome_social": c.paciente["nome_social"],
    }
    assert "paciente" not in enviado_filtrado
    assert "paciente" not in sem_filtro["dados"]
    # Com o parâmetro, não há aviso
    assert filtrada["aviso"] is None


def test_cobrancas_pendentes_filtradas_listam_so_o_paciente(cliente, groq, c, dois_pacientes):
    groq.programar(chama("cobrancas_pendentes", paciente="P1"), texto())

    resposta = _com_mencao(cliente, c.ana, c)

    assert {item["paciente_id"] for item in resposta["dados"]["cobrancas"]} == {
        str(c.paciente["id"])
    }


@pytest.mark.parametrize("funcao, argumentos", [
    ("resumo_atendimentos", _SEMANA),
    ("resumo_financeiro", _SEMANA),
    ("faltas_no_periodo", _SEMANA),
    ("cobrancas_pendentes", {}),
    ("sugerir_agendamento", {"inicio": "2026-01-13T10:00", "modalidade": "online"}),
    ("sugerir_cancelamento", {"inicio": "2026-01-13T10:00"}),
])
def test_marcador_inexistente_tem_texto_fixo_e_uma_chamada_so(cliente, conexao, groq, c,
                                                               funcao, argumentos):
    groq.programar(chama(funcao, paciente="P2", **argumentos))

    resposta = _com_mencao(cliente, c.ana, c)

    assert resposta["texto"] == (
        "Não encontrei o paciente citado. Digite @ e escolha o paciente na lista."
    )
    assert resposta["texto"] == TEXTO_PACIENTE_NAO_IDENTIFICADO
    assert resposta["dados"] == {"situacao": "paciente_nao_identificado"}
    assert resposta["sugestao"] is None
    assert resposta["funcao"] == funcao
    assert len(groq.requisicoes) == 1
    [linha] = interacoes(conexao)
    assert (linha["tipo_uso"], linha["resultado"], linha["funcao_chamada"]) == (
        "consulta_gestao", "respondido", funcao,
    )


@pytest.mark.parametrize("funcao, argumentos, esperado", [
    ("sugerir_agendamento", {"inicio": "2026-01-13T10:00", "modalidade": "presencial"},
     "Para sugerir o agendamento, cite o paciente com @ e informe o dia e o horário."),
    ("sugerir_cancelamento", {"inicio": "2026-01-13T10:00"},
     "Para sugerir o cancelamento, cite o paciente com @ e informe o dia e o horário do "
     "atendimento."),
])
def test_sugestao_sem_paciente_tem_texto_fixo_sem_token(cliente, conexao, groq, c,
                                                        funcao, argumentos, esperado):
    groq.programar(chama(funcao, **argumentos))

    resposta = perguntar_ok(cliente, c.ana, "Agende uma consulta para terça às 10h.")

    assert resposta["texto"] == esperado
    assert resposta["texto"] in (TEXTO_AGENDAMENTO_SEM_PACIENTE, TEXTO_CANCELAMENTO_SEM_PACIENTE)
    assert resposta["dados"] == {"situacao": "paciente_nao_informado"}
    assert resposta["sugestao"] is None
    assert resposta["resultado"] == "respondido"
    assert len(groq.requisicoes) == 1
    [linha] = interacoes(conexao)
    assert (linha["tipo_uso"], linha["resultado"], linha["funcao_chamada"]) == (
        "consulta_gestao", "respondido", funcao,
    )
    assert agendamentos_de(conexao, c.paciente) == []


# --------------------------------------------------------------------------
# Paciente nulo ou vazio (0.23.1)
# --------------------------------------------------------------------------

_SEM_PACIENTE = pytest.mark.parametrize("vazio", [None, "", "   "], ids=["null", "vazio", "espacos"])


@_SEM_PACIENTE
@pytest.mark.parametrize("funcao, argumentos, todos", [
    ("cobrancas_pendentes", {}, {"quantidade": 4, "total_em_aberto": "465.00"}),
    ("resumo_atendimentos", _SEMANA, {"total": 4}),
])
def test_paciente_nulo_ou_vazio_e_consulta_sem_filtro(cliente, conexao, groq, c, dois_pacientes,
                                                      vazio, funcao, argumentos, todos):
    groq.programar(chama(funcao, paciente=vazio, **argumentos), texto())

    resposta = perguntar_ok(cliente, c.ana, "Quais cobranças estão pendentes?")

    for chave, valor in todos.items():
        assert resposta["dados"][chave] == valor, chave
    assert "paciente" not in resposta["dados"]
    assert resposta["texto"] == "Resposta redigida pelo modelo."
    assert len(groq.requisicoes) == 2
    [linha] = interacoes(conexao)
    assert (linha["tipo_uso"], linha["resultado"], linha["funcao_chamada"]) == (
        "consulta_gestao", "respondido", funcao,
    )


@_SEM_PACIENTE
@pytest.mark.parametrize("funcao, argumentos, esperado", [
    ("sugerir_agendamento", {"inicio": "2026-01-13T10:00", "modalidade": "presencial"},
     TEXTO_AGENDAMENTO_SEM_PACIENTE),
    ("sugerir_cancelamento", {"inicio": "2026-01-13T10:00"}, TEXTO_CANCELAMENTO_SEM_PACIENTE),
])
def test_sugestao_com_paciente_nulo_ou_vazio_nao_e_informado(cliente, groq, c, vazio, funcao,
                                                            argumentos, esperado):
    groq.programar(chama(funcao, paciente=vazio, **argumentos))

    resposta = perguntar_ok(cliente, c.ana, "Agende uma consulta para terça às 10h.")

    assert resposta["texto"] == esperado
    assert resposta["dados"] == {"situacao": "paciente_nao_informado"}
    assert resposta["sugestao"] is None
    assert len(groq.requisicoes) == 1


def test_groq_recusa_a_chamada_de_funcao_responde_503_e_registra_no_log(
    cliente, conexao, groq, c, caplog
):
    """O 400 tool_use_failed do Groq (o "paciente": null antes da 0.23.1) vira o 503 de
    indisponível. O log traz status, tipo, código e mensagem, e nada da conversa."""
    caplog.set_level(logging.WARNING)
    gerado = "texto-gerado-pelo-modelo-5521"
    pergunta = "Quais cobranças estão pendentes? pergunta-9034"

    def recusa(requisicao):
        return httpx.Response(400, json={"error": {
            "message": "tool call validation failed: parameters for tool cobrancas_pendentes "
                       "did not match schema: errors: [`/paciente`: expected string, but got null]",
            "type": "invalid_request_error",
            "code": "tool_use_failed",
            "failed_generation": gerado,
        }})

    groq.programar(recusa)

    resposta = perguntar(cliente, c.ana, pergunta)

    assert resposta.status_code == 503
    assert resposta.json() == {
        "detalhe": "O assistente não está disponível agora. Tente de novo em alguns minutos."
    }
    [linha] = interacoes(conexao)
    assert (linha["tipo_uso"], linha["resultado"], linha["funcao_chamada"]) == (
        "consulta_gestao", "erro", None,
    )
    [registro] = [r for r in caplog.records if r.getMessage().startswith("Erro do Groq")]
    assert registro.levelno == logging.WARNING
    mensagem = registro.getMessage()
    assert "status=400" in mensagem
    assert "tipo=invalid_request_error" in mensagem
    assert "codigo=tool_use_failed" in mensagem
    assert "chamada_com_funcao=sim" in mensagem
    assert "`/paciente`: expected string, but got null" in mensagem
    for proibido in (gerado, "pergunta-9034", "chave-de-teste"):
        assert proibido not in caplog.text, proibido


def test_mensagem_do_erro_do_groq_no_log_e_cortada_em_300_caracteres(cliente, groq, c, caplog):
    caplog.set_level(logging.WARNING)
    groq.programar(lambda requisicao: httpx.Response(
        400, json={"error": {"message": "x" * 1000, "code": "outro"}}
    ))

    assert perguntar(cliente, c.ana).status_code == 503

    [registro] = [r for r in caplog.records if r.getMessage().startswith("Erro do Groq")]
    assert registro.getMessage().endswith("mensagem=" + "x" * 300)


@pytest.mark.parametrize("funcao, argumentos", [
    ("resumo_atendimentos", _SEMANA),
    ("resumo_financeiro", _SEMANA),
    ("faltas_no_periodo", _SEMANA),
    ("cobrancas_pendentes", {}),
])
def test_aviso_so_quando_ha_mencao_e_falta_o_parametro(cliente, groq, c, funcao, argumentos):
    groq.programar(chama(funcao, **argumentos), texto("Foram 3 atendimentos."))
    esqueceu = _com_mencao(cliente, c.ana, c, "@P1 quantos atendimentos essa semana?")
    groq.programar(chama(funcao, **argumentos), texto())
    sem_mencao = perguntar_ok(cliente, c.ana, "Quantos atendimentos essa semana?")
    groq.programar(chama(funcao, paciente="P1", **argumentos), texto())
    com_parametro = _com_mencao(cliente, c.ana, c)

    assert esqueceu["aviso"] == AVISO_SEM_FILTRO_DE_PACIENTE
    assert sem_mencao["aviso"] is None
    assert com_parametro["aviso"] is None
    # O aviso é só para a tela: nada a mais vai ao Groq
    for requisicao in groq.requisicoes:
        assert AVISO_SEM_FILTRO_DE_PACIENTE not in requisicao.content.decode("utf-8")


def test_horarios_livres_nunca_tem_aviso(cliente, groq, c):
    """Horário livre nunca é de um paciente."""
    groq.programar(chama("horarios_livres", **_SEMANA), texto())

    resposta = _com_mencao(cliente, c.ana, c)

    assert resposta["aviso"] is None


def test_fora_de_escopo_e_sugestao_nao_tem_aviso(cliente, groq, c):
    groq.programar(texto("Não sei."))
    fora = perguntar_ok(cliente, c.ana, "Como @P1 está?", {"P1": str(c.paciente["id"])})
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    assert fora["aviso"] is None
    assert sugestao["aviso"] is None


def test_instrucao_pede_texto_simples(cliente, groq, c):
    """F7: a tela mostra a resposta como texto puro; a instrução pede texto simples,
    sem tabelas nem Markdown, e vai em toda pergunta."""
    instrucao = instrucao_de_sistema(date(2026, 10, 5), "America/Sao_Paulo")
    assert REGRA_TEXTO_SIMPLES in instrucao
    assert "sem tabelas" in REGRA_TEXTO_SIMPLES and "Markdown" in REGRA_TEXTO_SIMPLES

    consultar(cliente, groq, c.ana, "cobrancas_pendentes")

    primeira = groq.corpos()[0]["messages"][0]
    assert primeira["role"] == "system"
    assert REGRA_TEXTO_SIMPLES in primeira["content"]


def test_instrucao_pede_resumo_sem_repetir_os_horarios_livres(cliente, groq, c):
    """A lista já aparece na tela: o modelo resume em uma frase (0.23.2)."""
    groq.programar(chama("horarios_livres", de="2026-01-05", ate="2026-01-11"), texto())

    perguntar_ok(cliente, c.ana, "Quais são meus horários livres?")

    assert "resuma em uma frase" in REGRA_HORARIOS_LIVRES
    assert "não repita os horários no texto" in REGRA_HORARIOS_LIVRES
    assert len(groq.corpos()) == 2
    for corpo in groq.corpos():
        assert corpo["messages"][0]["role"] == "system"
        assert REGRA_HORARIOS_LIVRES in corpo["messages"][0]["content"]


def test_resposta_traz_a_funcao_chamada(cliente, conexao, groq, c):
    resposta = consultar(cliente, groq, c.ana, "cobrancas_pendentes")

    assert resposta["funcao"] == "cobrancas_pendentes"
    [linha] = interacoes(conexao)
    assert linha["funcao_chamada"] == resposta["funcao"]


def test_horario_ocupado_na_aprovacao_e_409_sem_codigo(cliente, conexao, groq, c):
    """F7: só a vencida e a já decidida têm código; os outros 409 vêm só com o detalhe."""
    gravar_atendimento(conexao, c.paciente, c.ana, local(SEGUNDA, "09:00"))
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    resposta = aprovar(cliente, c.ana, sugestao["interacao_id"], corpo_agendamento(sugestao))

    assert resposta.status_code == 409
    assert set(resposta.json()) == {"detalhe"}


def test_instrucao_diz_o_dia_da_semana():
    instrucao = instrucao_de_sistema(date(2026, 10, 5), "America/Sao_Paulo")

    assert "Hoje é segunda-feira, 05/10/2026 (2026-10-05)" in instrucao
    assert "@P1" in instrucao


# --------------------------------------------------------------------------
# 3. Funções: números certos, só do psicólogo logado, modelo separado da tela
# --------------------------------------------------------------------------

JANEIRO = {"de": "2026-01-01", "ate": "2026-01-31"}


def _em_janeiro(dia: int, hora: str) -> datetime:
    return datetime.combine(date(2026, 1, dia), time.fromisoformat(hora), tzinfo=FUSO)


def test_resumo_atendimentos_conta_por_status_so_do_psicologo(cliente, conexao, groq, c):
    for dia, status in [(5, "realizado"), (6, "realizado"), (7, "falta"), (8, "cancelado"),
                        (9, "agendado")]:
        gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(dia, "09:00"), status=status)
    # Fora do período (o fim é inclusivo: 31/01 entra, 01/02 não) e de outro psicólogo
    gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(31, "23:00"), status="realizado")
    gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(31, "23:00") + timedelta(hours=1))
    gravar_atendimento(conexao, c.paciente, c.bruno, _em_janeiro(5, "09:00"), status="realizado")

    resposta = consultar(cliente, groq, c.ana, "resumo_atendimentos", **JANEIRO)

    esperado = {
        "periodo": {**JANEIRO, "padrao": None},
        "por_status": {"agendado": 1, "confirmado": 0, "realizado": 3, "cancelado": 1,
                       "falta": 1},
        "total": 6,
    }
    assert groq.resultado_enviado() == esperado
    assert resposta["dados"] == esperado


def test_resumo_financeiro_soma_so_cobrancas_ativas_do_psicologo(cliente, conexao, groq, c):
    um = gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(5, "09:00"), status="realizado")
    dois = gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(12, "09:00"),
                              status="realizado")
    tres = gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(19, "09:00"),
                              status="realizado")
    gravar_cobranca(conexao, um, "150.00", pago="150.00", registrado_por=c.secretaria)
    gravar_cobranca(conexao, dois, "150.00", pago="50.00", registrado_por=c.secretaria)
    gravar_cobranca(conexao, tres, "999.00", cancelada=True)
    fevereiro = gravar_atendimento(conexao, c.paciente, c.ana,
                                   _em_janeiro(31, "09:00") + timedelta(days=1),
                                   status="realizado")
    gravar_cobranca(conexao, fevereiro, "777.00")
    do_bruno = gravar_atendimento(conexao, c.paciente, c.bruno, _em_janeiro(5, "09:00"),
                                  status="realizado")
    gravar_cobranca(conexao, do_bruno, "555.00")

    resposta = consultar(cliente, groq, c.ana, "resumo_financeiro", **JANEIRO)

    esperado = {
        "periodo": {**JANEIRO, "padrao": None},
        "quantidade_cobrancas": 2,
        "total_cobrado": "300.00",
        "total_recebido": "200.00",
        "total_em_aberto": "100.00",
    }
    assert groq.resultado_enviado() == esperado
    assert resposta["dados"] == esperado


def test_cobrancas_pendentes_manda_ao_modelo_so_quantidade_e_total(cliente, conexao, groq, c):
    outra = gravar_paciente(conexao, nome="Bianca Torres")
    pendente = gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(5, "09:00"),
                                  status="realizado")
    parcial = gravar_atendimento(conexao, outra, c.ana, _em_janeiro(6, "09:00"),
                                 status="realizado")
    quitada = gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(7, "09:00"),
                                 status="realizado")
    cancelada = gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(8, "09:00"),
                                   status="realizado")
    do_bruno = gravar_atendimento(conexao, c.paciente, c.bruno, _em_janeiro(5, "09:00"),
                                  status="realizado")
    gravar_cobranca(conexao, pendente, "150.00")
    gravar_cobranca(conexao, parcial, "200.00", pago="80.00", registrado_por=c.secretaria)
    gravar_cobranca(conexao, quitada, "150.00", pago="150.00", registrado_por=c.secretaria)
    gravar_cobranca(conexao, cancelada, "150.00", cancelada=True)
    gravar_cobranca(conexao, do_bruno, "150.00")

    resposta = consultar(cliente, groq, c.ana, "cobrancas_pendentes")

    assert groq.resultado_enviado() == {"quantidade": 2, "total_em_aberto": "270.00"}
    dados = resposta["dados"]
    assert (dados["quantidade"], dados["total_em_aberto"]) == (2, "270.00")
    assert [(item["paciente_nome"], item["saldo"], item["situacao"])
            for item in dados["cobrancas"]] == [
        (c.paciente["nome_completo"], "150.00", "pendente"),
        ("Bianca Torres", "120.00", "parcial"),
    ]
    assert dados["cobrancas"][0]["atendimento_inicio"] == _em_janeiro(5, "09:00").isoformat()


def test_horarios_livres_desconta_agendamentos_e_so_do_psicologo(cliente, conexao, groq, c):
    """Grade da segunda: 08 às 12 e 14 às 18. Ana tem 09 às 10; Bruno tem 15 às 16."""
    gravar_atendimento(conexao, c.paciente, c.ana, local(SEGUNDA, "09:00"))
    gravar_atendimento(conexao, c.paciente, c.ana, local(SEGUNDA, "10:00"), status="cancelado")
    gravar_atendimento(conexao, c.paciente, c.bruno, local(SEGUNDA, "15:00"))
    dia = SEGUNDA.isoformat()

    resposta = consultar(cliente, groq, c.ana, "horarios_livres", de=dia, ate=dia)

    esperado = {
        "periodo": {"de": dia, "ate": dia, "padrao": None},
        "horarios": [
            {"inicio": local(SEGUNDA, "08:00").isoformat(),
             "fim": local(SEGUNDA, "09:00").isoformat()},
            {"inicio": local(SEGUNDA, "10:00").isoformat(),
             "fim": local(SEGUNDA, "12:00").isoformat()},
            {"inicio": local(SEGUNDA, "14:00").isoformat(),
             "fim": local(SEGUNDA, "18:00").isoformat()},
        ],
    }
    assert groq.resultado_enviado() == esperado
    assert resposta["dados"] == esperado


def test_horarios_livres_recusa_periodo_maior_que_31_dias(cliente, conexao, groq, c):
    resposta = consultar(cliente, groq, c.ana, "horarios_livres",
                         de="2026-01-01", ate="2026-02-01")

    assert groq.resultado_enviado()["erro"] == "O período máximo é de 31 dias."
    assert resposta["resultado"] == "respondido"
    assert interacoes(conexao)[0]["funcao_chamada"] == "horarios_livres"


def test_faltas_no_periodo_separa_com_e_sem_cobranca(cliente, conexao, groq, c):
    falta_cobrada = gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(5, "09:00"),
                                       status="falta")
    gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(6, "09:00"), status="falta")
    falta_cancelada = gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(7, "09:00"),
                                         status="falta")
    cancelamento_cobrado = gravar_atendimento(conexao, c.paciente, c.ana,
                                              _em_janeiro(8, "09:00"), status="cancelado",
                                              origem="paciente")
    gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(9, "09:00"), status="cancelado",
                       origem="paciente")
    gravar_atendimento(conexao, c.paciente, c.ana, _em_janeiro(12, "09:00"), status="cancelado",
                       origem="profissional")
    gravar_atendimento(conexao, c.paciente, c.bruno, _em_janeiro(5, "09:00"), status="falta")
    gravar_cobranca(conexao, falta_cobrada, "150.00")
    gravar_cobranca(conexao, falta_cancelada, "150.00", cancelada=True)
    gravar_cobranca(conexao, cancelamento_cobrado, "75.00")

    resposta = consultar(cliente, groq, c.ana, "faltas_no_periodo", **JANEIRO)

    esperado = {
        "periodo": {**JANEIRO, "padrao": None},
        "faltas": {"com_cobranca": 1, "sem_cobranca": 2},
        "cancelamentos_pelo_paciente": {"com_cobranca": 1, "sem_cobranca": 1},
    }
    assert groq.resultado_enviado() == esperado
    assert resposta["dados"] == esperado


def test_sugerir_agendamento_manda_ao_modelo_so_a_confirmacao(cliente, groq, c):
    sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    assert groq.resultado_enviado() == {"situacao": "enviada_para_aprovacao"}


def test_sugerir_cancelamento_localiza_o_agendamento(cliente, conexao, groq, c):
    agendamento_id = gravar_atendimento(conexao, c.paciente, c.ana, local(SEGUNDA, "09:00"))

    resposta = sugerir_cancelamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    assert groq.resultado_enviado() == {"situacao": "enviada_para_aprovacao"}
    assert resposta["resultado"] == "pendente"
    assert resposta["sugestao"]["proposta"] == {
        "tipo": "cancelamento",
        "agendamento_id": agendamento_id,
        "paciente_id": str(c.paciente["id"]),
        "paciente_nome": c.paciente["nome_completo"],
        "paciente_nome_social": None,
        "inicio": local(SEGUNDA, "09:00").isoformat(),
        "fim": local(SEGUNDA, "10:00").isoformat(),
        "modalidade": "presencial",
        "status": "agendado",
    }
    assert ler_proposta(resposta["sugestao"]["token"])["proposta"] == {
        "tipo": "cancelamento", "agendamento_id": agendamento_id,
    }


@pytest.mark.parametrize("dono, status", [("bruno", "agendado"), ("ana", "cancelado")])
def test_sugerir_cancelamento_sem_agendamento_em_aberto_nao_sugere(
    cliente, conexao, groq, c, dono, status
):
    """O agendamento é de outro psicólogo, ou já está cancelado: nada é sugerido."""
    gravar_atendimento(conexao, c.paciente, getattr(c, dono), local(SEGUNDA, "09:00"),
                       status=status)

    resposta = sugerir_cancelamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    assert groq.resultado_enviado() == {"situacao": "agendamento_nao_encontrado"}
    assert resposta["sugestao"] is None
    assert resposta["resultado"] == "respondido"
    [linha] = interacoes(conexao)
    assert (linha["tipo_uso"], linha["resultado"]) == ("consulta_gestao", "respondido")
    assert linha["funcao_chamada"] == "sugerir_cancelamento"


def test_marcador_que_nao_esta_no_mapa_nao_sugere(cliente, conexao, groq, c):
    groq.programar(
        chama("sugerir_agendamento", paciente="P2", inicio=no_formato(local(SEGUNDA, "09:00")),
              modalidade="online"),
    )

    resposta = perguntar_ok(cliente, c.ana, "Marque @P1", {"P1": str(c.paciente["id"])})

    # 0.22.0: texto fixo do backend, sem a segunda chamada ao Groq
    assert resposta["texto"] == TEXTO_PACIENTE_NAO_IDENTIFICADO
    assert len(groq.requisicoes) == 1
    assert resposta["sugestao"] is None
    assert interacoes(conexao)[0]["tipo_uso"] == "consulta_gestao"


# --------------------------------------------------------------------------
# 4. Horários livres: função pura
# --------------------------------------------------------------------------

SEG = date(2026, 10, 5)
BLOCOS = [
    {"dia_semana": 1, "hora_inicio": time(8), "hora_fim": time(12)},
    {"dia_semana": 1, "hora_inicio": time(14), "hora_fim": time(18)},
    {"dia_semana": 3, "hora_inicio": time(9), "hora_fim": time(11)},
]


def _h(dia: date, hora: str) -> datetime:
    return datetime.combine(dia, time.fromisoformat(hora), tzinfo=FUSO)


def test_livres_sem_agendamentos_sao_os_blocos_dos_dias_do_periodo():
    livres = intervalos_livres(BLOCOS, [], SEG, SEG + timedelta(days=2),
                               _h(SEG, "00:00"), FUSO)

    assert livres == [
        (_h(SEG, "08:00"), _h(SEG, "12:00")),
        (_h(SEG, "14:00"), _h(SEG, "18:00")),
        (_h(SEG + timedelta(days=2), "09:00"), _h(SEG + timedelta(days=2), "11:00")),
    ]


def test_livres_descontam_agendamentos_e_aceitam_encostados():
    ocupados = [
        (_h(SEG, "08:00"), _h(SEG, "09:00")),
        (_h(SEG, "10:00"), _h(SEG, "11:00")),
        (_h(SEG, "11:30"), _h(SEG, "14:30")),
    ]

    livres = intervalos_livres(BLOCOS, ocupados, SEG, SEG, _h(SEG, "00:00"), FUSO)

    assert livres == [
        (_h(SEG, "09:00"), _h(SEG, "10:00")),
        (_h(SEG, "11:00"), _h(SEG, "11:30")),
        (_h(SEG, "14:30"), _h(SEG, "18:00")),
    ]


def test_livres_comecam_no_proximo_minuto_e_ignoram_o_que_passou():
    agora = _h(SEG, "10:37") + timedelta(seconds=12)

    livres = intervalos_livres(BLOCOS, [], SEG, SEG, agora, FUSO)

    assert livres == [
        (_h(SEG, "10:38"), _h(SEG, "12:00")),
        (_h(SEG, "14:00"), _h(SEG, "18:00")),
    ]


def test_livres_de_dia_sem_grade_e_vazio():
    assert intervalos_livres(BLOCOS, [], SEG + timedelta(days=1), SEG + timedelta(days=1),
                             _h(SEG, "00:00"), FUSO) == []


# --------------------------------------------------------------------------
# 5. Nenhuma tabela clínica é lida
# --------------------------------------------------------------------------

PASTA_IA = pathlib.Path(__file__).resolve().parent.parent / "app" / "modulos" / "ia"
TABELAS_CLINICAS = re.compile(
    r"\b(prontuario|prontuario_encerramento|sessao|sessao_adendo)\b", re.IGNORECASE
)


def test_modulo_da_ia_nao_importa_o_modulo_clinico():
    """Verificável no código: nenhum arquivo do módulo importa o módulo clínico."""
    arquivos = sorted(PASTA_IA.glob("*.py"))
    assert len(arquivos) >= 7
    importados = []
    for arquivo in arquivos:
        for no in ast.walk(ast.parse(arquivo.read_text(encoding="utf-8"))):
            if isinstance(no, ast.ImportFrom):
                importados.append(no.module or "")
            elif isinstance(no, ast.Import):
                importados.extend(nome.name for nome in no.names)
    assert "app.modulos.agenda.repositorio" in importados
    assert not [m for m in importados if "clinico" in m or "cripto" in m]


class _CursorGravado:
    def __init__(self, cursor, comandos: list[str]) -> None:
        self._cursor = cursor
        self._comandos = comandos

    def __enter__(self):
        self._cursor.__enter__()
        return self

    def __exit__(self, *args):
        return self._cursor.__exit__(*args)

    def execute(self, sql, parametros=None):
        self._comandos.append(str(sql))
        return self._cursor.execute(sql, parametros)

    def __getattr__(self, nome):
        return getattr(self._cursor, nome)


class _ConexaoGravada:
    """Conexão que anota todo SQL executado pelos repositórios."""

    def __init__(self, conexao) -> None:
        self._conexao = conexao
        self.comandos: list[str] = []

    def cursor(self, *args, **kwargs):
        return _CursorGravado(self._conexao.cursor(*args, **kwargs), self.comandos)

    def __getattr__(self, nome):
        return getattr(self._conexao, nome)


def test_nenhuma_funcao_le_tabela_clinica(conexao, c, monkeypatch):
    """Verificável na execução: as sete funções rodam com uma conexão que anota o SQL,
    num banco que tem prontuário e sessão, e nenhum comando cita uma tabela clínica."""
    agendamento_id = gravar_atendimento(conexao, c.paciente, c.ana,
                                        datetime.now(timezone.utc) - timedelta(hours=2),
                                        status="realizado")
    with conexao.cursor() as cursor:
        cursor.execute(
            "INSERT INTO prontuario (paciente_id, psicologo_responsavel_id, data_abertura) "
            "VALUES (%s, %s, current_date)", (c.paciente["id"], c.ana["id"]),
        )
        cursor.execute("INSERT INTO sessao (agendamento_id) VALUES (%s)", (agendamento_id,))
    conexao.commit()
    gravar_atendimento(conexao, c.paciente, c.ana, local(SEGUNDA, "09:00"))

    gravada = _ConexaoGravada(conexao)
    contexto = Contexto(
        psicologo_id=str(c.ana["id"]), mencoes={"P1": str(c.paciente["id"])},
        agora=datetime.now(timezone.utc), fuso=FUSO,
        agendamentos=RepositorioAgendamento(gravada), cobrancas=RepositorioCobranca(gravada),
        horarios=RepositorioHorarioAtendimento(gravada), pacientes=RepositorioPaciente(gravada),
    )
    periodo = json.dumps({"de": SEGUNDA.isoformat(), "ate": SEGUNDA.isoformat()})
    inicio = no_formato(local(SEGUNDA, "09:00"))
    chamadas = {
        "resumo_atendimentos": periodo,
        "resumo_financeiro": periodo,
        "cobrancas_pendentes": "{}",
        "horarios_livres": periodo,
        "faltas_no_periodo": periodo,
        "sugerir_agendamento": json.dumps(
            {"paciente": "P1", "inicio": inicio, "modalidade": "online"}),
        "sugerir_cancelamento": json.dumps({"paciente": "P1", "inicio": inicio}),
    }

    for nome, argumentos in chamadas.items():
        executar(nome, argumentos, contexto)
    conexao.rollback()

    assert len(gravada.comandos) >= len(chamadas)
    assert any("FROM agendamento" in comando for comando in gravada.comandos)
    for comando in gravada.comandos:
        assert not TABELAS_CLINICAS.search(comando), comando


# --------------------------------------------------------------------------
# 6. Nada sensível sai do sistema; nada da conversa é guardado
# --------------------------------------------------------------------------


def test_nada_sensivel_e_enviado_ao_groq(cliente, conexao, groq, c, monkeypatch):
    """Prova, para o artigo, que o Groq nunca recebe a identidade do paciente nem
    conteúdo clínico.

    O paciente tem prontuário e sessão com texto clínico, cobranças, falta e
    agendamento futuro. São feitas perguntas que acionam as sete funções, as de
    sugestão com menção. Depois, TODAS as requisições ao Groq são lidas e cada
    dado do paciente é procurado, inteiro e em pedaços.
    """
    monkeypatch.setattr(modulo_config, "config", dataclasses.replace(
        modulo_config.config, chaves_criptografia=(Fernet.generate_key().decode(),)))
    paciente = gravar_paciente(
        conexao, nome="Zuleica Paranhos Quintela", cpf="52998224725",
        nome_social="Zeca Varanda", email="zuleica.quintela@exemplo.com", valor_sessao_acordado=Decimal("180.00"),
        contato_emergencia_nome="Otaviano Quintela", contato_emergencia_telefone="11 91234-5678",
    )
    conexao.execute("UPDATE paciente SET telefone = %s, atualizado_em = now() WHERE id = %s",
                    ("11 97654-3210", paciente["id"]))
    conexao.commit()
    passado = datetime.now(timezone.utc) - timedelta(hours=3)
    realizado = gravar_atendimento(conexao, paciente, c.ana, passado, status="realizado")
    sessao_ok(cliente, c.ana, {"id": realizado},
              registro_evolucao="Relato de insonia persistente e luto recente.",
              anotacoes_topicos="Topico clinico sigiloso.")
    gravar_cobranca(conexao, realizado, "180.00")
    falta = gravar_atendimento(conexao, paciente, c.ana, passado - timedelta(days=1),
                               status="falta")
    gravar_cobranca(conexao, falta, "90.00")
    gravar_atendimento(conexao, paciente, c.ana, local(SEGUNDA, "09:00"))

    mencoes = {"P1": str(paciente["id"])}
    hoje_iso, semana = hoje().isoformat(), SEGUNDA.isoformat()
    periodo = {"de": (hoje() - timedelta(days=3)).isoformat(), "ate": hoje_iso}
    perguntas = [
        (chama("resumo_atendimentos", **periodo), "Quantos atendimentos tive esta semana?"),
        (chama("resumo_financeiro", **periodo), "Quanto recebi esta semana?"),
        (chama("cobrancas_pendentes"), "Quais cobranças estão pendentes?"),
        (chama("horarios_livres", de=semana, ate=semana), "Tenho horário livre na segunda?"),
        (chama("faltas_no_periodo", **periodo), "Quantas faltas houve?"),
        (chama("sugerir_agendamento", paciente="P1",
               inicio=no_formato(local(SEGUNDA, "10:00")), modalidade="online"),
         "Marque @P1 na segunda às 10h"),
        (chama("sugerir_cancelamento", paciente="P1",
               inicio=no_formato(local(SEGUNDA, "09:00"))),
         "Cancele o horário de @P1 na segunda às 9h"),
        # 0.22.0: as quatro funções com o filtro por paciente
        (chama("resumo_atendimentos", paciente="P1", **periodo), "Quantos atendimentos @P1 teve?"),
        (chama("resumo_financeiro", paciente="P1", **periodo), "Quanto @P1 pagou?"),
        (chama("cobrancas_pendentes", paciente="P1"), "Quais cobranças pendentes @P1 tem?"),
        (chama("faltas_no_periodo", paciente="P1", **periodo), "Quantas faltas @P1 teve?"),
    ]
    respostas = []
    for chamada, pergunta in perguntas:
        groq.programar(chamada, texto("Pronto, @P1."))
        respostas.append(perguntar_ok(cliente, c.ana, pergunta, mencoes))

    proibidos = [
        "Zuleica", "Paranhos", "Quintela", "ZPQ", "Z.P.Q", "52998224725", "529.982.247-25",
        "Zeca", "Varanda",
        "zuleica.quintela@exemplo.com", "exemplo.com", "97654", "3210", "Otaviano", "91234",
        str(paciente["id"]), "insonia", "luto", "Topico clinico", "sigiloso",
    ]
    # Os cabeçalhos entram, menos o content-length, um número que poderia
    # coincidir por acaso com um pedaço do telefone
    enviados = [
        str(r.url)
        + json.dumps({k: v for k, v in r.headers.items() if k.lower() != "content-length"})
        + r.content.decode("utf-8")
        for r in groq.requisicoes
    ]
    assert len(enviados) == 22
    for enviado in enviados:
        for proibido in proibidos:
            assert proibido.lower() not in enviado.lower(), (proibido, enviado)

    # Controles positivos: o paciente aparece só como P1, e os dados existiam
    assert any("@P1" in enviado for enviado in enviados)
    argumentos = [
        json.loads(m["tool_calls"][0]["function"]["arguments"])
        for corpo in groq.corpos() for m in corpo["messages"] if m.get("tool_calls")
    ]
    assert [a["paciente"] for a in argumentos if "paciente" in a] == ["P1"] * 6
    assert respostas[2]["dados"]["cobrancas"][0]["paciente_nome"] == "Zuleica Paranhos Quintela"
    assert respostas[5]["sugestao"]["proposta"]["paciente_nome"] == "Zuleica Paranhos Quintela"
    assert respostas[6]["sugestao"]["proposta"]["paciente_nome"] == "Zuleica Paranhos Quintela"
    # O nome social vai só para a tela (F7)
    assert respostas[2]["dados"]["cobrancas"][0]["paciente_nome_social"] == "Zeca Varanda"
    assert respostas[5]["sugestao"]["proposta"]["paciente_nome_social"] == "Zeca Varanda"
    assert respostas[6]["sugestao"]["proposta"]["paciente_nome_social"] == "Zeca Varanda"
    assert respostas[1]["dados"]["total_cobrado"] == "270.00"
    # Filtradas pelo paciente: os números são dele, e o nome vai só para a tela
    assert respostas[8]["dados"]["total_cobrado"] == "270.00"
    assert respostas[9]["dados"]["paciente"]["nome_social"] == "Zeca Varanda"
    assert respostas[7]["dados"]["paciente"]["nome_completo"] == "Zuleica Paranhos Quintela"


def test_nada_da_conversa_e_guardado(cliente, conexao, groq, c, caplog):
    """A pergunta e a resposta não ficam em interacao_ia, na auditoria nem no log."""
    caplog.set_level(logging.DEBUG)
    marcador_pergunta = "marcador-pergunta-7731"
    marcador_resposta = "marcador-resposta-4410"
    groq.programar(chama("cobrancas_pendentes"), texto(f"Tudo certo {marcador_resposta}"))
    perguntar_ok(cliente, c.ana, f"Cobranças de @P1 {marcador_pergunta}",
                 {"P1": str(c.paciente["id"])})
    groq.programar(texto(f"Fora do escopo {marcador_resposta}"))
    perguntar_ok(cliente, c.ana, f"Diagnóstico {marcador_pergunta}")
    groq.programar(lento)
    perguntar(cliente, c.ana, f"Agenda {marcador_pergunta}")

    with conexao.cursor() as cursor:
        cursor.execute("SELECT i::text AS linha FROM interacao_ia i")
        linhas = [linha["linha"] for linha in cursor.fetchall()]
        cursor.execute("SELECT l::text AS linha FROM log_auditoria l")
        linhas += [linha["linha"] for linha in cursor.fetchall()]
    conexao.commit()

    assert len(linhas) == 6
    for guardado in [*linhas, caplog.text]:
        for marcador in (marcador_pergunta, marcador_resposta, "@P1", str(c.paciente["id"])):
            assert marcador not in guardado, (marcador, guardado)


# --------------------------------------------------------------------------
# 7. Aprovação e descarte
# --------------------------------------------------------------------------


def test_aprovar_sem_edicao_cria_o_agendamento_pela_agenda(cliente, conexao, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))
    interacao_id = sugestao["interacao_id"]

    resposta = aprovar(cliente, c.ana, interacao_id, corpo_agendamento(sugestao))

    assert resposta.status_code == 200, resposta.text
    corpo_resposta = resposta.json()
    assert corpo_resposta["resultado"] == "aprovado"
    agendamento = corpo_resposta["agendamento"]
    assert agendamento["psicologo_id"] == str(c.ana["id"])
    assert agendamento["inicio"] == local(SEGUNDA, "09:00").isoformat()
    # Fim pela configuração do psicólogo, como no formulário
    assert agendamento["fim"] == local(SEGUNDA, "10:00").isoformat()
    assert agendamento["google"]["situacao"] == "sem_integracao"
    linha = interacao(conexao, interacao_id)
    assert linha["resultado"] == "aprovado"
    assert linha["decidido_em"] >= linha["solicitado_em"]
    assert auditoria_completa(conexao)[1:] == [
        {"acao": "criar", "entidade": "agendamento", "entidade_id": agendamento["id"],
         "usuario_id": str(c.ana["id"]), "origem": "assistente_ia"},
        {"acao": "editar", "entidade": "interacao_ia", "entidade_id": interacao_id,
         "usuario_id": str(c.ana["id"]), "origem": "interface"},
    ]


@pytest.mark.parametrize("mudanca", [
    {"inicio": local(SEGUNDA, "10:00").isoformat()},
    {"modalidade": "online"},
    {"fim": local(SEGUNDA, "09:50").isoformat()},
], ids=["inicio", "modalidade", "fim"])
def test_aprovar_com_edicao_grava_aprovado_com_edicao(cliente, conexao, groq, c, mudanca):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    resposta = aprovar(cliente, c.ana, sugestao["interacao_id"],
                       corpo_agendamento(sugestao, **mudanca))

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["resultado"] == "aprovado_com_edicao"
    assert interacao(conexao, sugestao["interacao_id"])["resultado"] == "aprovado_com_edicao"
    assert len(agendamentos_de(conexao, c.paciente)) == 1


def test_aprovar_com_outro_paciente_e_edicao(cliente, conexao, groq, c):
    outro = gravar_paciente(conexao, nome="Bianca Torres")
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    resposta = aprovar(cliente, c.ana, sugestao["interacao_id"],
                       corpo_agendamento(sugestao, paciente_id=str(outro["id"])))

    assert resposta.json()["resultado"] == "aprovado_com_edicao"
    assert resposta.json()["agendamento"]["paciente_id"] == str(outro["id"])


def test_horario_ocupado_na_aprovacao_mantem_a_sugestao_pendente(cliente, conexao, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))
    gravar_atendimento(conexao, gravar_paciente(conexao, nome="Bianca Torres"), c.ana,
                       local(SEGUNDA, "09:30"))
    antes = auditoria_completa(conexao)

    resposta = aprovar(cliente, c.ana, sugestao["interacao_id"], corpo_agendamento(sugestao))

    assert resposta.status_code == 409, resposta.text
    linha = interacao(conexao, sugestao["interacao_id"])
    assert (linha["resultado"], linha["decidido_em"]) == ("pendente", None)
    assert agendamentos_de(conexao, c.paciente) == []
    assert auditoria_completa(conexao) == antes


def test_aprovacao_recusada_pela_grade_mantem_pendente(cliente, conexao, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "13:00"))

    resposta = aprovar(cliente, c.ana, sugestao["interacao_id"], corpo_agendamento(sugestao))

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"].startswith("Fora da grade")
    assert interacao(conexao, sugestao["interacao_id"])["resultado"] == "pendente"


def test_aprovar_cancelamento_pelo_profissional(cliente, conexao, groq, c):
    agendamento_id = gravar_atendimento(conexao, c.paciente, c.ana, local(SEGUNDA, "09:00"))
    sugestao = sugerir_cancelamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    resposta = aprovar(cliente, c.ana, sugestao["interacao_id"], corpo_cancelamento(sugestao))

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["resultado"] == "aprovado"
    assert resposta.json()["agendamento"]["status"] == "cancelado"
    assert resposta.json()["agendamento"]["cobranca_id"] is None
    [agendamento] = agendamentos_de(conexao, c.paciente)
    assert (agendamento["status"], agendamento["origem_cancelamento"]) == (
        "cancelado", "profissional")
    assert auditoria_completa(conexao)[1:] == [
        {"acao": "editar", "entidade": "agendamento", "entidade_id": agendamento_id,
         "usuario_id": str(c.ana["id"]), "origem": "assistente_ia"},
        {"acao": "editar", "entidade": "interacao_ia", "entidade_id": sugestao["interacao_id"],
         "usuario_id": str(c.ana["id"]), "origem": "interface"},
    ]


def test_cancelamento_pelo_paciente_sem_cobrar_da_422_e_fica_pendente(cliente, conexao, groq, c):
    gravar_atendimento(conexao, c.paciente, c.ana, local(SEGUNDA, "09:00"))
    sugestao = sugerir_cancelamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    resposta = aprovar(cliente, c.ana, sugestao["interacao_id"],
                       corpo_cancelamento(sugestao, origem="paciente"))

    assert resposta.status_code == 422
    assert resposta.json() == {
        "detalhe": "Informe se o cancelamento pelo paciente será cobrado.",
        "erros": [{"campo": "cobrar",
                   "mensagem": "Informe se o cancelamento pelo paciente será cobrado."}],
    }
    assert interacao(conexao, sugestao["interacao_id"])["resultado"] == "pendente"
    assert agendamentos_de(conexao, c.paciente)[0]["status"] == "agendado"


def test_erro_na_aprovacao_de_agendamento_traz_so_o_nome_do_campo(cliente, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))
    corpo_json = corpo_agendamento(sugestao, fim=local(SEGUNDA, "08:00").isoformat())
    del corpo_json["modalidade"]

    resposta = aprovar(cliente, c.ana, sugestao["interacao_id"], corpo_json)

    assert resposta.status_code == 422
    assert [erro["campo"] for erro in resposta.json()["erros"]] == ["fim", "modalidade"]


def test_prefixo_do_tipo_so_sai_na_rota_de_aprovacao():
    """Fora da aprovação, o caminho do erro fica como está, mesmo com um campo de mesmo nome."""
    from app.main import _erro_de_validacao
    from app.modulos.ia.schemas import TIPOS_DE_APROVACAO

    erro = {"loc": ("body", "cancelamento", "cobrar"), "type": "missing", "msg": ""}
    sozinho = {"loc": ("body", "cancelamento"), "type": "missing", "msg": ""}
    da_query = {"loc": ("query", "cancelamento", "cobrar"), "type": "missing", "msg": ""}

    assert _erro_de_validacao(erro, TIPOS_DE_APROVACAO)["campo"] == "cobrar"
    assert _erro_de_validacao(erro)["campo"] == "cancelamento.cobrar"
    assert _erro_de_validacao(sozinho, TIPOS_DE_APROVACAO)["campo"] == "cancelamento"
    assert _erro_de_validacao(da_query, TIPOS_DE_APROVACAO)["campo"] == "cancelamento.cobrar"


def test_cancelamento_pelo_paciente_com_cobrar_segue_a_etapa_8(cliente, conexao, groq, c):
    agendamento_id = gravar_atendimento(conexao, c.paciente, c.ana, local(SEGUNDA, "09:00"))
    sugestao = sugerir_cancelamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    resposta = aprovar(cliente, c.ana, sugestao["interacao_id"],
                       corpo_cancelamento(sugestao, origem="paciente", cobrar=True))

    assert resposta.status_code == 200, resposta.text
    # O cancelamento não é parte da proposta: origem e cobrança são decisão humana
    assert resposta.json()["resultado"] == "aprovado"
    cobranca_id = resposta.json()["agendamento"]["cobranca_id"]
    assert cobranca_id is not None
    with conexao.cursor() as cursor:
        cursor.execute("SELECT valor FROM cobranca WHERE id = %s", (cobranca_id,))
        assert cursor.fetchone()["valor"] == Decimal("150.00")
    conexao.commit()
    assert auditoria_completa(conexao)[1:] == [
        {"acao": "editar", "entidade": "agendamento", "entidade_id": agendamento_id,
         "usuario_id": str(c.ana["id"]), "origem": "assistente_ia"},
        {"acao": "criar", "entidade": "cobranca", "entidade_id": cobranca_id,
         "usuario_id": str(c.ana["id"]), "origem": "assistente_ia"},
        {"acao": "editar", "entidade": "interacao_ia", "entidade_id": sugestao["interacao_id"],
         "usuario_id": str(c.ana["id"]), "origem": "interface"},
    ]


def test_descartar_grava_descartado(cliente, conexao, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    resposta = descartar(cliente, c.ana, sugestao["interacao_id"])

    assert resposta.status_code == 200, resposta.text
    assert resposta.json() == {"interacao_id": sugestao["interacao_id"],
                               "resultado": "descartado"}
    linha = interacao(conexao, sugestao["interacao_id"])
    assert linha["resultado"] == "descartado"
    assert linha["decidido_em"] >= linha["solicitado_em"]
    assert agendamentos_de(conexao, c.paciente) == []
    assert auditoria_completa(conexao)[-1] == {
        "acao": "editar", "entidade": "interacao_ia", "entidade_id": sugestao["interacao_id"],
        "usuario_id": str(c.ana["id"]), "origem": "interface",
    }


@pytest.mark.parametrize("primeira", ["aprovar", "descartar"])
def test_aprovar_ou_descartar_o_que_nao_esta_pendente_da_409(cliente, conexao, groq, c, primeira):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))
    if primeira == "aprovar":
        assert aprovar(cliente, c.ana, sugestao["interacao_id"],
                       corpo_agendamento(sugestao)).status_code == 200
    else:
        assert descartar(cliente, c.ana, sugestao["interacao_id"]).status_code == 200

    de_novo = aprovar(cliente, c.ana, sugestao["interacao_id"],
                      corpo_agendamento(sugestao, inicio=local(SEGUNDA, "11:00").isoformat()))
    descarte = descartar(cliente, c.ana, sugestao["interacao_id"])

    for resposta in (de_novo, descarte):
        assert resposta.status_code == 409
        assert resposta.json() == {
            "detalhe": "Esta sugestão não está mais pendente.",
            "codigo": "sugestao_decidida",
        }
    assert len(agendamentos_de(conexao, c.paciente)) == (1 if primeira == "aprovar" else 0)


def test_consulta_nao_e_sugestao_e_da_404(cliente, groq, c):
    consulta = consultar(cliente, groq, c.ana, "cobrancas_pendentes")

    for resposta in (descartar(cliente, c.ana, consulta["interacao_id"]),
                     descartar(cliente, c.ana, ID_INEXISTENTE)):
        assert resposta.status_code == 404
        assert resposta.json() == {"detalhe": "Sugestão não encontrada."}


def test_psicologo_nao_aprova_nem_descarta_a_sugestao_de_outro(cliente, conexao, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    for quem in (c.bruno, c.carla):
        aprovacao = aprovar(cliente, quem, sugestao["interacao_id"], corpo_agendamento(sugestao))
        descarte = descartar(cliente, quem, sugestao["interacao_id"])
        for resposta in (aprovacao, descarte):
            assert resposta.status_code == 403
            assert resposta.json() == {
                "detalhe": "Só quem pediu a sugestão pode aprová-la ou descartá-la."
            }
    assert interacao(conexao, sugestao["interacao_id"])["resultado"] == "pendente"


# --------------------------------------------------------------------------
# 8. Token da proposta
# --------------------------------------------------------------------------


def _proposta_de(sugestao) -> dict:
    return ler_proposta(sugestao["sugestao"]["token"])["proposta"]


def _recusada(resposta, codigo=422, mensagem=MENSAGEM_PROPOSTA_INVALIDA) -> None:
    assert resposta.status_code == codigo, resposta.text
    assert resposta.json() == {"detalhe": mensagem}


def test_token_adulterado_e_recusado(cliente, conexao, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))
    token = sugestao["sugestao"]["token"]
    cabecalho, conteudo, assinatura = token.split(".")
    adulterada = assinatura[:-2] + ("AA" if assinatura[-2:] != "AA" else "BB")
    outro_segredo = jwt.encode(jwt.decode(token, options={"verify_signature": False}),
                               "outro-segredo-qualquer-com-tamanho-suficiente", algorithm="HS256")

    for falso in (f"{cabecalho}.{conteudo}.{adulterada}", outro_segredo, "isto-nao-e-token"):
        _recusada(aprovar(cliente, c.ana, sugestao["interacao_id"],
                          corpo_agendamento(sugestao, token=falso)))
    assert interacao(conexao, sugestao["interacao_id"])["resultado"] == "pendente"


def test_token_de_outra_interacao_e_recusado(cliente, conexao, groq, c):
    primeira = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))
    segunda = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "10:00"))

    _recusada(aprovar(cliente, c.ana, primeira["interacao_id"],
                      corpo_agendamento(primeira, token=segunda["sugestao"]["token"])))
    assert interacao(conexao, primeira["interacao_id"])["resultado"] == "pendente"
    assert agendamentos_de(conexao, c.paciente) == []


def test_token_de_outro_usuario_e_recusado(cliente, conexao, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))
    do_bruno, _ = criar_proposta(str(c.bruno["id"]), sugestao["interacao_id"],
                                 _proposta_de(sugestao))

    _recusada(aprovar(cliente, c.ana, sugestao["interacao_id"],
                      corpo_agendamento(sugestao, token=do_bruno)))


def test_token_vencido_da_409_mas_a_sugestao_pode_ser_descartada(cliente, conexao, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))
    vencido, expira_em = criar_proposta(
        str(c.ana["id"]), sugestao["interacao_id"], _proposta_de(sugestao),
        agora=datetime.now(timezone.utc) - timedelta(minutes=61),
    )
    assert expira_em < datetime.now(timezone.utc)

    vencida = aprovar(cliente, c.ana, sugestao["interacao_id"],
                      corpo_agendamento(sugestao, token=vencido))
    assert vencida.status_code == 409, vencida.text
    assert vencida.json() == {"detalhe": MENSAGEM_PROPOSTA_VENCIDA, "codigo": "sugestao_vencida"}
    assert interacao(conexao, sugestao["interacao_id"])["resultado"] == "pendente"

    assert descartar(cliente, c.ana, sugestao["interacao_id"]).status_code == 200
    assert interacao(conexao, sugestao["interacao_id"])["resultado"] == "descartado"


def test_proposta_vale_uma_hora(cliente, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    conteudo = jwt.decode(sugestao["sugestao"]["token"], options={"verify_signature": False})
    assert conteudo["exp"] - conteudo["iat"] == 3600
    assert conteudo["finalidade"] == "sugestao_ia"


def test_token_de_login_usado_como_proposta_e_recusado(cliente, conexao, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))
    login, _ = criar_token(str(c.ana["id"]))

    _recusada(aprovar(cliente, c.ana, sugestao["interacao_id"],
                      corpo_agendamento(sugestao, token=login)))
    assert interacao(conexao, sugestao["interacao_id"])["resultado"] == "pendente"


def test_proposta_usada_como_login_da_401(cliente, groq, c):
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    resposta = cliente.get(
        "/api/agendamentos",
        headers={"Authorization": f"Bearer {sugestao['sugestao']['token']}"},
    )

    assert resposta.status_code == 401
    assert resposta.json() == {"detalhe": MENSAGEM_TOKEN_INVALIDO}


def test_aprovacao_de_outro_tipo_e_recusada(cliente, conexao, groq, c):
    gravar_atendimento(conexao, c.paciente, c.ana, local(SEGUNDA, "09:00"))
    sugestao = sugerir_cancelamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    resposta = aprovar(cliente, c.ana, sugestao["interacao_id"], {
        "tipo": "agendamento", "token": sugestao["sugestao"]["token"],
        "paciente_id": str(c.paciente["id"]), "inicio": local(SEGUNDA, "11:00").isoformat(),
        "modalidade": "presencial",
    })

    _recusada(resposta, 422, "A aprovação não corresponde ao tipo da sugestão.")
    assert interacao(conexao, sugestao["interacao_id"])["resultado"] == "pendente"


# --------------------------------------------------------------------------
# 9. Concorrência
# --------------------------------------------------------------------------


def _aprovar_em_paralelo(url_banco, schema_de_teste, conexao, c, sugestao):
    """A primeira aprovação, na conexão do teste, chega até a decisão e segura a
    transação aberta. A segunda, com outro horário, roda a rota inteira numa
    segunda conexão. Quando ela fica parada num bloqueio, a primeira faz commit.
    Devolve o erro da segunda, ou None se ela também aprovou."""
    interacao_id = sugestao["interacao_id"]
    primeira = AprovacaoAgendamento(**corpo_agendamento(sugestao))
    usuario = logado(c.ana)

    assistente = ServicoAssistente(conexao, usuario)
    resultado = assistente.conferir_aprovacao(interacao_id, primeira)
    ServicoAgenda(conexao, usuario, origem="assistente_ia").criar(AgendamentoCriar(
        paciente_id=primeira.paciente_id, psicologo_id=c.ana["id"],
        inicio=primeira.inicio, modalidade=primeira.modalidade,
    ))
    assistente.registrar_decisao(interacao_id, resultado)

    segunda = AprovacaoAgendamento(
        **corpo_agendamento(sugestao, inicio=local(SEGUNDA, "11:00").isoformat())
    )
    outra = criar_conexao(url_banco, schema_de_teste)
    saida = {}

    def aprovar_na_rota():
        try:
            router_ia.aprovar(
                conexao=outra, interacao_id=interacao_id,
                request=SimpleNamespace(client=None), dados=segunda,
                usuario=usuario, http=None,
            )
            outra.commit()
            saida["erro"] = None
        except Exception as erro:  # noqa: BLE001  (o teste confere qual foi)
            outra.rollback()
            saida["erro"] = erro

    try:
        thread = threading.Thread(target=aprovar_na_rota)
        thread.start()
        _esperar_bloqueio(url_banco, outra.info.backend_pid, thread)
        conexao.commit()
        thread.join(timeout=10)
        return saida["erro"]
    finally:
        outra.close()


def test_duas_aprovacoes_simultaneas_executam_a_acao_uma_vez(
    cliente, conexao, url_banco, schema_de_teste, groq, c
):
    """A segunda aprovação espera no FOR UPDATE da sugestão e depois a vê decidida."""
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    erro = _aprovar_em_paralelo(url_banco, schema_de_teste, conexao, c, sugestao)

    assert isinstance(erro, Conflito), erro
    assert erro.mensagem == "Esta sugestão não está mais pendente."
    assert [a["inicio"] for a in agendamentos_de(conexao, c.paciente)] == [
        local(SEGUNDA, "09:00")
    ]
    assert interacao(conexao, sugestao["interacao_id"])["resultado"] == "aprovado"


def test_controle_negativo_sem_bloqueio_a_acao_executa_duas_vezes(
    cliente, conexao, url_banco, schema_de_teste, groq, c, monkeypatch
):
    """Sem o FOR UPDATE e sem o filtro de pendente no UPDATE, as duas aprovações
    passam, e a sugestão vira dois agendamentos. Prova que o teste acima percebe
    a falta do bloqueio."""
    sem_bloqueio = modulo_repositorio_ia.SQL_BUSCAR_PARA_ATUALIZAR.replace(" FOR UPDATE", "")
    sem_filtro = modulo_repositorio_ia.SQL_REGISTRAR_DECISAO.replace(
        " AND resultado = 'pendente'", "")
    assert sem_bloqueio != modulo_repositorio_ia.SQL_BUSCAR_PARA_ATUALIZAR
    assert sem_filtro != modulo_repositorio_ia.SQL_REGISTRAR_DECISAO
    monkeypatch.setattr(modulo_repositorio_ia, "SQL_BUSCAR_PARA_ATUALIZAR", sem_bloqueio)
    monkeypatch.setattr(modulo_repositorio_ia, "SQL_REGISTRAR_DECISAO", sem_filtro)
    sugestao = sugerir_agendamento(cliente, groq, c, local(SEGUNDA, "09:00"))

    erro = _aprovar_em_paralelo(url_banco, schema_de_teste, conexao, c, sugestao)

    assert erro is None
    assert [a["inicio"] for a in agendamentos_de(conexao, c.paciente)] == [
        local(SEGUNDA, "09:00"), local(SEGUNDA, "11:00")
    ]
