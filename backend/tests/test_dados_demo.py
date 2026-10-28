"""Testes da Etapa 12.1: dados de demonstração (python -m app.dados_demo).

O script grava pelos repositórios, numa transação só, sem auditoria e sem
interacao_ia. Os testes usam um "agora" simulado, passado ao popular(), para
conferir as datas em dias diferentes da semana e do mês.
"""

from __future__ import annotations

import dataclasses
import json
import logging
from collections import Counter
from contextlib import contextmanager
from datetime import datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import httpx
import pytest
from cryptography.fernet import Fernet

from app import config as modulo_config
from app import dados_demo
from app.db import transacao
from app.dados_demo import (
    EMAIL_PSICOLOGO,
    MARCA_DEMONSTRACAO,
    PACIENTES,
    RecusaDemo,
    _blocos_da_grade,
    planejar,
    popular,
)
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.agenda.servico import motivo_fora_da_grade
from app.modulos.configuracao.repositorio import RepositorioHorarioAtendimento
from app.modulos.financeiro.repositorio import RepositorioCobranca, RepositorioPagamento
from app.modulos.ia.funcoes import Contexto, executar
from app.modulos.pacientes.cpf import digito_verificador_confere
from app.modulos.pacientes.repositorio import RepositorioPaciente
from app.seguranca import cripto
from app.seguranca.senha import conferir
from app.tempo import periodos_de_referencia
from tests.test_pacientes import gravar_paciente
from tests.test_usuarios import cliente, criar_usuario, token_de  # noqa: F401  (cliente é fixture)

FUSO = ZoneInfo("America/Sao_Paulo")
# Senha só dos testes: o script real lê a DEMO_SENHA_PSICOLOGO do .env
SENHA = "Demonstracao#2026"
# Uma quarta-feira no meio do mês, durante a manhã
QUARTA = datetime(2026, 10, 28, 11, 20, tzinfo=FUSO)

TABELAS = (
    "usuario", "configuracao_atendimento", "horario_atendimento", "paciente",
    "responsavel_legal", "agendamento", "prontuario", "prontuario_encerramento", "sessao",
    "sessao_adendo", "cobranca", "pagamento", "integracao_google", "interacao_ia",
    "log_auditoria",
)

COLUNAS_CIFRADAS = (
    ("prontuario", "demanda_inicial"),
    ("prontuario", "objetivos_trabalho"),
    ("prontuario_encerramento", "observacoes"),
    ("sessao", "anotacoes_topicos"),
    ("sessao", "registro_evolucao"),
    ("sessao_adendo", "texto"),
)


@pytest.fixture(autouse=True)
def configuracao_da_demo(monkeypatch):
    """Chave de criptografia própria do teste e a senha de demonstração."""
    com_demo = dataclasses.replace(
        modulo_config.config,
        chaves_criptografia=(Fernet.generate_key().decode(),),
        demo_senha_psicologo=SENHA,
    )
    monkeypatch.setattr(modulo_config, "config", com_demo)
    return com_demo


def _trocar_configuracao(monkeypatch, **mudancas):
    monkeypatch.setattr(
        modulo_config, "config", dataclasses.replace(modulo_config.config, **mudancas)
    )


def popular_e_gravar(conexao, agora=QUARTA, senha=SENHA) -> Counter:
    criados = popular(conexao, senha, agora)
    conexao.commit()
    return criados


def contar(conexao) -> dict[str, int]:
    resultado = {}
    with conexao.cursor() as cursor:
        for tabela in TABELAS:
            cursor.execute(f"SELECT count(*) AS total FROM {tabela}")
            resultado[tabela] = cursor.fetchone()["total"]
    conexao.commit()
    return resultado


def linhas(conexao, sql, parametros=None) -> list[dict]:
    with conexao.cursor() as cursor:
        cursor.execute(sql, parametros)
        resultado = cursor.fetchall()
    conexao.commit()
    return resultado


def psicologo_demo(conexao) -> dict:
    [linha] = linhas(conexao, "SELECT * FROM usuario WHERE email = %s", (EMAIL_PSICOLOGO,))
    return linha


@contextmanager
def _transacao_de_teste(url_banco, schema_de_teste):
    with transacao(url_banco, schema_de_teste) as conexao:
        yield conexao


@pytest.fixture
def main_no_banco_de_teste(monkeypatch, url_banco, schema_de_teste):
    """O main() do comando, com a transação aberta no schema dos testes."""
    monkeypatch.setattr(
        dados_demo, "transacao", lambda: _transacao_de_teste(url_banco, schema_de_teste)
    )
    return dados_demo.main


# --------------------------------------------------------------------------
# Popula de verdade
# --------------------------------------------------------------------------


def test_comando_popula_e_faz_commit(conexao, main_no_banco_de_teste, capsys):
    assert main_no_banco_de_teste() == 0

    saida = capsys.readouterr().out
    totais = contar(conexao)  # outra conexão: só enxerga o que teve commit
    plano = planejar(datetime.now(FUSO))
    assert totais["usuario"] == 1
    assert totais["configuracao_atendimento"] == 1
    assert totais["horario_atendimento"] == 10
    assert totais["paciente"] == len(PACIENTES) == 6
    assert totais["responsavel_legal"] == 1
    assert totais["prontuario"] == 6
    assert totais["prontuario_encerramento"] == 1
    assert totais["sessao_adendo"] == 1
    assert abs(totais["agendamento"] - len(plano.atendimentos)) <= 1  # o relógio andou
    assert totais["sessao"] > 40
    assert totais["cobranca"] > 40
    assert totais["pagamento"] > 20
    assert EMAIL_PSICOLOGO in saida
    assert SENHA not in saida


def test_quantidades_conferem_com_o_resumo(conexao):
    criados = popular_e_gravar(conexao)

    totais = contar(conexao)
    for tabela, quantidade in criados.items():
        assert totais[tabela] == quantidade, tabela
    plano = planejar(QUARTA)
    assert totais["agendamento"] == len(plano.atendimentos)
    status = Counter(
        linha["status"] for linha in linhas(conexao, "SELECT status FROM agendamento")
    )
    assert set(status) == {"realizado", "falta", "cancelado", "agendado", "confirmado"}
    modalidades = {linha["modalidade"] for linha in linhas(conexao, "SELECT modalidade FROM agendamento")}
    assert modalidades == {"presencial", "online"}
    [grupos] = linhas(
        conexao,
        "SELECT count(DISTINCT grupo_recorrencia_id) AS series, "
        "count(*) FILTER (WHERE grupo_recorrencia_id IS NULL) AS avulsos FROM agendamento",
    )
    assert grupos["series"] >= 4 and grupos["avulsos"] > 0


def test_variedade_dos_pacientes_e_do_prontuario(conexao):
    popular_e_gravar(conexao)

    pacientes = {p["nome_completo"]: p for p in linhas(conexao, "SELECT * FROM paciente")}
    assert pacientes["Juliana Pereira Campos"]["nome_social"] == "Caio Campos"
    assert pacientes["Lucas Andrade Moreira"]["contato_emergencia_nome"] is not None
    assert len({p["valor_sessao_acordado"] for p in pacientes.values()}) == 6
    beatriz = pacientes["Beatriz Almeida Rocha"]
    assert (QUARTA.date() - beatriz["data_nascimento"]).days < 18 * 365
    [responsavel] = linhas(conexao, "SELECT * FROM responsavel_legal")
    assert (responsavel["paciente_id"], responsavel["vinculo"]) == (beatriz["id"], "mae")
    renato = pacientes["Renato Farias Lopes"]
    assert renato["ativo"] is False
    [prontuario] = linhas(
        conexao, "SELECT * FROM prontuario WHERE paciente_id = %s", (renato["id"],)
    )
    assert prontuario["situacao"] == "encerrado"
    [encerramento] = linhas(conexao, "SELECT * FROM prontuario_encerramento")
    assert encerramento["motivo"] == "alta"
    sessoes = Counter(s["situacao_registro"] for s in linhas(conexao, "SELECT * FROM sessao"))
    assert sessoes["rascunho"] == 1
    # D-E5-3: o paciente inativo não tem agendamento futuro em aberto
    assert RepositorioAgendamento(conexao).contar_agendamentos_futuros_em_aberto(
        str(renato["id"])
    ) == 0


def test_cancelamento_e_finalizacao_com_a_data_certa(conexao):
    popular_e_gravar(conexao)

    cancelados = linhas(
        conexao,
        "SELECT a.*, (SELECT count(*) FROM cobranca c WHERE c.agendamento_id = a.id) AS cobrancas "
        "FROM agendamento a WHERE status = 'cancelado' ORDER BY inicio",
    )
    assert cancelados
    for cancelado in cancelados:
        assert cancelado["cancelado_em"] < cancelado["inicio"]
        assert cancelado["cancelado_em"] <= QUARTA
        antecedencia = cancelado["inicio"] - cancelado["cancelado_em"]
        tardio = antecedencia < timedelta(hours=24)
        # A mesma regra da agenda: só o cancelamento tardio pelo paciente cobra
        esperado = 1 if cancelado["origem_cancelamento"] == "paciente" and tardio else 0
        assert cancelado["cobrancas"] == esperado
    assert {c["origem_cancelamento"] for c in cancelados} == {"paciente", "profissional"}

    finalizadas = linhas(
        conexao,
        "SELECT s.finalizado_em, a.fim FROM sessao s JOIN agendamento a ON a.id = s.agendamento_id "
        "WHERE s.situacao_registro = 'finalizado'",
    )
    for sessao in finalizadas:
        assert sessao["fim"] < sessao["finalizado_em"] <= QUARTA
        assert sessao["finalizado_em"] - sessao["fim"] <= timedelta(hours=3)


def test_cobranca_segue_a_regra_do_sistema(conexao):
    popular_e_gravar(conexao)

    agendamentos = linhas(
        conexao,
        "SELECT a.status, a.inicio, p.valor_sessao_acordado, c.valor, c.data_vencimento "
        "FROM agendamento a JOIN paciente p ON p.id = a.paciente_id "
        "LEFT JOIN cobranca c ON c.agendamento_id = a.id",
    )
    faltas = Counter()
    for linha in agendamentos:
        if linha["status"] == "realizado":
            # D-E8-1: todo realizado gera cobrança com o valor acordado
            assert linha["valor"] == linha["valor_sessao_acordado"]
        if linha["status"] == "falta":
            faltas["com" if linha["valor"] is not None else "sem"] += 1
        if linha["status"] in ("agendado", "confirmado"):
            assert linha["valor"] is None
        if linha["valor"] is not None:
            assert linha["data_vencimento"] == linha["inicio"].astimezone(FUSO).date() + timedelta(days=7)
    assert faltas["com"] >= 1 and faltas["sem"] >= 1

    pagamentos = linhas(
        conexao,
        "SELECT p.*, c.valor AS valor_cobranca, c.cancelada, a.inicio FROM pagamento p "
        "JOIN cobranca c ON c.id = p.cobranca_id JOIN agendamento a ON a.id = c.agendamento_id",
    )
    psicologo = psicologo_demo(conexao)
    assert len({p["forma_pagamento"] for p in pagamentos}) == 5
    for pagamento in pagamentos:
        assert pagamento["valor"] <= pagamento["valor_cobranca"]
        assert pagamento["cancelada"] is False
        assert pagamento["inicio"].astimezone(FUSO).date() <= pagamento["data_pagamento"]
        assert pagamento["data_pagamento"] <= QUARTA.date()  # D-E8-4
        assert pagamento["registrado_por"] == psicologo["id"]
    [isenta] = linhas(conexao, "SELECT * FROM cobranca WHERE cancelada")
    assert isenta["motivo_cancelamento"] == "isencao"


# --------------------------------------------------------------------------
# Convive com dados existentes
# --------------------------------------------------------------------------


def _foto(conexao) -> dict[str, dict]:
    """Cada linha de cada tabela, pelo id, como JSON."""
    foto = {}
    with conexao.cursor() as cursor:
        for tabela in TABELAS:
            cursor.execute(f"SELECT id::text AS id, to_jsonb(t)::text AS linha FROM {tabela} t")
            foto[tabela] = {linha["id"]: linha["linha"] for linha in cursor.fetchall()}
    conexao.commit()
    return foto


def _numeros_do_psicologo(conexao, psicologo_id: str, agora: datetime) -> dict:
    """As funções da IA e os três indicadores da tela inicial."""
    hoje = agora.date()
    periodos = periodos_de_referencia(hoje)
    contexto = Contexto(
        psicologo_id=psicologo_id, mencoes={}, agora=agora, fuso=FUSO,
        agendamentos=RepositorioAgendamento(conexao), cobrancas=RepositorioCobranca(conexao),
        horarios=RepositorioHorarioAtendimento(conexao), pacientes=RepositorioPaciente(conexao),
    )

    def funcao(nome, periodo=None):
        argumentos = {}
        if periodo is not None:
            de, ate = periodos[periodo]
            argumentos = {"de": de.isoformat(), "ate": ate.isoformat()}
        return executar(nome, json.dumps(argumentos), contexto).para_tela

    agendamentos = RepositorioAgendamento(conexao)
    inicio_do_dia = datetime.combine(hoje, datetime.min.time(), tzinfo=FUSO)
    numeros = {
        "atendimentos_esta_semana": funcao("resumo_atendimentos", "esta semana"),
        "atendimentos_mes_passado": funcao("resumo_atendimentos", "mês passado"),
        "financeiro_este_mes": funcao("resumo_financeiro", "este mês"),
        "faltas_este_mes": funcao("faltas_no_periodo", "este mês"),
        "cobrancas_pendentes": funcao("cobrancas_pendentes"),
        "atendimentos_hoje": len([
            a for a in agendamentos.listar(
                psicologo_id=psicologo_id, de=inicio_do_dia, ate=inicio_do_dia + timedelta(days=1)
            )
            if a["status"] != "cancelado"
        ]),
        "cobrancas_vencidas": len(
            RepositorioCobranca(conexao).listar(psicologo_id=psicologo_id, vencidas_ate=hoje)
        ),
        "sessoes_sem_registro": len(agendamentos.listar(
            psicologo_logado_id=psicologo_id, status="realizado", sem_sessao=True
        )),
    }
    amanha = hoje + timedelta(days=1)
    numeros["horarios_livres_amanha"] = executar(
        "horarios_livres", json.dumps({"de": amanha.isoformat(), "ate": amanha.isoformat()}),
        contexto,
    ).para_tela
    conexao.commit()
    return numeros


@pytest.fixture
def outro_psicologo(conexao):
    """Um psicólogo com pacientes, agenda, cobranças e pagamento, como no banco de
    desenvolvimento."""
    psicologo = criar_usuario(
        conexao, email="outro@clinica.com", perfil="psicologo", crp="06/123456",
        acesso_administrativo=True,
    )
    paciente = gravar_paciente(conexao, nome="Paula Mendes", cpf="12345678901",
                               valor_sessao_acordado=Decimal("120.00"))
    agendamentos = RepositorioAgendamento(conexao)
    cobrancas = RepositorioCobranca(conexao)
    psicologo_id, paciente_id = str(psicologo["id"]), str(paciente["id"])
    for dias, status in ((-8, "realizado"), (-2, "realizado"), (-1, "falta"), (3, "agendado")):
        inicio = datetime.combine(
            QUARTA.date() + timedelta(days=dias), datetime.min.time(), tzinfo=FUSO
        ) + timedelta(hours=10)
        agendamento = agendamentos.inserir(
            paciente_id=paciente_id, psicologo_id=psicologo_id, inicio=inicio,
            fim=inicio + timedelta(minutes=50), modalidade="presencial",
        )
        if status != "agendado":
            agendamentos.alterar_status(str(agendamento["id"]), status)
            cobranca = cobrancas.inserir(
                agendamento_id=str(agendamento["id"]), valor=Decimal("120.00"),
                data_vencimento=inicio.date(),
            )
            if dias == -8:
                RepositorioPagamento(conexao).inserir(
                    cobranca_id=str(cobranca["id"]), valor=Decimal("120.00"),
                    data_pagamento=inicio.date(), forma_pagamento="pix",
                    registrado_por=psicologo_id,
                )
    RepositorioHorarioAtendimento(conexao).inserir(
        psicologo_id, dia_semana=4, hora_inicio=time(8), hora_fim=time(18)
    )
    conexao.commit()
    return psicologo


def test_convive_com_dados_existentes_sem_mudar_nenhuma_linha(conexao, outro_psicologo):
    antes = _foto(conexao)
    numeros_antes = _numeros_do_psicologo(conexao, str(outro_psicologo["id"]), QUARTA)

    popular_e_gravar(conexao)

    depois = _foto(conexao)
    for tabela, linhas_antes in antes.items():
        for identificador, linha in linhas_antes.items():
            assert depois[tabela].get(identificador) == linha, (tabela, identificador)
    assert len(depois["agendamento"]) > len(antes["agendamento"])
    assert _numeros_do_psicologo(conexao, str(outro_psicologo["id"]), QUARTA) == numeros_antes


# --------------------------------------------------------------------------
# Proteções e tudo ou nada
# --------------------------------------------------------------------------


@pytest.mark.parametrize("caso", ["producao", "senha_vazia", "senha_fraca", "sem_chave"])
def test_recusa_sem_gravar_nada(conexao, main_no_banco_de_teste, monkeypatch, capsys, caso):
    mudancas = {
        "producao": {"ambiente": "producao"},
        "senha_vazia": {"demo_senha_psicologo": ""},
        "senha_fraca": {"demo_senha_psicologo": "fraca"},
        "sem_chave": {"chaves_criptografia": ()},
    }[caso]
    _trocar_configuracao(monkeypatch, **mudancas)

    assert main_no_banco_de_teste() == 1

    saida = capsys.readouterr().out
    assert "Nada foi gravado" in saida
    assert "fraca" not in saida
    assert sum(contar(conexao).values()) == 0
    with pytest.raises(RecusaDemo):
        popular(conexao, modulo_config.config.demo_senha_psicologo, QUARTA)
    conexao.rollback()


def test_recusa_quando_o_psicologo_de_demonstracao_ja_existe(conexao, main_no_banco_de_teste,
                                                               capsys):
    popular_e_gravar(conexao)
    antes = contar(conexao)

    assert main_no_banco_de_teste() == 1

    assert "já existe" in capsys.readouterr().out
    assert contar(conexao) == antes


def test_colisao_de_cpf_desfaz_tudo_com_mensagem_clara(conexao, main_no_banco_de_teste, capsys):
    gravar_paciente(conexao, nome="Paciente Antigo", cpf=PACIENTES[2].cpf)
    antes = contar(conexao)

    assert main_no_banco_de_teste() == 1

    saida = capsys.readouterr().out
    assert "Este CPF já está cadastrado." in saida
    assert "Nada foi gravado" in saida
    assert PACIENTES[2].cpf not in saida
    assert contar(conexao) == antes


def test_erro_no_meio_nao_deixa_nenhuma_linha(conexao, url_banco, schema_de_teste, monkeypatch):
    inserir_original = RepositorioCobranca.inserir
    chamadas = Counter()

    def falhar_na_decima(self, **dados):
        chamadas["cobranca"] += 1
        if chamadas["cobranca"] == 10:
            raise RuntimeError("erro forçado no meio do script")
        return inserir_original(self, **dados)

    monkeypatch.setattr(RepositorioCobranca, "inserir", falhar_na_decima)

    with pytest.raises(RuntimeError):
        with transacao(url_banco, schema_de_teste) as outra:
            popular(outra, SENHA, QUARTA)

    assert chamadas["cobranca"] == 10
    assert sum(contar(conexao).values()) == 0


# --------------------------------------------------------------------------
# Cifra, senha e CPFs
# --------------------------------------------------------------------------


def test_conteudo_clinico_cifrado_com_a_cifra_do_sistema(conexao):
    popular_e_gravar(conexao)

    total = 0
    for tabela, coluna in COLUNAS_CIFRADAS:
        for linha in linhas(conexao, f"SELECT {coluna} AS dado FROM {tabela} WHERE {coluna} IS NOT NULL"):
            cifrado = bytes(linha["dado"])
            texto = cripto.decifrar(cifrado).decode("utf-8")
            assert texto.startswith(MARCA_DEMONSTRACAO), (tabela, coluna)
            assert texto.encode("utf-8") not in cifrado
            assert b"fict" not in cifrado and b"Sess" not in cifrado
            total += 1
    assert total > 50


def test_senha_confere_e_nao_aparece_na_saida_nem_no_log(conexao, main_no_banco_de_teste,
                                                          capsys, caplog):
    caplog.set_level(logging.DEBUG)

    assert main_no_banco_de_teste() == 0

    psicologo = psicologo_demo(conexao)
    assert conferir(psicologo["senha_hash"], SENHA)[0] is True
    assert psicologo["senha_provisoria"] is False
    assert (psicologo["perfil"], psicologo["acesso_administrativo"]) == ("psicologo", True)
    assert SENHA not in capsys.readouterr().out
    assert SENHA not in caplog.text
    assert SENHA not in repr(modulo_config.config)


def test_todos_os_cpfs_tem_digito_verificador_invalido(conexao):
    popular_e_gravar(conexao)

    cpfs = [linha["cpf"] for linha in linhas(conexao, "SELECT cpf FROM paciente")]
    cpfs += [linha["cpf"] for linha in linhas(conexao, "SELECT cpf FROM responsavel_legal")]
    assert len(cpfs) == 7
    for cpf in cpfs:
        assert len(cpf) == 11 and cpf.isdigit()
        assert digito_verificador_confere(cpf) is False


# --------------------------------------------------------------------------
# Datas relativas ao dia em que roda
# --------------------------------------------------------------------------


@pytest.mark.parametrize("agora", [
    datetime(2026, 10, 26, 13, 0, tzinfo=FUSO),  # segunda, no intervalo do almoço
    datetime(2026, 10, 30, 18, 30, tzinfo=FUSO),  # sexta, depois do expediente
    datetime(2026, 11, 1, 10, 0, tzinfo=FUSO),  # domingo e dia 1
    datetime(2026, 12, 1, 7, 0, tzinfo=FUSO),  # dia 1 numa terça, antes da grade
    datetime(2026, 10, 28, 9, 30, tzinfo=FUSO),  # com um atendimento em andamento
], ids=["segunda", "sexta", "domingo_dia_1", "dia_1_cedo", "em_andamento"])
def test_datas_respeitam_a_grade_e_o_momento(conexao, agora):
    plano = planejar(agora)
    blocos = _blocos_da_grade()
    ocupados = sorted(
        (a for a in plano.atendimentos if a.status != "cancelado"), key=lambda a: a.inicio
    )
    for anterior, seguinte in zip(ocupados, ocupados[1:]):
        assert anterior.fim <= seguinte.inicio  # sem sobreposição, como no EXCLUDE
    for atendimento in plano.atendimentos:
        assert motivo_fora_da_grade(blocos, atendimento.inicio, atendimento.fim) is None
        if atendimento.status in ("realizado", "falta"):
            assert atendimento.fim <= agora
        if atendimento.status in ("agendado", "confirmado"):
            assert atendimento.inicio > agora
        if atendimento.status == "cancelado":
            assert atendimento.cancelado_em < atendimento.inicio
            assert atendimento.cancelado_em <= agora
        if atendimento.finalizado_em is not None:
            assert atendimento.finalizado_em <= agora
    semanas = {a.semana for a in plano.atendimentos}
    assert min(semanas) == -6 and max(semanas) == 2

    # E o banco aceita (grade, EXCLUDE, triggers e CHECKs)
    popular_e_gravar(conexao, agora=agora)
    assert contar(conexao)["agendamento"] == len(plano.atendimentos)


def test_no_dia_1_este_mes_tem_os_agendamentos_futuros():
    plano = planejar(datetime(2026, 12, 1, 7, 0, tzinfo=FUSO))
    este_mes = [a for a in plano.atendimentos if a.inicio.month == 12]
    assert este_mes and all(a.status in ("agendado", "confirmado", "cancelado") for a in este_mes)


# --------------------------------------------------------------------------
# Serve para a demonstração
# --------------------------------------------------------------------------


def test_funcoes_da_ia_e_indicadores_tem_o_que_mostrar(conexao):
    popular_e_gravar(conexao)

    numeros = _numeros_do_psicologo(conexao, str(psicologo_demo(conexao)["id"]), QUARTA)

    assert numeros["atendimentos_esta_semana"]["por_status"]["realizado"] > 0
    assert numeros["atendimentos_mes_passado"]["por_status"]["realizado"] > 0
    faltas = numeros["faltas_este_mes"]["faltas"]
    assert faltas["com_cobranca"] + faltas["sem_cobranca"] > 0
    assert numeros["cobrancas_pendentes"]["quantidade"] > 0
    assert numeros["horarios_livres_amanha"]["horarios"]
    assert numeros["atendimentos_hoje"] > 0
    assert numeros["cobrancas_vencidas"] > 0
    assert numeros["sessoes_sem_registro"] > 0


# --------------------------------------------------------------------------
# Nada sai do sistema e nada é inventado
# --------------------------------------------------------------------------


def test_nenhuma_requisicao_externa(conexao, monkeypatch):
    enviadas = []
    monkeypatch.setattr(httpx.Client, "send", lambda self, *a, **k: enviadas.append(a))

    popular_e_gravar(conexao)

    assert enviadas == []
    [linha] = linhas(
        conexao, "SELECT count(*) FILTER (WHERE google_event_id IS NOT NULL) AS com_evento "
        "FROM agendamento",
    )
    assert linha["com_evento"] == 0


def test_sem_auditoria_nem_interacao_ia(conexao):
    popular_e_gravar(conexao)

    totais = contar(conexao)
    assert totais["log_auditoria"] == 0
    assert totais["interacao_ia"] == 0
    assert totais["integracao_google"] == 0


# --------------------------------------------------------------------------
# Pela API, como na demonstração
# --------------------------------------------------------------------------


def test_login_pela_api_com_o_email_de_demonstracao(conexao, cliente):
    popular_e_gravar(conexao, agora=datetime.now(FUSO))

    resposta = cliente.post("/api/auth/login", json={"email": EMAIL_PSICOLOGO, "senha": SENHA})

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["usuario"]["email"] == EMAIL_PSICOLOGO
    assert resposta.json()["usuario"]["senha_provisoria"] is False


def test_rotas_de_leitura_respondem_com_os_dados_de_demonstracao(conexao, cliente):
    popular_e_gravar(conexao, agora=datetime.now(FUSO))
    psicologo = psicologo_demo(conexao)
    cabecalho = token_de(psicologo)

    agenda = cliente.get(
        "/api/agendamentos", params={"psicologo_id": str(psicologo["id"])}, headers=cabecalho
    )
    cobrancas = cliente.get("/api/cobrancas", headers=cabecalho)
    vencidas = cliente.get("/api/cobrancas", params={"vencidas": "true"}, headers=cabecalho)
    prontuarios = cliente.get("/api/prontuarios", headers=cabecalho)
    for resposta in (agenda, cobrancas, vencidas, prontuarios):
        assert resposta.status_code == 200, resposta.text

    assert agenda.json()
    situacoes = {c["situacao"] for c in cobrancas.json()}
    assert {"quitada", "parcial", "pendente", "cancelada"} <= situacoes
    assert vencidas.json()
    assert {c["situacao"] for c in vencidas.json()} <= {"pendente", "parcial"}
    assert prontuarios.json()

    paciente_id = next(
        p["paciente_id"] for p in prontuarios.json() if p["situacao"] == "em_acompanhamento"
    )
    prontuario = cliente.get(f"/api/pacientes/{paciente_id}/prontuario", headers=cabecalho)
    assert prontuario.status_code == 200, prontuario.text
    assert prontuario.json()["demanda_inicial"].startswith(MARCA_DEMONSTRACAO)
    sessao_id = next(
        a["sessao_id"] for a in agenda.json() if a["sessao_id"] is not None
    )
    sessao = cliente.get(f"/api/sessoes/{sessao_id}", headers=cabecalho)
    assert sessao.status_code == 200, sessao.text
