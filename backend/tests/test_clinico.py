"""Testes da Etapa 7: prontuário, sessão, adendo, encerramento e reabertura."""

from __future__ import annotations

import dataclasses
import logging
import threading
import time as relogio
from datetime import datetime, timedelta, timezone

import psycopg
import pytest
from cryptography.fernet import Fernet

from app import config as modulo_config
from app.db import criar_conexao
from app.erros import Conflito, RegraViolada
from app.modulos.agenda.servico import ServicoAgenda
from app.modulos.clinico.schemas import EncerramentoCriar, SessaoCriar
from app.modulos.clinico.servico import ServicoClinico
from app.seguranca import cripto
from app.tempo import hoje
from tests.test_agenda import (  # noqa: F401  (c é fixture)
    SEGUNDA,
    agendar,
    c,
    gravar,
    local,
    logado,
)
from tests.test_pacientes import gravar_paciente
from tests.test_usuarios import (  # noqa: F401  (cliente é fixture)
    auditoria,
    cliente,
    token_de,
)

ID_INEXISTENTE = "00000000-0000-0000-0000-000000000000"


# --------------------------------------------------------------------------
# Apoio
# --------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def chave(monkeypatch):
    """Toda a etapa precisa da chave. Os testes geram a própria."""
    com_chave = dataclasses.replace(
        modulo_config.config, chaves_criptografia=(Fernet.generate_key().decode(),)
    )
    monkeypatch.setattr(modulo_config, "config", com_chave)
    return com_chave


def atendimento(conexao, c, *, horas=2, status="realizado", psicologo=None, paciente=None):
    """Agendamento no passado, gravado direto por SQL, já no status pedido."""
    inicio = datetime.now(timezone.utc) - timedelta(hours=horas)
    gravado = gravar(conexao, paciente or c.paciente, psicologo or c.ana, inicio, status=status)
    return {**gravado, "inicio": inicio}


def data_local(instante: datetime):
    return instante.astimezone(modulo_config.config.fuso).date()


def criar_sessao(cliente, quem, agendamento, **textos):
    return cliente.post(
        "/api/sessoes", json={"agendamento_id": agendamento["id"], **textos},
        headers=token_de(quem),
    )


def sessao_ok(cliente, quem, agendamento, **textos) -> dict:
    resposta = criar_sessao(cliente, quem, agendamento, **textos)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def finalizar(cliente, quem, sessao):
    return cliente.post(
        f"/api/sessoes/{sessao['id']}/finalizar",
        json={"atualizado_em": sessao["atualizado_em"]}, headers=token_de(quem),
    )


def sessao_finalizada(cliente, c, conexao, *, horas=2, **textos) -> dict:
    textos.setdefault("registro_evolucao", "Evolução registrada.")
    sessao = sessao_ok(cliente, c.ana, atendimento(conexao, c, horas=horas), **textos)
    resposta = finalizar(cliente, c.ana, sessao)
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def prontuario_de(conexao, paciente) -> dict | None:
    linha = conexao.execute(
        "SELECT * FROM prontuario WHERE paciente_id = %s", (paciente["id"],)
    ).fetchone()
    conexao.commit()
    return linha


def linha(conexao, tabela: str, identificador) -> dict:
    resultado = conexao.execute(f"SELECT * FROM {tabela} WHERE id = %s", (identificador,)).fetchone()
    conexao.commit()
    return resultado


def contar(conexao, sql: str, parametros=()) -> int:
    total = conexao.execute(sql, parametros).fetchone()["total"]
    conexao.commit()
    return total


def encerrar(cliente, quem, prontuario_id, **dados):
    dados.setdefault("motivo", "alta")
    return cliente.post(f"/api/prontuarios/{prontuario_id}/encerrar", json=dados,
                        headers=token_de(quem))


def reabrir(cliente, quem, prontuario_id):
    return cliente.post(f"/api/prontuarios/{prontuario_id}/reabrir", headers=token_de(quem))


def ultima_auditoria(conexao) -> dict:
    return auditoria(conexao)[-1]


def auditoria_de(conexao, acao, entidade, entidade_id, usuario) -> dict:
    return {"acao": acao, "entidade": entidade, "entidade_id": str(entidade_id),
            "usuario_id": str(usuario["id"])}


# --------------------------------------------------------------------------
# 1. Cifragem: evidência para o artigo
# --------------------------------------------------------------------------

MARCADORES = {
    "anotacoes": "MARCADOR-ANOTACOES-7f3a",
    "evolucao": "MARCADOR-EVOLUCAO-91c2",
    "demanda": "MARCADOR-DEMANDA-44be",
    "objetivos": "MARCADOR-OBJETIVOS-0d7e",
    "adendo": "MARCADOR-ADENDO-b5a1",
    "observacoes": "MARCADOR-OBSERVACOES-e208",
}


def _confere_cifrado(valor_no_banco, marcador: str) -> None:
    cru = bytes(valor_no_banco)
    assert marcador.encode("utf-8") not in cru
    assert cripto.decifrar(cru) == marcador.encode("utf-8")


def fluxo_com_marcadores(cliente, conexao, c) -> dict:
    """Passa um marcador por cada uma das seis colunas cifradas e confere o banco."""
    sessao = sessao_ok(cliente, c.ana, atendimento(conexao, c),
                       anotacoes_topicos=MARCADORES["anotacoes"],
                       registro_evolucao=MARCADORES["evolucao"])
    gravada = linha(conexao, "sessao", sessao["id"])
    _confere_cifrado(gravada["anotacoes_topicos"], MARCADORES["anotacoes"])
    _confere_cifrado(gravada["registro_evolucao"], MARCADORES["evolucao"])

    prontuario = prontuario_de(conexao, c.paciente)
    alterado = cliente.patch(
        f"/api/prontuarios/{prontuario['id']}",
        json={"demanda_inicial": MARCADORES["demanda"],
              "objetivos_trabalho": MARCADORES["objetivos"],
              "atualizado_em": prontuario["atualizado_em"].isoformat()},
        headers=token_de(c.ana),
    )
    assert alterado.status_code == 200, alterado.text
    gravado = prontuario_de(conexao, c.paciente)
    _confere_cifrado(gravado["demanda_inicial"], MARCADORES["demanda"])
    _confere_cifrado(gravado["objetivos_trabalho"], MARCADORES["objetivos"])

    assert finalizar(cliente, c.ana, sessao).status_code == 200
    adendo = cliente.post(f"/api/sessoes/{sessao['id']}/adendos",
                          json={"texto": MARCADORES["adendo"]}, headers=token_de(c.ana))
    assert adendo.status_code == 201, adendo.text
    _confere_cifrado(linha(conexao, "sessao_adendo", adendo.json()["id"])["texto"],
                     MARCADORES["adendo"])

    encerrado = encerrar(cliente, c.ana, prontuario["id"], observacoes=MARCADORES["observacoes"])
    assert encerrado.status_code == 200, encerrado.text
    encerramento_id = encerrado.json()["encerramentos"][0]["id"]
    _confere_cifrado(linha(conexao, "prontuario_encerramento", encerramento_id)["observacoes"],
                     MARCADORES["observacoes"])
    return {"sessao": sessao, "prontuario": prontuario}


def test_as_seis_colunas_clinicas_ficam_cifradas_no_banco(cliente, conexao, c):
    """Para o artigo: no banco, nenhuma das seis colunas guarda o texto em claro, e
    só a chave do servidor devolve o original."""
    fluxo_com_marcadores(cliente, conexao, c)


def test_nada_clinico_vaza_para_auditoria_listagens_e_erros(cliente, conexao, c):
    ids = fluxo_com_marcadores(cliente, conexao, c)
    sessao_id = ids["sessao"]["id"]

    tentativas_com_marcador = [
        cliente.patch(f"/api/sessoes/{sessao_id}",
                      json={"registro_evolucao": MARCADORES["evolucao"],
                            "atualizado_em": ids["sessao"]["atualizado_em"]},
                      headers=token_de(c.ana)),
        cliente.patch(f"/api/prontuarios/{ids['prontuario']['id']}",
                      json={"demanda_inicial": MARCADORES["demanda"],
                            "atualizado_em": ids["prontuario"]["atualizado_em"].isoformat()},
                      headers=token_de(c.ana)),
        cliente.post(f"/api/sessoes/{sessao_id}/adendos", json={"texto": MARCADORES["adendo"]},
                     headers=token_de(c.secretaria)),
        cliente.post("/api/sessoes", json={"agendamento_id": ID_INEXISTENTE,
                                           "registro_evolucao": MARCADORES["evolucao"]},
                     headers=token_de(c.ana)),
    ]
    listagens = [
        cliente.get("/api/prontuarios", headers=token_de(c.ana)),
        cliente.get("/api/agendamentos", headers=token_de(c.secretaria)),
        cliente.get(f"/api/pacientes/{c.paciente['id']}", headers=token_de(c.secretaria)),
    ]
    log = conexao.execute("SELECT * FROM log_auditoria").fetchall()
    conexao.commit()

    assert [t.status_code for t in tentativas_com_marcador] == [409, 409, 403, 404]
    textos = [r.text for r in tentativas_com_marcador + listagens] + [str(log)]
    for texto in textos:
        for marcador in MARCADORES.values():
            assert marcador not in texto
    assert len(log) > 5


# --------------------------------------------------------------------------
# 2. Prontuário (D-E7-1)
# --------------------------------------------------------------------------


def test_primeira_sessao_cria_o_prontuario(cliente, conexao, c):
    agendamento = atendimento(conexao, c, horas=3)

    sessao = sessao_ok(cliente, c.ana, agendamento)

    prontuario = prontuario_de(conexao, c.paciente)
    assert str(prontuario["psicologo_responsavel_id"]) == str(c.ana["id"])
    assert prontuario["data_abertura"] == data_local(agendamento["inicio"])
    assert prontuario["situacao"] == "em_acompanhamento"
    assert prontuario["demanda_inicial"] is None and prontuario["objetivos_trabalho"] is None
    assert sessao["situacao_registro"] == "rascunho"
    assert auditoria(conexao)[-2:] == [
        auditoria_de(conexao, "criar", "prontuario", prontuario["id"], c.ana),
        auditoria_de(conexao, "criar", "sessao", sessao["id"], c.ana),
    ]


def test_segunda_sessao_reaproveita_o_prontuario(cliente, conexao, c):
    sessao_ok(cliente, c.ana, atendimento(conexao, c, horas=2))
    primeiro = prontuario_de(conexao, c.paciente)

    segunda = sessao_ok(cliente, c.ana, atendimento(conexao, c, horas=5))

    assert prontuario_de(conexao, c.paciente)["id"] == primeiro["id"]
    assert contar(conexao, "SELECT count(*) AS total FROM prontuario") == 1
    assert ultima_auditoria(conexao) == auditoria_de(conexao, "criar", "sessao", segunda["id"], c.ana)


def test_altera_demanda_e_objetivos(cliente, conexao, c):
    sessao_ok(cliente, c.ana, atendimento(conexao, c))
    prontuario = prontuario_de(conexao, c.paciente)

    resposta = cliente.patch(
        f"/api/prontuarios/{prontuario['id']}",
        json={"demanda_inicial": "Ansiedade.", "atualizado_em": prontuario["atualizado_em"].isoformat()},
        headers=token_de(c.ana),
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["demanda_inicial"] == "Ansiedade."
    assert resposta.json()["objetivos_trabalho"] is None
    assert ultima_auditoria(conexao) == auditoria_de(conexao, "editar", "prontuario",
                                                     prontuario["id"], c.ana)


def test_alterar_prontuario_desatualizado_ou_encerrado_da_409(cliente, conexao, c):
    sessao_finalizada(cliente, c, conexao)
    prontuario = prontuario_de(conexao, c.paciente)
    velho = prontuario["atualizado_em"].isoformat()
    cliente.patch(f"/api/prontuarios/{prontuario['id']}",
                  json={"demanda_inicial": "A", "atualizado_em": velho}, headers=token_de(c.ana))

    desatualizado = cliente.patch(f"/api/prontuarios/{prontuario['id']}",
                                  json={"demanda_inicial": "B", "atualizado_em": velho},
                                  headers=token_de(c.ana))
    encerrar(cliente, c.ana, prontuario["id"])
    atual = prontuario_de(conexao, c.paciente)
    encerrado = cliente.patch(f"/api/prontuarios/{prontuario['id']}",
                              json={"demanda_inicial": "C",
                                    "atualizado_em": atual["atualizado_em"].isoformat()},
                              headers=token_de(c.ana))

    assert desatualizado.status_code == 409
    assert "alterado enquanto você editava" in desatualizado.json()["detalhe"]
    assert encerrado.status_code == 409
    assert "Reabra o prontuário" in encerrado.json()["detalhe"]


def test_ler_prontuario_traz_conteudo_e_sessoes_sem_conteudo(cliente, conexao, c):
    agendamento = atendimento(conexao, c)
    sessao = sessao_ok(cliente, c.ana, agendamento, registro_evolucao="Conteúdo da sessão.")
    prontuario = prontuario_de(conexao, c.paciente)

    resposta = cliente.get(f"/api/pacientes/{c.paciente['id']}/prontuario",
                           headers=token_de(c.ana))

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["situacao"] == "em_acompanhamento"
    assert corpo["encerramentos"] == []
    assert corpo["sessoes"] == [{
        "id": sessao["id"], "agendamento_id": agendamento["id"],
        "data_atendimento": corpo["sessoes"][0]["data_atendimento"],
        "situacao_registro": "rascunho", "finalizado_em": None,
    }]
    assert datetime.fromisoformat(corpo["sessoes"][0]["data_atendimento"]) == agendamento["inicio"]
    assert "Conteúdo da sessão." not in resposta.text
    assert ultima_auditoria(conexao) == auditoria_de(conexao, "visualizar", "prontuario",
                                                     prontuario["id"], c.ana)


def test_listar_prontuarios_sem_conteudo_e_sem_auditoria(cliente, conexao, c):
    bia = gravar_paciente(conexao, nome="Bia Lima", nome_social="Bia")
    sessao_ok(cliente, c.ana, atendimento(conexao, c, horas=2))
    sessao_ok(cliente, c.ana, atendimento(conexao, c, horas=5, paciente=bia))
    sessao_ok(cliente, c.bruno, atendimento(conexao, c, horas=2, psicologo=c.bruno,
                                            paciente=gravar_paciente(conexao, nome="Caio")))
    linhas_antes = len(auditoria(conexao))

    resposta = cliente.get("/api/prontuarios", headers=token_de(c.ana))

    assert resposta.status_code == 200
    assert [(p["paciente_nome"], p["paciente_nome_social"], p["situacao"])
            for p in resposta.json()] == [
        ("Ana Souza", None, "em_acompanhamento"), ("Bia Lima", "Bia", "em_acompanhamento"),
    ]
    assert set(resposta.json()[0]) == {"id", "paciente_id", "paciente_nome",
                                       "paciente_nome_social", "situacao", "data_abertura"}
    assert len(auditoria(conexao)) == linhas_antes


def test_prontuario_inexistente_da_404(cliente, conexao, c):
    sem_prontuario = cliente.get(f"/api/pacientes/{c.paciente['id']}/prontuario",
                                 headers=token_de(c.ana))
    sem_paciente = cliente.get(f"/api/pacientes/{ID_INEXISTENTE}/prontuario",
                               headers=token_de(c.ana))

    assert sem_prontuario.status_code == 404
    assert sem_prontuario.json()["detalhe"] == "Este paciente ainda não tem prontuário."
    assert sem_paciente.status_code == 404
    assert sem_paciente.json()["detalhe"] == "Paciente não encontrado."


# --------------------------------------------------------------------------
# 3. Sessão
# --------------------------------------------------------------------------


@pytest.mark.parametrize("status", ["agendado", "confirmado", "falta", "cancelado"])
def test_recusa_sessao_de_atendimento_nao_realizado(cliente, conexao, c, status):
    resposta = criar_sessao(cliente, c.ana, atendimento(conexao, c, status=status))

    assert resposta.status_code == 422
    assert "atendimento marcado como realizado" in resposta.json()["detalhe"]
    assert prontuario_de(conexao, c.paciente) is None


def test_recusa_segunda_sessao_no_mesmo_agendamento(cliente, conexao, c):
    agendamento = atendimento(conexao, c)
    sessao_ok(cliente, c.ana, agendamento)

    resposta = criar_sessao(cliente, c.ana, agendamento)

    assert resposta.status_code == 409
    assert resposta.json()["detalhe"] == "Este atendimento já tem sessão registrada."


def test_altera_o_rascunho(cliente, conexao, c):
    sessao = sessao_ok(cliente, c.ana, atendimento(conexao, c), anotacoes_topicos="Tópicos.")

    resposta = cliente.patch(f"/api/sessoes/{sessao['id']}",
                             json={"registro_evolucao": "Evolução.",
                                   "atualizado_em": sessao["atualizado_em"]},
                             headers=token_de(c.ana))
    desatualizada = cliente.patch(f"/api/sessoes/{sessao['id']}",
                                  json={"registro_evolucao": "Outra.",
                                        "atualizado_em": sessao["atualizado_em"]},
                                  headers=token_de(c.ana))

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["anotacoes_topicos"] == "Tópicos."
    assert resposta.json()["registro_evolucao"] == "Evolução."
    assert desatualizada.status_code == 409
    assert ultima_auditoria(conexao) == auditoria_de(conexao, "editar", "sessao", sessao["id"], c.ana)


def test_texto_vazio_vira_nulo(cliente, conexao, c):
    sessao = sessao_ok(cliente, c.ana, atendimento(conexao, c),
                       anotacoes_topicos="   ", registro_evolucao="")

    assert sessao["anotacoes_topicos"] is None and sessao["registro_evolucao"] is None
    gravada = linha(conexao, "sessao", sessao["id"])
    assert gravada["anotacoes_topicos"] is None and gravada["registro_evolucao"] is None


def test_finaliza_apagando_as_anotacoes(cliente, conexao, c):
    sessao = sessao_ok(cliente, c.ana, atendimento(conexao, c),
                       anotacoes_topicos="Tópicos.", registro_evolucao="Evolução.")

    resposta = finalizar(cliente, c.ana, sessao)

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["situacao_registro"] == "finalizado"
    assert corpo["anotacoes_topicos"] is None
    assert corpo["registro_evolucao"] == "Evolução."
    assert corpo["finalizado_por"] == str(c.ana["id"])
    assert corpo["finalizado_em"] is not None
    assert linha(conexao, "sessao", sessao["id"])["anotacoes_topicos"] is None
    assert ultima_auditoria(conexao) == auditoria_de(conexao, "editar", "sessao", sessao["id"], c.ana)


def test_finalizar_sem_registro_de_evolucao_da_422(cliente, conexao, c):
    sessao = sessao_ok(cliente, c.ana, atendimento(conexao, c), anotacoes_topicos="Tópicos.")

    resposta = finalizar(cliente, c.ana, sessao)

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "Preencha o registro de evolução antes de finalizar a sessão."


def test_sessao_finalizada_nao_e_alterada_finalizada_nem_excluida(cliente, conexao, c):
    sessao = sessao_finalizada(cliente, c, conexao)

    tentativas = [
        cliente.patch(f"/api/sessoes/{sessao['id']}",
                      json={"registro_evolucao": "Mudou.", "atualizado_em": sessao["atualizado_em"]},
                      headers=token_de(c.ana)),
        finalizar(cliente, c.ana, sessao),
        cliente.delete(f"/api/sessoes/{sessao['id']}", headers=token_de(c.ana)),
    ]

    assert [t.status_code for t in tentativas] == [409, 409, 409]
    assert "Registre a correção como adendo" in tentativas[0].json()["detalhe"]


def test_exclui_o_rascunho_e_o_prontuario_continua(cliente, conexao, c):
    sessao = sessao_ok(cliente, c.ana, atendimento(conexao, c))

    resposta = cliente.delete(f"/api/sessoes/{sessao['id']}", headers=token_de(c.ana))

    assert resposta.status_code == 204
    assert contar(conexao, "SELECT count(*) AS total FROM sessao") == 0
    assert prontuario_de(conexao, c.paciente) is not None
    assert ultima_auditoria(conexao) == auditoria_de(conexao, "excluir", "sessao", sessao["id"], c.ana)


def test_recusa_sessao_com_prontuario_encerrado(cliente, conexao, c):
    sessao_finalizada(cliente, c, conexao, horas=2)
    encerrar(cliente, c.ana, prontuario_de(conexao, c.paciente)["id"])

    resposta = criar_sessao(cliente, c.ana, atendimento(conexao, c, horas=5))

    assert resposta.status_code == 422
    assert "Reabra o prontuário para registrar" in resposta.json()["detalhe"]


def test_aceita_paciente_inativo(cliente, conexao, c):
    agendamento = atendimento(conexao, c)
    assert cliente.post(f"/api/pacientes/{c.paciente['id']}/desativar",
                        headers=token_de(c.secretaria)).status_code == 200

    resposta = criar_sessao(cliente, c.ana, agendamento)

    assert resposta.status_code == 201, resposta.text


def test_ler_sessao_traz_conteudo_e_adendos_em_ordem(cliente, conexao, c):
    sessao = sessao_finalizada(cliente, c, conexao, registro_evolucao="Evolução.")
    for texto in ("Primeiro adendo.", "Segundo adendo."):
        assert cliente.post(f"/api/sessoes/{sessao['id']}/adendos", json={"texto": texto},
                            headers=token_de(c.ana)).status_code == 201

    resposta = cliente.get(f"/api/sessoes/{sessao['id']}", headers=token_de(c.ana))

    assert resposta.status_code == 200
    assert resposta.json()["registro_evolucao"] == "Evolução."
    assert [a["texto"] for a in resposta.json()["adendos"]] == [
        "Primeiro adendo.", "Segundo adendo.",
    ]
    assert ultima_auditoria(conexao) == auditoria_de(conexao, "visualizar", "sessao",
                                                     sessao["id"], c.ana)


# --------------------------------------------------------------------------
# 4. Adendo (D-E7-4)
# --------------------------------------------------------------------------


def test_adendo_em_sessao_finalizada(cliente, conexao, c):
    sessao = sessao_finalizada(cliente, c, conexao)

    resposta = cliente.post(f"/api/sessoes/{sessao['id']}/adendos",
                            json={"texto": "Correção."}, headers=token_de(c.ana))

    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["texto"] == "Correção."
    assert resposta.json()["autor_id"] == str(c.ana["id"])
    assert ultima_auditoria(conexao) == auditoria_de(conexao, "criar", "sessao_adendo",
                                                     resposta.json()["id"], c.ana)


def test_adendo_recusado_em_rascunho(cliente, conexao, c):
    sessao = sessao_ok(cliente, c.ana, atendimento(conexao, c))

    resposta = cliente.post(f"/api/sessoes/{sessao['id']}/adendos",
                            json={"texto": "Correção."}, headers=token_de(c.ana))

    assert resposta.status_code == 409


def test_adendo_aceito_com_prontuario_encerrado(cliente, conexao, c):
    sessao = sessao_finalizada(cliente, c, conexao)
    encerrar(cliente, c.ana, prontuario_de(conexao, c.paciente)["id"])

    resposta = cliente.post(f"/api/sessoes/{sessao['id']}/adendos",
                            json={"texto": "Correção tardia."}, headers=token_de(c.ana))

    assert resposta.status_code == 201, resposta.text


def test_adendo_sem_texto_e_recusado(cliente, conexao, c):
    sessao = sessao_finalizada(cliente, c, conexao)

    resposta = cliente.post(f"/api/sessoes/{sessao['id']}/adendos",
                            json={"texto": "   "}, headers=token_de(c.ana))

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "Escreva o texto do adendo."


# --------------------------------------------------------------------------
# 5. Encerramento e reabertura (V5 e D-E7-4)
# --------------------------------------------------------------------------


def test_encerra_gravando_o_historico_e_a_situacao(cliente, conexao, c):
    sessao_finalizada(cliente, c, conexao)
    prontuario = prontuario_de(conexao, c.paciente)

    resposta = encerrar(cliente, c.ana, prontuario["id"], motivo="encaminhamento")

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["situacao"] == "encerrado"
    assert [(e["motivo"], e["data_encerramento"], e["registrado_por"], e["observacoes"])
            for e in corpo["encerramentos"]] == [
        ("encaminhamento", hoje().isoformat(), str(c.ana["id"]), None),
    ]
    assert prontuario_de(conexao, c.paciente)["situacao"] == "encerrado"
    assert auditoria(conexao)[-2:] == [
        auditoria_de(conexao, "criar", "prontuario_encerramento",
                     corpo["encerramentos"][0]["id"], c.ana),
        auditoria_de(conexao, "editar", "prontuario", prontuario["id"], c.ana),
    ]


def test_nao_encerra_com_sessao_em_rascunho(cliente, conexao, c):
    sessao_ok(cliente, c.ana, atendimento(conexao, c, horas=2))
    sessao_ok(cliente, c.ana, atendimento(conexao, c, horas=5))

    resposta = encerrar(cliente, c.ana, prontuario_de(conexao, c.paciente)["id"])

    assert resposta.status_code == 409
    assert "2 sessões em rascunho" in resposta.json()["detalhe"]
    assert prontuario_de(conexao, c.paciente)["situacao"] == "em_acompanhamento"


def test_data_de_encerramento_invalida_da_422(cliente, conexao, c):
    sessao_finalizada(cliente, c, conexao)
    prontuario = prontuario_de(conexao, c.paciente)

    futura = encerrar(cliente, c.ana, prontuario["id"],
                      data_encerramento=(hoje() + timedelta(days=1)).isoformat())
    antes_da_abertura = encerrar(
        cliente, c.ana, prontuario["id"],
        data_encerramento=(prontuario["data_abertura"] - timedelta(days=1)).isoformat(),
    )

    assert futura.status_code == 422
    assert futura.json()["detalhe"] == "A data de encerramento não pode estar no futuro."
    assert antes_da_abertura.status_code == 422
    assert "anterior à abertura" in antes_da_abertura.json()["detalhe"]


def test_reabre_mantem_o_historico_e_encerra_de_novo(cliente, conexao, c):
    sessao_finalizada(cliente, c, conexao)
    prontuario_id = prontuario_de(conexao, c.paciente)["id"]
    encerrar(cliente, c.ana, prontuario_id, motivo="alta")

    de_novo = encerrar(cliente, c.ana, prontuario_id)
    reaberto = reabrir(cliente, c.ana, prontuario_id)
    reabrir_de_novo = reabrir(cliente, c.ana, prontuario_id)
    segundo = encerrar(cliente, c.ana, prontuario_id, motivo="desistencia")

    assert de_novo.status_code == 409
    assert de_novo.json()["detalhe"] == "Este prontuário já está encerrado."
    assert reaberto.status_code == 200
    assert reaberto.json()["situacao"] == "em_acompanhamento"
    assert len(reaberto.json()["encerramentos"]) == 1
    assert reabrir_de_novo.status_code == 409
    assert reabrir_de_novo.json()["detalhe"] == "Este prontuário não está encerrado."
    assert segundo.status_code == 200
    assert [e["motivo"] for e in segundo.json()["encerramentos"]] == ["alta", "desistencia"]


# --------------------------------------------------------------------------
# 6. Acesso (D-E7-2)
# --------------------------------------------------------------------------


def test_acesso_administrativo_nao_da_acesso_ao_prontuario_de_outro(cliente, conexao, c):
    """D-E7-2 depois da F6: todo psicólogo tem acesso administrativo (migração 003),
    e isso não abre o prontuário de que ele não é o responsável."""
    assert c.bruno["acesso_administrativo"] is True
    finalizada = sessao_finalizada(cliente, c, conexao, horas=2)
    cabecalho = token_de(c.bruno)

    prontuario = cliente.get(f"/api/pacientes/{c.paciente['id']}/prontuario", headers=cabecalho)
    sessao = cliente.get(f"/api/sessoes/{finalizada['id']}", headers=cabecalho)
    listagem = cliente.get("/api/prontuarios", headers=cabecalho)
    da_responsavel = cliente.get(
        f"/api/pacientes/{c.paciente['id']}/prontuario", headers=token_de(c.ana)
    )

    assert prontuario.status_code == 403
    assert sessao.status_code == 403
    assert listagem.status_code == 200
    assert listagem.json() == []
    assert da_responsavel.status_code == 200  # a responsável continua lendo
    # As recusas não gravaram leitura (visualizar) em nome do Bruno.
    assert contar(
        conexao,
        "SELECT count(*) AS total FROM log_auditoria WHERE usuario_id = %s AND acao = 'visualizar'",
        (c.bruno["id"],),
    ) == 0


@pytest.mark.parametrize("quem", ["secretaria", "admin", "carla", "bruno"])
def test_quem_nao_e_o_responsavel_recebe_403_em_todas_as_rotas(cliente, conexao, c, quem):
    """Carla é psicóloga com acesso administrativo: isso não dá acesso clínico."""
    finalizada = sessao_finalizada(cliente, c, conexao, horas=2)
    rascunho = sessao_ok(cliente, c.ana, atendimento(conexao, c, horas=5))
    prontuario = prontuario_de(conexao, c.paciente)
    pid, cabecalho = prontuario["id"], token_de(getattr(c, quem))
    novo_atendimento = atendimento(conexao, c, horas=8)

    respostas = {
        "ler prontuário": cliente.get(f"/api/pacientes/{c.paciente['id']}/prontuario",
                                      headers=cabecalho),
        "alterar prontuário": cliente.patch(
            f"/api/prontuarios/{pid}", headers=cabecalho,
            json={"demanda_inicial": "X", "atualizado_em": prontuario["atualizado_em"].isoformat()}),
        "encerrar": cliente.post(f"/api/prontuarios/{pid}/encerrar", json={"motivo": "alta"},
                                 headers=cabecalho),
        "reabrir": cliente.post(f"/api/prontuarios/{pid}/reabrir", headers=cabecalho),
        "criar sessão": cliente.post("/api/sessoes", json={"agendamento_id": novo_atendimento["id"]},
                                     headers=cabecalho),
        "ler sessão": cliente.get(f"/api/sessoes/{finalizada['id']}", headers=cabecalho),
        "alterar sessão": cliente.patch(
            f"/api/sessoes/{rascunho['id']}", headers=cabecalho,
            json={"registro_evolucao": "X", "atualizado_em": rascunho["atualizado_em"]}),
        "finalizar": cliente.post(f"/api/sessoes/{rascunho['id']}/finalizar", headers=cabecalho,
                                  json={"atualizado_em": rascunho["atualizado_em"]}),
        "excluir": cliente.delete(f"/api/sessoes/{rascunho['id']}", headers=cabecalho),
        "adendo": cliente.post(f"/api/sessoes/{finalizada['id']}/adendos",
                               json={"texto": "X"}, headers=cabecalho),
    }
    listagem = cliente.get("/api/prontuarios", headers=cabecalho)

    assert {nome: r.status_code for nome, r in respostas.items()} == {
        nome: 403 for nome in respostas
    }
    if quem in ("secretaria", "admin"):
        assert listagem.status_code == 403
    else:
        assert listagem.json() == []  # o psicólogo só vê os próprios prontuários
    assert prontuario_de(conexao, c.paciente)["situacao"] == "em_acompanhamento"
    assert linha(conexao, "sessao", rascunho["id"]) is not None


def test_outro_psicologo_nao_registra_sessao_de_paciente_com_prontuario_alheio(
    cliente, conexao, c
):
    sessao_ok(cliente, c.ana, atendimento(conexao, c, horas=2))

    resposta = criar_sessao(cliente, c.bruno, atendimento(conexao, c, horas=5, psicologo=c.bruno))

    assert resposta.status_code == 422
    assert "sob a responsabilidade de outro profissional" in resposta.json()["detalhe"]


def test_psicologo_nao_registra_sessao_de_agendamento_de_outro(cliente, conexao, c):
    resposta = criar_sessao(cliente, c.bruno, atendimento(conexao, c))

    assert resposta.status_code == 403
    assert prontuario_de(conexao, c.paciente) is None


# --------------------------------------------------------------------------
# 7. V4 com o novo repositório
# --------------------------------------------------------------------------


def test_realizado_com_prontuario_encerrado_e_depois_reaberto(cliente, conexao, c):
    sessao_finalizada(cliente, c, conexao, horas=2)
    prontuario_id = prontuario_de(conexao, c.paciente)["id"]
    encerrar(cliente, c.ana, prontuario_id)
    pendente = atendimento(conexao, c, horas=5, status="agendado")

    recusado = cliente.post(f"/api/agendamentos/{pendente['id']}/realizado", headers=token_de(c.ana))
    reabrir(cliente, c.ana, prontuario_id)
    aceito = cliente.post(f"/api/agendamentos/{pendente['id']}/realizado", headers=token_de(c.ana))

    assert recusado.status_code == 422
    assert "prontuário deste paciente está encerrado" in recusado.json()["detalhe"]
    assert aceito.status_code == 200, aceito.text


# --------------------------------------------------------------------------
# 8. Sem chave e chave errada
# --------------------------------------------------------------------------


def test_sem_chave_as_rotas_respondem_503_e_o_resto_funciona(cliente, conexao, c, monkeypatch):
    sem_chave = dataclasses.replace(modulo_config.config, chaves_criptografia=())
    monkeypatch.setattr(modulo_config, "config", sem_chave)
    cabecalho = token_de(c.ana)

    respostas = [
        cliente.get("/api/prontuarios", headers=cabecalho),
        cliente.get(f"/api/pacientes/{c.paciente['id']}/prontuario", headers=cabecalho),
        cliente.post("/api/sessoes", json={"agendamento_id": atendimento(conexao, c)["id"]},
                     headers=cabecalho),
        cliente.get(f"/api/sessoes/{ID_INEXISTENTE}", headers=cabecalho),
    ]
    agenda = agendar(cliente, c, local(SEGUNDA, "09:00"))

    assert [r.status_code for r in respostas] == [503] * 4
    assert "chave de criptografia" in respostas[0].json()["detalhe"]
    assert agenda.status_code == 201


def test_chave_errada_da_500_generico_e_o_log_so_tem_o_tipo(
    cliente, conexao, c, monkeypatch, caplog
):
    sessao = sessao_ok(cliente, c.ana, atendimento(conexao, c),
                       registro_evolucao=MARCADORES["evolucao"])
    outra = dataclasses.replace(modulo_config.config,
                                chaves_criptografia=(Fernet.generate_key().decode(),))
    monkeypatch.setattr(modulo_config, "config", outra)
    linhas_antes = len(auditoria(conexao))

    with caplog.at_level(logging.ERROR):
        resposta = cliente.get(f"/api/sessoes/{sessao['id']}", headers=token_de(c.ana))

    assert resposta.status_code == 500
    assert resposta.json() == {
        "detalhe": "Não foi possível ler os dados protegidos. Avise o suporte do sistema."
    }
    assert "Falha de criptografia: ErroCriptografia" in caplog.text
    assert MARCADORES["evolucao"] not in caplog.text
    for chave_usada in outra.chaves_criptografia:
        assert chave_usada not in caplog.text
    # A leitura falhou, então o visualizar foi desfeito com ela
    assert len(auditoria(conexao)) == linhas_antes


# --------------------------------------------------------------------------
# 9. Concorrência, com controle negativo
# --------------------------------------------------------------------------


def _esperar_bloqueio_ou_fim(url_banco: str, pid: int, thread: threading.Thread) -> None:
    """Espera a segunda transação parar num bloqueio, ou terminar sozinha.

    Sem o bloqueio que o teste protege, ela às vezes não espera nada: termina
    sozinha, e o teste julga pelo resultado, não pelo tempo.
    """
    with psycopg.connect(url_banco, autocommit=True) as observador:
        limite = relogio.monotonic() + 10
        while thread.is_alive() and relogio.monotonic() < limite:
            linha_estado = observador.execute(
                "SELECT wait_event_type FROM pg_stat_activity WHERE pid = %s", (pid,)
            ).fetchone()
            if linha_estado and linha_estado[0] == "Lock":
                return
            relogio.sleep(0.02)


def em_paralelo(url_banco, schema_de_teste, primeira, segunda_operacao):
    """A primeira transação já fez a sua parte e segura os bloqueios, sem commit.

    A segunda roda numa thread. Quando ela para num bloqueio, ou termina, a
    primeira faz commit. Devolve o erro da segunda, ou None.
    """
    segunda = criar_conexao(url_banco, schema_de_teste)
    resultado = {}

    def rodar():
        try:
            segunda_operacao(segunda)
            segunda.commit()
            resultado["erro"] = None
        except Exception as erro:  # noqa: BLE001  (o teste confere qual foi)
            segunda.rollback()
            resultado["erro"] = erro

    try:
        thread = threading.Thread(target=rodar)
        thread.start()
        _esperar_bloqueio_ou_fim(url_banco, segunda.info.backend_pid, thread)
        primeira.commit()
        thread.join(timeout=10)
        return resultado["erro"]
    finally:
        segunda.close()


def _prontuario_pronto_para_encerrar(cliente, conexao, c) -> str:
    sessao_finalizada(cliente, c, conexao, horas=2)
    return str(prontuario_de(conexao, c.paciente)["id"])


def _rascunhos(conexao) -> int:
    return contar(conexao, "SELECT count(*) AS total FROM sessao "
                           "WHERE situacao_registro = 'rascunho'")


def test_encerrar_antes_de_criar_sessao(cliente, conexao, c, url_banco, schema_de_teste):
    """O encerramento chega antes e bloqueia o prontuário com FOR UPDATE.

    A janela perigosa é entre esse bloqueio e o UPDATE da situação: ali, um
    bloqueio só de leitura não faz o INSERT ... ON CONFLICT da criação esperar.
    O teste para exatamente nela: o encerramento só bloqueou; a criação da
    sessão roda até o fim, sem commit; o encerramento termina e faz commit; e
    só então a criação faz o seu.

    Com o FOR SHARE, a criação espera o encerramento e depois vê o prontuário
    encerrado. Sem ele, ela grava o rascunho sem esperar, o encerramento conta
    zero rascunhos, porque o dela ainda não foi efetivado, e o resultado é um
    prontuário encerrado com sessão em rascunho.
    """
    prontuario_id = _prontuario_pronto_para_encerrar(cliente, conexao, c)
    novo = atendimento(conexao, c, horas=5)
    ana = logado(c.ana)
    # O primeiro passo do encerramento: o bloqueio, e nada mais
    ServicoClinico(conexao, ana).prontuarios.buscar_por_id_para_atualizar(prontuario_id)

    segunda = criar_conexao(url_banco, schema_de_teste)
    resultado, chegou, pode_efetivar = {}, threading.Event(), threading.Event()

    def criar_sem_efetivar():
        try:
            ServicoClinico(segunda, ana).criar_sessao(SessaoCriar(agendamento_id=novo["id"]))
            resultado["erro"] = None
        except Exception as erro:  # noqa: BLE001  (o teste confere qual foi)
            resultado["erro"] = erro
        chegou.set()
        pode_efetivar.wait(timeout=10)
        if resultado["erro"] is None:
            segunda.commit()
        else:
            segunda.rollback()

    try:
        thread = threading.Thread(target=criar_sem_efetivar)
        thread.start()
        # Espera a criação parar no bloqueio, ou chegar ao fim sem commit
        limite = relogio.monotonic() + 10
        with psycopg.connect(url_banco, autocommit=True) as observador:
            while not chegou.is_set() and relogio.monotonic() < limite:
                estado = observador.execute(
                    "SELECT wait_event_type FROM pg_stat_activity WHERE pid = %s",
                    (segunda.info.backend_pid,),
                ).fetchone()
                if estado and estado[0] == "Lock":
                    break
                relogio.sleep(0.02)

        # O resto do encerramento, na mesma transação que já tem o bloqueio
        ServicoClinico(conexao, ana).encerrar(prontuario_id, EncerramentoCriar(motivo="alta"))
        conexao.commit()
        pode_efetivar.set()
        thread.join(timeout=10)
    finally:
        pode_efetivar.set()
        segunda.close()

    assert isinstance(resultado["erro"], RegraViolada), resultado["erro"]
    assert "está encerrado" in resultado["erro"].mensagem
    assert prontuario_de(conexao, c.paciente)["situacao"] == "encerrado"
    assert _rascunhos(conexao) == 0


def test_criar_sessao_antes_de_encerrar(cliente, conexao, c, url_banco, schema_de_teste):
    """A criação da sessão segura o prontuário em FOR SHARE. O encerramento espera no
    FOR UPDATE e então conta o rascunho (V5). Sem o FOR UPDATE, ele contaria zero,
    porque o rascunho ainda não foi efetivado, e encerraria assim mesmo."""
    prontuario_id = _prontuario_pronto_para_encerrar(cliente, conexao, c)
    novo = atendimento(conexao, c, horas=5)
    ana = logado(c.ana)
    ServicoClinico(conexao, ana).criar_sessao(SessaoCriar(agendamento_id=novo["id"]))

    erro = em_paralelo(url_banco, schema_de_teste, conexao,
                       lambda outra: ServicoClinico(outra, ana).encerrar(
                           prontuario_id, EncerramentoCriar(motivo="alta")))

    assert isinstance(erro, Conflito), erro
    assert "1 sessão em rascunho" in erro.mensagem
    assert prontuario_de(conexao, c.paciente)["situacao"] == "em_acompanhamento"
    assert _rascunhos(conexao) == 1


def test_encerrar_antes_de_marcar_realizado(cliente, conexao, c, url_banco, schema_de_teste):
    """V4. O encerramento segura o prontuário. O realizado espera no FOR SHARE e vê o
    prontuário encerrado. O estado final de um realizado anterior ao encerramento
    seria o mesmo; por isso o teste confere que a segunda transação, que começou
    depois do encerramento, foi recusada."""
    prontuario_id = _prontuario_pronto_para_encerrar(cliente, conexao, c)
    pendente = atendimento(conexao, c, horas=5, status="agendado")
    ana = logado(c.ana)
    ServicoClinico(conexao, ana).encerrar(prontuario_id, EncerramentoCriar(motivo="alta"))

    erro = em_paralelo(url_banco, schema_de_teste, conexao,
                       lambda outra: ServicoAgenda(outra, ana).marcar_realizado(pendente["id"]))

    assert isinstance(erro, RegraViolada), erro
    assert "prontuário deste paciente está encerrado" in erro.mensagem
    assert linha(conexao, "agendamento", pendente["id"])["status"] == "agendado"


def test_duas_primeiras_sessoes_simultaneas_dividem_o_prontuario(
    cliente, conexao, c, url_banco, schema_de_teste
):
    """D-E7-1. A segunda espera o INSERT da primeira e, com o ON CONFLICT DO NOTHING,
    reaproveita o prontuário em vez de receber erro de unicidade."""
    primeiro = atendimento(conexao, c, horas=2)
    segundo = atendimento(conexao, c, horas=5)
    ana = logado(c.ana)
    ServicoClinico(conexao, ana).criar_sessao(SessaoCriar(agendamento_id=primeiro["id"]))

    erro = em_paralelo(url_banco, schema_de_teste, conexao,
                       lambda outra: ServicoClinico(outra, ana).criar_sessao(
                           SessaoCriar(agendamento_id=segundo["id"])))

    assert erro is None, erro
    assert contar(conexao, "SELECT count(*) AS total FROM prontuario") == 1
    assert contar(conexao, "SELECT count(*) AS total FROM sessao") == 2
    assert [l["entidade"] for l in auditoria(conexao) if l["acao"] == "criar"].count(
        "prontuario"
    ) == 1
