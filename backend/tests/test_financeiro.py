"""Testes da Etapa 8: cobranças, pagamentos e a decisão de cobrança nas transições."""

from __future__ import annotations

import itertools
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest

from app import config as modulo_config
from app.erros import Conflito, RegraViolada
from app.modulos.financeiro.regras import (
    MENSAGEM_SEM_VALOR,
    cancelamento_tardio,
    em_reais,
    sugerir_cobranca,
    valor_da_cobranca,
)
from app.modulos.financeiro.repositorio import RepositorioCobranca
from app.modulos.financeiro.schemas import CobrancaAlterar, PagamentoCriar
from app.modulos.financeiro.servico import ServicoFinanceiro
from app.tempo import hoje
from tests.test_agenda import (  # noqa: F401  (c é fixture)
    SEGUNDA,
    acao,
    agendar_ok,
    c,
    gravar,
    local,
    logado,
)
from tests.test_clinico import em_paralelo
from tests.test_pacientes import gravar_paciente
from tests.test_usuarios import (  # noqa: F401  (cliente é fixture)
    auditoria,
    cliente,
    token_de,
)

ID_INEXISTENTE = "00000000-0000-0000-0000-000000000000"

# Cada atendimento no passado ganha um horário próprio, para não esbarrar no
# EXCLUDE da agenda quando o mesmo psicólogo tem vários no mesmo teste.
_horas_atras = itertools.count(2, 2)


# --------------------------------------------------------------------------
# Apoio
# --------------------------------------------------------------------------


def passado(conexao, c, *, psicologo=None, paciente=None, status="agendado", inicio=None):
    """Atendimento já começado, gravado direto por SQL."""
    inicio = inicio or datetime.now(timezone.utc) - timedelta(hours=next(_horas_atras))
    return gravar(conexao, paciente or c.paciente, psicologo or c.ana, inicio, status=status)


def realizar(cliente, conexao, c, *, psicologo=None, paciente=None, **corpo):
    agendamento = passado(conexao, c, psicologo=psicologo, paciente=paciente)
    resposta = acao(cliente, agendamento["id"], "realizado", psicologo or c.ana, **corpo)
    return agendamento, resposta


def cobranca_de(cliente, conexao, c, valor="100.00", *, psicologo=None, paciente=None, **corpo):
    """Cobrança criada pelo caminho de verdade: o realizado. Devolve o detalhe."""
    _, resposta = realizar(
        cliente, conexao, c, psicologo=psicologo, paciente=paciente, valor=valor, **corpo
    )
    assert resposta.status_code == 200, resposta.text
    return detalhe(cliente, psicologo or c.ana, resposta.json()["cobranca_id"])


def detalhe(cliente, quem, cobranca_id) -> dict:
    resposta = cliente.get(f"/api/cobrancas/{cobranca_id}", headers=token_de(quem))
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def pagar(cliente, quem, cobranca_id, valor, *, data=None, forma="pix"):
    return cliente.post(
        f"/api/cobrancas/{cobranca_id}/pagamentos",
        json={"valor": valor, "data_pagamento": (data or hoje()).isoformat(),
              "forma_pagamento": forma},
        headers=token_de(quem),
    )


def pagar_ok(cliente, quem, cobranca_id, valor, **extra) -> dict:
    resposta = pagar(cliente, quem, cobranca_id, valor, **extra)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def alterar(cliente, quem, cobranca, **campos):
    return cliente.patch(
        f"/api/cobrancas/{cobranca['id']}",
        json={"atualizado_em": cobranca["atualizado_em"], **campos}, headers=token_de(quem),
    )


def cancelar(cliente, quem, cobranca_id, motivo="isencao"):
    return cliente.post(
        f"/api/cobrancas/{cobranca_id}/cancelar", json={"motivo": motivo}, headers=token_de(quem)
    )


def listar(cliente, quem, **filtros) -> list[dict]:
    resposta = cliente.get("/api/cobrancas", params=filtros, headers=token_de(quem))
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def sugestao(cliente, quem, agendamento_id):
    return cliente.get(
        f"/api/agendamentos/{agendamento_id}/sugestao-cobranca", headers=token_de(quem)
    )


def status_de(conexao, agendamento_id) -> str:
    linha = conexao.execute(
        "SELECT status FROM agendamento WHERE id = %s", (agendamento_id,)
    ).fetchone()
    conexao.commit()
    return linha["status"]


def cobrancas_no_banco(conexao) -> int:
    total = conexao.execute("SELECT count(*) AS total FROM cobranca").fetchone()["total"]
    conexao.commit()
    return total


def configurar(conexao, psicologo, **campos) -> None:
    for campo, valor in campos.items():
        conexao.execute(
            f"UPDATE configuracao_atendimento SET {campo} = %s WHERE psicologo_id = %s",
            (valor, psicologo["id"]),
        )
    conexao.commit()


def gravar_cobranca(conexao, agendamento, valor, *, vencimento=None) -> dict:
    """Cobrança gravada direto pelo repositório, para os testes de listagem."""
    cobranca = RepositorioCobranca(conexao).inserir(
        agendamento_id=agendamento["id"], valor=Decimal(valor), data_vencimento=vencimento
    )
    conexao.commit()
    return cobranca


def ultimas_auditorias(conexao, quantidade) -> list[tuple]:
    return [(linha["acao"], linha["entidade"]) for linha in auditoria(conexao)[-quantidade:]]


# --------------------------------------------------------------------------
# 1. Regras puras, sem banco
# --------------------------------------------------------------------------


def test_valor_da_cobranca_prefere_o_informado_e_depois_o_acordado():
    assert valor_da_cobranca(Decimal("80"), Decimal("150")) == Decimal("80")
    assert valor_da_cobranca(None, Decimal("150")) == Decimal("150")
    assert valor_da_cobranca(Decimal("0"), Decimal("150")) == Decimal("0")
    with pytest.raises(RegraViolada) as erro:
        valor_da_cobranca(None, None)
    assert erro.value.mensagem == MENSAGEM_SEM_VALOR


def test_cancelamento_e_tardio_so_com_menos_que_a_antecedencia():
    agora = datetime(2026, 3, 10, 12, 0, tzinfo=timezone.utc)
    assert cancelamento_tardio(agora + timedelta(hours=2, minutes=59), agora, 3) is True
    assert cancelamento_tardio(agora + timedelta(hours=3), agora, 3) is False
    assert cancelamento_tardio(agora - timedelta(hours=1), agora, 3) is True


def test_sugestao_sem_configuracao_nao_cobra():
    agora = datetime(2026, 3, 10, 12, 0, tzinfo=timezone.utc)
    assert sugerir_cobranca(None, agora, agora, Decimal("150")) == {
        "valor_sugerido": Decimal("150"),
        "cobra_falta": None,
        "cobra_cancelamento_tardio": None,
        "antecedencia_cancelamento_horas": None,
        "falta": {"cobrar": False},
        "cancelamento_pelo_paciente": {"tardio": None, "cobrar": False},
    }


def test_valor_em_reais_para_as_mensagens():
    assert em_reais(Decimal("1234.5")) == "R$ 1.234,50"
    assert em_reais(Decimal("40")) == "R$ 40,00"


# --------------------------------------------------------------------------
# 2. Transições da agenda
# --------------------------------------------------------------------------


def test_realizado_cria_cobranca_com_o_valor_acordado(cliente, conexao, c):
    agendamento, resposta = realizar(cliente, conexao, c)

    assert resposta.status_code == 200, resposta.text
    cobranca_id = resposta.json()["cobranca_id"]
    assert cobranca_id is not None
    cobranca = detalhe(cliente, c.ana, cobranca_id)
    assert Decimal(cobranca["valor"]) == Decimal("150.00")
    assert cobranca["agendamento_id"] == agendamento["id"]
    assert cobranca["situacao"] == "pendente"
    assert cobranca["data_vencimento"] is None


def test_get_do_agendamento_traz_o_mesmo_cobranca_id(cliente, conexao, c):
    agendamento, resposta = realizar(cliente, conexao, c)
    cobranca_id = resposta.json()["cobranca_id"]

    lido = cliente.get(f"/api/agendamentos/{agendamento['id']}", headers=token_de(c.secretaria))
    listado = cliente.get("/api/agendamentos", headers=token_de(c.secretaria)).json()

    assert lido.json()["cobranca_id"] == cobranca_id
    assert [a["cobranca_id"] for a in listado if a["id"] == agendamento["id"]] == [cobranca_id]


def test_cobranca_id_e_nulo_quando_nao_existe_cobranca(cliente, conexao, c):
    futuro = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    assert futuro["cobranca_id"] is None
    assert cliente.get(
        f"/api/agendamentos/{futuro['id']}", headers=token_de(c.secretaria)
    ).json()["cobranca_id"] is None


def test_realizado_com_valor_informado_e_vencimento(cliente, conexao, c):
    vencimento = (hoje() + timedelta(days=10)).isoformat()
    cobranca = cobranca_de(cliente, conexao, c, "80.00", data_vencimento=vencimento)

    assert Decimal(cobranca["valor"]) == Decimal("80.00")
    assert cobranca["data_vencimento"] == vencimento


def test_realizado_sem_valor_acordado_nem_informado_da_422_e_nao_muda_o_status(
    cliente, conexao, c
):
    sem_valor = gravar_paciente(conexao, nome="Paciente Sem Valor")
    agendamento, resposta = realizar(cliente, conexao, c, paciente=sem_valor)

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == MENSAGEM_SEM_VALOR
    assert resposta.json()["erros"][0]["campo"] == "valor"
    assert status_de(conexao, agendamento["id"]) == "agendado"
    assert cobrancas_no_banco(conexao) == 0


@pytest.mark.parametrize("valor, trecho", [
    ("-1", "não pode ser negativo"),
    ("10.555", "2 casas decimais"),
    ("100000000", "no máximo 99.999.999,99"),
])
def test_realizado_com_valor_invalido_da_422(cliente, conexao, c, valor, trecho):
    _, resposta = realizar(cliente, conexao, c, valor=valor)
    assert resposta.status_code == 422
    assert trecho in resposta.json()["detalhe"]


def test_realizado_com_valor_zero_e_aceito_e_sai_quitado(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c, "0")
    assert cobranca["situacao"] == "quitada"
    assert Decimal(cobranca["saldo"]) == 0


def test_realizado_grava_as_duas_auditorias(cliente, conexao, c):
    agendamento, resposta = realizar(cliente, conexao, c)
    cobranca_id = resposta.json()["cobranca_id"]

    assert auditoria(conexao)[-2:] == [
        {"acao": "editar", "entidade": "agendamento", "entidade_id": agendamento["id"],
         "usuario_id": str(c.ana["id"])},
        {"acao": "criar", "entidade": "cobranca", "entidade_id": cobranca_id,
         "usuario_id": str(c.ana["id"])},
    ]


def test_falha_na_cobranca_desfaz_a_transicao(cliente, conexao, c):
    """Uma cobrança já existente faz o INSERT falhar: o status e a auditoria não mudam."""
    agendamento = passado(conexao, c)
    gravar_cobranca(conexao, agendamento, "50")
    linhas_antes = len(auditoria(conexao))

    resposta = acao(cliente, agendamento["id"], "realizado", c.ana)

    assert resposta.status_code == 409
    assert resposta.json()["detalhe"] == "Este atendimento já tem cobrança."
    assert status_de(conexao, agendamento["id"]) == "agendado"
    assert len(auditoria(conexao)) == linhas_antes


def _decidir(cliente, conexao, c, transicao, **corpo):
    """Falta ou cancelamento pelo paciente, num atendimento já começado."""
    agendamento = passado(conexao, c)
    if transicao == "falta":
        # Corpo sempre enviado, mesmo vazio: o acao() mandaria nenhum corpo
        resposta = cliente.post(f"/api/agendamentos/{agendamento['id']}/falta", json=corpo,
                                headers=token_de(c.ana))
    else:
        resposta = acao(cliente, agendamento["id"], "cancelar", c.ana, origem="paciente", **corpo)
    return agendamento, resposta


TRANSICOES_COM_DECISAO = ["falta", "cancelamento_paciente"]


@pytest.mark.parametrize("transicao", TRANSICOES_COM_DECISAO)
def test_sem_cobrar_da_422(cliente, conexao, c, transicao):
    agendamento, resposta = _decidir(cliente, conexao, c, transicao)

    assert resposta.status_code == 422
    assert resposta.json()["erros"][0]["campo"] == "cobrar"
    assert resposta.json()["detalhe"].startswith("Informe se ")
    assert status_de(conexao, agendamento["id"]) == "agendado"


def test_falta_sem_corpo_da_422(cliente, conexao, c):
    agendamento = passado(conexao, c)
    resposta = acao(cliente, agendamento["id"], "falta", c.ana)
    assert resposta.status_code == 422
    assert status_de(conexao, agendamento["id"]) == "agendado"


@pytest.mark.parametrize("transicao", TRANSICOES_COM_DECISAO)
def test_cobrar_verdadeiro_cria_a_cobranca(cliente, conexao, c, transicao):
    agendamento, resposta = _decidir(cliente, conexao, c, transicao, cobrar=True, valor="90.00")

    assert resposta.status_code == 200, resposta.text
    cobranca = detalhe(cliente, c.ana, resposta.json()["cobranca_id"])
    assert Decimal(cobranca["valor"]) == Decimal("90.00")
    assert cobranca["agendamento_id"] == agendamento["id"]
    assert ultimas_auditorias(conexao, 2) == [("editar", "agendamento"), ("criar", "cobranca")]


@pytest.mark.parametrize("transicao", TRANSICOES_COM_DECISAO)
def test_cobrar_verdadeiro_sem_valor_usa_o_acordado(cliente, conexao, c, transicao):
    _, resposta = _decidir(cliente, conexao, c, transicao, cobrar=True)
    cobranca = detalhe(cliente, c.ana, resposta.json()["cobranca_id"])
    assert Decimal(cobranca["valor"]) == Decimal("150.00")


@pytest.mark.parametrize("transicao", TRANSICOES_COM_DECISAO)
def test_cobrar_falso_nao_cria_e_registra_quem_decidiu(cliente, conexao, c, transicao):
    agendamento, resposta = _decidir(cliente, conexao, c, transicao, cobrar=False)

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["cobranca_id"] is None
    assert cobrancas_no_banco(conexao) == 0
    assert auditoria(conexao)[-1] == {
        "acao": "editar", "entidade": "agendamento", "entidade_id": agendamento["id"],
        "usuario_id": str(c.ana["id"]),
    }


@pytest.mark.parametrize("transicao", TRANSICOES_COM_DECISAO)
@pytest.mark.parametrize("campo, valor", [("valor", "90.00"),
                                          ("data_vencimento", "2030-01-10")])
def test_valor_ou_vencimento_sem_cobrar_da_422(cliente, conexao, c, transicao, campo, valor):
    agendamento, resposta = _decidir(cliente, conexao, c, transicao, cobrar=False,
                                     **{campo: valor})

    assert resposta.status_code == 422
    assert resposta.json()["erros"][0]["campo"] == campo
    assert status_de(conexao, agendamento["id"]) == "agendado"


def test_sem_valor_acordado_falta_cobrada_exige_valor(cliente, conexao, c):
    sem_valor = gravar_paciente(conexao, nome="Paciente Sem Valor")
    agendamento = passado(conexao, c, paciente=sem_valor)

    resposta = acao(cliente, agendamento["id"], "falta", c.ana, cobrar=True)

    assert resposta.status_code == 422
    assert status_de(conexao, agendamento["id"]) == "agendado"


def test_cancelamento_pelo_profissional_nunca_cria_cobranca(cliente, conexao, c):
    futuro = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = acao(cliente, futuro["id"], "cancelar", c.secretaria, origem="profissional")

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["cobranca_id"] is None
    assert cobrancas_no_banco(conexao) == 0


@pytest.mark.parametrize("corpo", [{"cobrar": True}, {"cobrar": False}, {"valor": "10.00"}])
def test_cancelamento_pelo_profissional_com_decisao_de_cobranca_da_422(
    cliente, conexao, c, corpo
):
    futuro = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = acao(cliente, futuro["id"], "cancelar", c.secretaria, origem="profissional",
                    **corpo)

    assert resposta.status_code == 422
    assert "pelo profissional nunca gera cobrança" in resposta.json()["detalhe"]


def test_cancelamento_cobrado_traz_cobranca_id_depois_do_google(cliente, conexao, c):
    """O cancelamento relê o agendamento depois do envio ao Google: o id continua lá."""
    futuro = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = acao(cliente, futuro["id"], "cancelar", c.ana, origem="paciente", cobrar=True)

    assert resposta.status_code == 200, resposta.text
    cobranca_id = resposta.json()["cobranca_id"]
    assert cobranca_id is not None
    assert cliente.get(
        f"/api/agendamentos/{futuro['id']}", headers=token_de(c.ana)
    ).json()["cobranca_id"] == cobranca_id


# --------------------------------------------------------------------------
# 3. Sugestão de cobrança (D-E8-3)
# --------------------------------------------------------------------------


@pytest.mark.parametrize("cobra_falta", [True, False])
def test_sugestao_da_falta_segue_a_configuracao(cliente, conexao, c, cobra_falta):
    configurar(conexao, c.ana, cobra_falta=cobra_falta)
    agendamento = passado(conexao, c)

    resposta = sugestao(cliente, c.ana, agendamento["id"])

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["falta"] == {"cobrar": cobra_falta}
    assert corpo["cobra_falta"] is cobra_falta
    assert Decimal(corpo["valor_sugerido"]) == Decimal("150.00")


def test_cancelamento_dentro_do_prazo_e_tardio(cliente, conexao, c):
    inicio = datetime.now(timezone.utc) + timedelta(hours=2)
    agendamento = gravar(conexao, c.paciente, c.ana, inicio)

    corpo = sugestao(cliente, c.ana, agendamento["id"]).json()

    assert corpo["antecedencia_cancelamento_horas"] == 3
    assert corpo["cancelamento_pelo_paciente"] == {"tardio": True, "cobrar": True}


def test_cancelamento_fora_do_prazo_nao_e_tardio(cliente, conexao, c):
    futuro = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    corpo = sugestao(cliente, c.ana, futuro["id"]).json()

    assert corpo["cancelamento_pelo_paciente"] == {"tardio": False, "cobrar": False}


def test_cancelamento_tardio_sem_cobra_cancelamento_tardio_nao_cobra(cliente, conexao, c):
    configurar(conexao, c.ana, cobra_cancelamento_tardio=False)
    agendamento = gravar(conexao, c.paciente, c.ana, datetime.now(timezone.utc) + timedelta(hours=1))

    corpo = sugestao(cliente, c.ana, agendamento["id"]).json()

    assert corpo["cancelamento_pelo_paciente"] == {"tardio": True, "cobrar": False}


def test_sugestao_sem_configuracao_nao_cobra_e_campos_nulos(cliente, conexao, c):
    conexao.execute("DELETE FROM configuracao_atendimento WHERE psicologo_id = %s",
                    (c.ana["id"],))
    conexao.commit()
    agendamento = passado(conexao, c)

    corpo = sugestao(cliente, c.ana, agendamento["id"]).json()

    assert corpo["cobra_falta"] is None
    assert corpo["cobra_cancelamento_tardio"] is None
    assert corpo["antecedencia_cancelamento_horas"] is None
    assert corpo["falta"] == {"cobrar": False}
    assert corpo["cancelamento_pelo_paciente"] == {"tardio": None, "cobrar": False}


def test_sugestao_sem_valor_acordado_traz_valor_nulo(cliente, conexao, c):
    sem_valor = gravar_paciente(conexao, nome="Paciente Sem Valor")
    agendamento = passado(conexao, c, paciente=sem_valor)
    assert sugestao(cliente, c.ana, agendamento["id"]).json()["valor_sugerido"] is None


@pytest.mark.parametrize("status", ["realizado", "falta", "cancelado"])
def test_sugestao_em_estado_final_da_409(cliente, conexao, c, status):
    agendamento = passado(conexao, c, status=status)
    assert sugestao(cliente, c.ana, agendamento["id"]).status_code == 409


@pytest.mark.parametrize("quem", ["secretaria", "bruno", "carla", "admin"])
def test_sugestao_so_para_o_psicologo_do_agendamento(cliente, conexao, c, quem):
    agendamento = passado(conexao, c)
    assert sugestao(cliente, getattr(c, quem), agendamento["id"]).status_code == 403


def test_sugestao_nao_grava_auditoria(cliente, conexao, c):
    agendamento = passado(conexao, c)
    antes = len(auditoria(conexao))
    sugestao(cliente, c.ana, agendamento["id"])
    assert len(auditoria(conexao)) == antes


def test_sugestao_de_agendamento_inexistente_da_404(cliente, conexao, c):
    assert sugestao(cliente, c.ana, ID_INEXISTENTE).status_code == 404


# --------------------------------------------------------------------------
# 4. Cobrança: situação, alteração e cancelamento
# --------------------------------------------------------------------------


def test_situacao_pendente_parcial_quitada_e_cancelada(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c, "100.00")
    assert (cobranca["situacao"], Decimal(cobranca["saldo"])) == ("pendente", Decimal("100"))

    pagar_ok(cliente, c.secretaria, cobranca["id"], "30.00")
    parcial = detalhe(cliente, c.ana, cobranca["id"])
    assert parcial["situacao"] == "parcial"
    assert (Decimal(parcial["total_pago"]), Decimal(parcial["saldo"])) == (
        Decimal("30"), Decimal("70"))

    pagar_ok(cliente, c.secretaria, cobranca["id"], "70.00")
    quitada = detalhe(cliente, c.ana, cobranca["id"])
    assert quitada["situacao"] == "quitada"
    assert Decimal(quitada["saldo"]) == 0

    outra = cobranca_de(cliente, conexao, c, "50.00")
    assert cancelar(cliente, c.ana, outra["id"]).status_code == 200
    cancelada = detalhe(cliente, c.ana, outra["id"])
    assert (cancelada["situacao"], cancelada["cancelada"]) == ("cancelada", True)
    assert cancelada["motivo_cancelamento"] == "isencao"
    assert Decimal(cancelada["saldo"]) == 0


def test_detalhe_traz_os_dados_do_atendimento(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    assert cobranca["paciente"] == {"id": str(c.paciente["id"]),
                                    "nome": c.paciente["nome_completo"], "nome_social": None}
    assert cobranca["psicologo"] == {"id": str(c.ana["id"]), "nome": c.ana["nome"]}
    assert cobranca["status_agendamento"] == "realizado"
    assert cobranca["pagamentos"] == []


def test_cobranca_traz_o_nome_social_do_paciente(cliente, conexao, c):
    """F5: o nome social vem na lista e no detalhe, para o destaque da DF2-4."""
    alex = gravar_paciente(conexao, nome="Alexandre Lima", nome_social="Alex Lima",
                           valor_sessao_acordado=Decimal("150.00"))
    cobranca = cobranca_de(cliente, conexao, c, paciente=alex)

    esperado = {"id": str(alex["id"]), "nome": "Alexandre Lima", "nome_social": "Alex Lima"}
    assert cobranca["paciente"] == esperado
    da_lista = [item for item in listar(cliente, c.secretaria) if item["id"] == cobranca["id"]]
    assert da_lista[0]["paciente"] == esperado


def test_pagamentos_do_detalhe_trazem_quem_registrou(cliente, conexao, c):
    """F5: o detalhe mostra o nome de quem registrou; criar e corrigir não mudam."""
    cobranca = cobranca_de(cliente, conexao, c, "100.00")
    criado = pagar_ok(cliente, c.secretaria, cobranca["id"], "40.00")
    pagar_ok(cliente, c.ana, cobranca["id"], "60.00")

    assert "registrado_por_nome" not in criado
    pagamentos = detalhe(cliente, c.ana, cobranca["id"])["pagamentos"]
    assert [(p["registrado_por"], p["registrado_por_nome"]) for p in pagamentos] == [
        (str(c.secretaria["id"]), c.secretaria["nome"]),
        (str(c.ana["id"]), c.ana["nome"]),
    ]


def test_psicologo_altera_o_valor(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c, "100.00")

    resposta = alterar(cliente, c.ana, cobranca, valor="120.00")

    assert resposta.status_code == 200, resposta.text
    assert Decimal(resposta.json()["valor"]) == Decimal("120.00")
    assert auditoria(conexao)[-1] == {
        "acao": "editar", "entidade": "cobranca", "entidade_id": cobranca["id"],
        "usuario_id": str(c.ana["id"]),
    }


def test_valor_abaixo_do_total_pago_da_422(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c, "100.00")
    pagar_ok(cliente, c.secretaria, cobranca["id"], "60.00")
    cobranca = detalhe(cliente, c.ana, cobranca["id"])

    abaixo = alterar(cliente, c.ana, cobranca, valor="59.99")
    igual = alterar(cliente, c.ana, cobranca, valor="60.00")

    assert abaixo.status_code == 422
    assert abaixo.json()["detalhe"] == (
        "O valor da cobrança não pode ficar abaixo do total já pago, de R$ 60,00."
    )
    assert igual.status_code == 200, igual.text
    assert igual.json()["situacao"] == "quitada"


def test_secretaria_altera_o_vencimento_e_pode_tirar(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    vencimento = (hoje() + timedelta(days=5)).isoformat()

    resposta = alterar(cliente, c.secretaria, cobranca, data_vencimento=vencimento)
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["data_vencimento"] == vencimento

    sem = alterar(cliente, c.secretaria, resposta.json(), data_vencimento=None)
    assert sem.status_code == 200, sem.text
    assert sem.json()["data_vencimento"] is None
    assert Decimal(sem.json()["valor"]) == Decimal("100.00")


def test_alterar_sem_nenhum_campo_da_422(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    assert alterar(cliente, c.ana, cobranca).status_code == 422


def test_alterar_cobranca_cancelada_da_409(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    cancelada = cancelar(cliente, c.ana, cobranca["id"]).json()

    resposta = alterar(cliente, c.ana, cancelada, valor="10.00")

    assert resposta.status_code == 409
    assert "foi cancelada" in resposta.json()["detalhe"]


def test_atualizado_em_desatualizado_da_409(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    assert alterar(cliente, c.ana, cobranca, valor="110.00").status_code == 200

    resposta = alterar(cliente, c.ana, cobranca, valor="120.00")

    assert resposta.status_code == 409
    assert "alterada por outra pessoa" in resposta.json()["detalhe"]


def test_cancelar_com_pagamento_da_409(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    pagar_ok(cliente, c.secretaria, cobranca["id"], "10.00")

    resposta = cancelar(cliente, c.ana, cobranca["id"])

    assert resposta.status_code == 409
    assert "tem pagamentos" in resposta.json()["detalhe"]


def test_cancelar_sem_pagamento_funciona_e_e_definitivo(cliente, conexao, c):
    agendamento, resposta = realizar(cliente, conexao, c)
    cobranca_id = resposta.json()["cobranca_id"]

    cancelada = cancelar(cliente, c.ana, cobranca_id, motivo="erro_lancamento")

    assert cancelada.status_code == 200, cancelada.text
    assert auditoria(conexao)[-1] == {
        "acao": "editar", "entidade": "cobranca", "entidade_id": cobranca_id,
        "usuario_id": str(c.ana["id"]),
    }
    # Definitivo: não cancela de novo, não recebe pagamento, e o agendamento
    # não ganha outra cobrança (ele está em estado final e o banco tem o UNIQUE)
    assert cancelar(cliente, c.ana, cobranca_id).status_code == 409
    assert pagar(cliente, c.secretaria, cobranca_id, "10.00").status_code == 409
    assert acao(cliente, agendamento["id"], "realizado", c.ana).status_code == 409
    assert cobrancas_no_banco(conexao) == 1


def test_motivo_fora_da_lista_da_422(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    resposta = cancelar(cliente, c.ana, cobranca["id"], motivo="desconto")
    assert resposta.status_code == 422
    assert resposta.json()["erros"][0]["campo"] == "motivo"


def test_cobranca_inexistente_da_404(cliente, conexao, c):
    assert cliente.get(f"/api/cobrancas/{ID_INEXISTENTE}",
                       headers=token_de(c.ana)).status_code == 404
    assert cancelar(cliente, c.ana, ID_INEXISTENTE).status_code == 404
    assert pagar(cliente, c.secretaria, ID_INEXISTENTE, "1.00").status_code == 404


# --------------------------------------------------------------------------
# 5. Pagamento
# --------------------------------------------------------------------------


def test_pagamento_parcial_e_quitacao(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c, "100.00")

    primeiro = pagar_ok(cliente, c.secretaria, cobranca["id"], "40.00", forma="dinheiro")
    pagar_ok(cliente, c.ana, cobranca["id"], "60.00")

    final = detalhe(cliente, c.ana, cobranca["id"])
    assert final["situacao"] == "quitada"
    assert [Decimal(p["valor"]) for p in final["pagamentos"]] == [Decimal("40"), Decimal("60")]
    assert primeiro["registrado_por"] == str(c.secretaria["id"])
    assert primeiro["forma_pagamento"] == "dinheiro"
    assert auditoria(conexao)[-1]["acao"] == "criar"
    assert auditoria(conexao)[-1]["entidade"] == "pagamento"


def test_pagamento_acima_do_saldo_da_422_com_o_saldo(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c, "100.00")
    pagar_ok(cliente, c.secretaria, cobranca["id"], "60.00")

    resposta = pagar(cliente, c.secretaria, cobranca["id"], "40.01")

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == (
        "O pagamento passa do valor da cobrança. O saldo restante é de R$ 40,00."
    )
    assert resposta.json()["erros"][0]["campo"] == "valor"


def test_pagamento_em_cobranca_cancelada_da_409(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    cancelar(cliente, c.ana, cobranca["id"])

    resposta = pagar(cliente, c.secretaria, cobranca["id"], "10.00")

    assert resposta.status_code == 409
    assert "cancelada" in resposta.json()["detalhe"]


def test_pagamento_com_data_futura_da_422(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    resposta = pagar(cliente, c.secretaria, cobranca["id"], "10.00",
                     data=hoje() + timedelta(days=1))
    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "A data do pagamento não pode estar no futuro."


def test_pagamento_com_data_de_hoje_e_do_passado_e_aceito(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    pagar_ok(cliente, c.secretaria, cobranca["id"], "10.00", data=hoje())
    pagar_ok(cliente, c.secretaria, cobranca["id"], "10.00", data=hoje() - timedelta(days=30))


@pytest.mark.parametrize("campo, corpo", [
    ("forma_pagamento", {"valor": "10.00", "forma_pagamento": "cheque"}),
    ("valor", {"valor": "0", "forma_pagamento": "pix"}),
    ("valor", {"valor": "-5", "forma_pagamento": "pix"}),
    ("valor", {"valor": "1.001", "forma_pagamento": "pix"}),
])
def test_pagamento_invalido_da_422(cliente, conexao, c, campo, corpo):
    cobranca = cobranca_de(cliente, conexao, c)
    resposta = cliente.post(
        f"/api/cobrancas/{cobranca['id']}/pagamentos",
        json={**corpo, "data_pagamento": hoje().isoformat()}, headers=token_de(c.secretaria),
    )
    assert resposta.status_code == 422
    assert resposta.json()["erros"][0]["campo"] == campo


def test_paciente_inativo_nao_impede_pagamento(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    conexao.execute("UPDATE paciente SET ativo = false, inativado_em = now() WHERE id = %s",
                    (c.paciente["id"],))
    conexao.commit()
    pagar_ok(cliente, c.secretaria, cobranca["id"], "10.00")


def test_corrige_data_e_forma_do_pagamento(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c)
    pagamento = pagar_ok(cliente, c.secretaria, cobranca["id"], "10.00")
    ontem = (hoje() - timedelta(days=1)).isoformat()

    resposta = cliente.patch(
        f"/api/pagamentos/{pagamento['id']}",
        json={"data_pagamento": ontem, "forma_pagamento": "transferencia",
              "atualizado_em": pagamento["atualizado_em"]},
        headers=token_de(c.secretaria),
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["data_pagamento"] == ontem
    assert resposta.json()["forma_pagamento"] == "transferencia"
    assert Decimal(resposta.json()["valor"]) == Decimal("10.00")
    assert auditoria(conexao)[-1] == {
        "acao": "editar", "entidade": "pagamento", "entidade_id": pagamento["id"],
        "usuario_id": str(c.secretaria["id"]),
    }

    desatualizado = cliente.patch(
        f"/api/pagamentos/{pagamento['id']}",
        json={"forma_pagamento": "pix", "atualizado_em": pagamento["atualizado_em"]},
        headers=token_de(c.secretaria),
    )
    assert desatualizado.status_code == 409


@pytest.mark.parametrize("corpo, trecho", [
    ({"valor": "5.00"}, "não pode ser alterado"),
    ({"data_pagamento": "2099-01-01"}, "não pode estar no futuro"),
    ({}, "Informe a data ou a forma"),
])
def test_correcao_de_pagamento_invalida_da_422(cliente, conexao, c, corpo, trecho):
    cobranca = cobranca_de(cliente, conexao, c)
    pagamento = pagar_ok(cliente, c.secretaria, cobranca["id"], "10.00")

    resposta = cliente.patch(
        f"/api/pagamentos/{pagamento['id']}",
        json={**corpo, "atualizado_em": pagamento["atualizado_em"]},
        headers=token_de(c.secretaria),
    )

    assert resposta.status_code == 422
    assert trecho in resposta.json()["detalhe"]


def test_excluir_pagamento_recalcula_a_situacao(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c, "100.00")
    pagamento = pagar_ok(cliente, c.secretaria, cobranca["id"], "100.00")
    assert detalhe(cliente, c.ana, cobranca["id"])["situacao"] == "quitada"

    resposta = cliente.delete(f"/api/pagamentos/{pagamento['id']}", headers=token_de(c.ana))

    assert resposta.status_code == 204
    depois = detalhe(cliente, c.ana, cobranca["id"])
    assert depois["situacao"] == "pendente"
    assert depois["pagamentos"] == []
    assert auditoria(conexao)[-1] == {
        "acao": "excluir", "entidade": "pagamento", "entidade_id": pagamento["id"],
        "usuario_id": str(c.ana["id"]),
    }
    again = cliente.delete(f"/api/pagamentos/{pagamento['id']}", headers=token_de(c.ana))
    assert again.status_code == 404


# --------------------------------------------------------------------------
# 6. Listagem
# --------------------------------------------------------------------------


@pytest.fixture
def carteira(conexao, c):
    """Cobranças com situações, datas e psicólogos diferentes, gravadas direto."""
    outro_paciente = gravar_paciente(conexao, nome="Bruno Paciente")
    base = datetime(2026, 3, 2, 9, 0, tzinfo=modulo_config.config.fuso)
    ontem, amanha = hoje() - timedelta(days=1), hoje() + timedelta(days=1)

    def nova(dias, psicologo, paciente, valor, vencimento=None):
        agendamento = gravar(conexao, paciente, psicologo, base + timedelta(days=dias),
                             status="realizado")
        return gravar_cobranca(conexao, agendamento, valor, vencimento=vencimento)

    cobrancas = {
        "pendente_vencida": nova(0, c.ana, c.paciente, "100", ontem),
        "parcial_vencida": nova(1, c.ana, c.paciente, "100", ontem),
        "quitada_vencimento_passado": nova(2, c.ana, outro_paciente, "100", ontem),
        "pendente_a_vencer": nova(3, c.bruno, c.paciente, "100", amanha),
        "pendente_sem_vencimento": nova(4, c.bruno, outro_paciente, "100"),
        "cancelada": nova(5, c.ana, c.paciente, "100", ontem),
    }
    ids = {nome: str(cobranca["id"]) for nome, cobranca in cobrancas.items()}
    for nome, valor in (("parcial_vencida", "40"), ("quitada_vencimento_passado", "100")):
        conexao.execute(
            "INSERT INTO pagamento (cobranca_id, valor, data_pagamento, forma_pagamento, "
            "registrado_por) VALUES (%s, %s, current_date - 1, 'pix', %s)",
            (ids[nome], Decimal(valor), c.secretaria["id"]),
        )
    conexao.execute("UPDATE cobranca SET cancelada = true, motivo_cancelamento = 'isencao' "
                    "WHERE id = %s", (ids["cancelada"],))
    conexao.commit()
    return {"ids": ids, "outro_paciente": outro_paciente, "base": base}


def nomes(carteira, itens) -> list[str]:
    por_id = {valor: nome for nome, valor in carteira["ids"].items()}
    return [por_id[item["id"]] for item in itens]


def test_secretaria_ve_todas_na_ordem_do_atendimento(cliente, c, carteira):
    itens = listar(cliente, c.secretaria)
    assert nomes(carteira, itens) == list(carteira["ids"])


@pytest.mark.parametrize("filtro, esperado", [
    ({"situacao": "pendente"},
     ["pendente_vencida", "pendente_a_vencer", "pendente_sem_vencimento"]),
    ({"situacao": "parcial"}, ["parcial_vencida"]),
    ({"situacao": "quitada"}, ["quitada_vencimento_passado"]),
    ({"situacao": "cancelada"}, ["cancelada"]),
    ({"vencidas": "true"}, ["pendente_vencida", "parcial_vencida"]),
    ({"vencidas": "false"}, ["pendente_vencida", "parcial_vencida", "quitada_vencimento_passado",
                             "pendente_a_vencer", "pendente_sem_vencimento", "cancelada"]),
])
def test_filtros_por_situacao_e_vencidas(cliente, c, carteira, filtro, esperado):
    assert nomes(carteira, listar(cliente, c.secretaria, **filtro)) == esperado


def test_filtros_por_paciente_e_psicologo(cliente, c, carteira):
    do_outro = listar(cliente, c.secretaria, paciente_id=str(carteira["outro_paciente"]["id"]))
    do_bruno = listar(cliente, c.secretaria, psicologo_id=str(c.bruno["id"]))
    combinados = listar(cliente, c.secretaria, psicologo_id=str(c.bruno["id"]),
                        paciente_id=str(c.paciente["id"]))

    assert nomes(carteira, do_outro) == ["quitada_vencimento_passado", "pendente_sem_vencimento"]
    assert nomes(carteira, do_bruno) == ["pendente_a_vencer", "pendente_sem_vencimento"]
    assert nomes(carteira, combinados) == ["pendente_a_vencer"]


def test_periodo_do_atendimento_e_semiaberto(cliente, c, carteira):
    # base é 02/03/2026 09:00; os atendimentos caem um por dia, às 09:00
    itens = listar(cliente, c.secretaria, de="2026-03-03T09:00:00", ate="2026-03-05T09:00:00")
    assert nomes(carteira, itens) == ["parcial_vencida", "quitada_vencimento_passado"]


def test_psicologo_ve_so_as_proprias_mesmo_pedindo_outro(cliente, c, carteira):
    proprias = listar(cliente, c.ana)
    pedindo_outro = listar(cliente, c.ana, psicologo_id=str(c.bruno["id"]))

    esperado = ["pendente_vencida", "parcial_vencida", "quitada_vencimento_passado", "cancelada"]
    assert nomes(carteira, proprias) == esperado
    assert nomes(carteira, pedindo_outro) == esperado


def test_acesso_administrativo_nao_amplia_o_financeiro_do_psicologo(cliente, conexao, c):
    """D-E8-2 depois da F6: todo psicólogo tem acesso administrativo (migração 003),
    e isso não dá acesso às cobranças dos atendimentos de outro psicólogo."""
    assert c.bruno["acesso_administrativo"] is True
    da_ana = cobranca_de(cliente, conexao, c)
    do_bruno = cobranca_de(cliente, conexao, c, psicologo=c.bruno)
    cabecalho = token_de(c.bruno)

    lista = listar(cliente, c.bruno)
    pedindo_a_ana = listar(cliente, c.bruno, psicologo_id=str(c.ana["id"]))
    tentativas = {
        "detalhe": cliente.get(f"/api/cobrancas/{da_ana['id']}", headers=cabecalho),
        "pagar": cliente.post(
            f"/api/cobrancas/{da_ana['id']}/pagamentos",
            json={"valor": "10.00", "data_pagamento": hoje().isoformat(), "forma_pagamento": "pix"},
            headers=cabecalho,
        ),
        "alterar valor": cliente.patch(
            f"/api/cobrancas/{da_ana['id']}",
            json={"valor": "50.00", "atualizado_em": da_ana["atualizado_em"]},
            headers=cabecalho,
        ),
        "cancelar": cancelar(cliente, c.bruno, da_ana["id"]),
    }

    assert [item["id"] for item in lista] == [do_bruno["id"]]
    assert [item["id"] for item in pedindo_a_ana] == [do_bruno["id"]]
    assert {nome: r.status_code for nome, r in tentativas.items()} == {
        nome: 403 for nome in tentativas
    }
    # Nada mudou na cobrança da Ana.
    assert detalhe(cliente, c.ana, da_ana["id"])["pagamentos"] == []
    assert detalhe(cliente, c.ana, da_ana["id"])["valor"] == "100.00"


def test_totais_batem_com_a_soma_dos_pagamentos(cliente, conexao, c, carteira):
    somas = {
        str(linha["cobranca_id"]): linha["total"]
        for linha in conexao.execute(
            "SELECT cobranca_id, sum(valor) AS total FROM pagamento GROUP BY cobranca_id"
        ).fetchall()
    }
    conexao.commit()
    for item in listar(cliente, c.secretaria):
        total = somas.get(item["id"], Decimal("0"))
        assert Decimal(item["total_pago"]) == total
        if item["situacao"] != "cancelada":
            assert Decimal(item["saldo"]) == Decimal(item["valor"]) - total


def test_listagem_nao_traz_pagamentos_e_traz_os_campos(cliente, c, carteira):
    item = listar(cliente, c.secretaria, situacao="parcial")[0]
    assert set(item) == {
        "id", "agendamento_id", "atendimento_inicio", "status_agendamento", "paciente",
        "psicologo", "valor", "total_pago", "saldo", "situacao", "data_vencimento",
        "cancelada", "motivo_cancelamento", "criado_em", "atualizado_em",
    }


# --------------------------------------------------------------------------
# 7. Permissões (D-E8-2)
# --------------------------------------------------------------------------


def _todas_as_rotas(cliente, quem, cobranca, pagamento, agendamento_id):
    token = token_de(quem)
    return {
        "sugestao": cliente.get(f"/api/agendamentos/{agendamento_id}/sugestao-cobranca",
                                headers=token),
        "listar": cliente.get("/api/cobrancas", headers=token),
        "detalhe": cliente.get(f"/api/cobrancas/{cobranca['id']}", headers=token),
        "alterar_valor": cliente.patch(
            f"/api/cobrancas/{cobranca['id']}",
            json={"valor": "99.00", "atualizado_em": cobranca["atualizado_em"]}, headers=token),
        "cancelar": cliente.post(f"/api/cobrancas/{cobranca['id']}/cancelar",
                                 json={"motivo": "isencao"}, headers=token),
        "pagar": cliente.post(
            f"/api/cobrancas/{cobranca['id']}/pagamentos",
            json={"valor": "1.00", "data_pagamento": hoje().isoformat(),
                  "forma_pagamento": "pix"}, headers=token),
        "alterar_pagamento": cliente.patch(
            f"/api/pagamentos/{pagamento['id']}",
            json={"forma_pagamento": "dinheiro", "atualizado_em": pagamento["atualizado_em"]},
            headers=token),
        "excluir_pagamento": cliente.delete(f"/api/pagamentos/{pagamento['id']}", headers=token),
    }


@pytest.fixture
def alvo(cliente, conexao, c):
    """Cobrança de um atendimento da Ana, com um pagamento, e um agendamento em aberto."""
    cobranca = cobranca_de(cliente, conexao, c, "100.00")
    pagamento = pagar_ok(cliente, c.secretaria, cobranca["id"], "10.00")
    return {"cobranca": detalhe(cliente, c.ana, cobranca["id"]), "pagamento": pagamento,
            "agendamento_id": passado(conexao, c)["id"]}


def test_administrador_sem_crp_nao_acessa_nada(cliente, c, alvo):
    respostas = _todas_as_rotas(cliente, c.admin, alvo["cobranca"], alvo["pagamento"],
                                alvo["agendamento_id"])
    assert {rota: r.status_code for rota, r in respostas.items()} == {
        rota: 403 for rota in respostas
    }


@pytest.mark.parametrize("quem", ["bruno", "carla"])
def test_outro_psicologo_nao_acessa_mesmo_com_acesso_administrativo(cliente, c, alvo, quem):
    respostas = _todas_as_rotas(cliente, getattr(c, quem), alvo["cobranca"], alvo["pagamento"],
                                alvo["agendamento_id"])
    codigos = {rota: r.status_code for rota, r in respostas.items()}
    assert codigos.pop("listar") == 200
    assert codigos == {rota: 403 for rota in codigos}
    assert respostas["listar"].json() == []


def test_secretaria_ve_e_paga_mas_nao_decide(cliente, c, alvo):
    respostas = _todas_as_rotas(cliente, c.secretaria, alvo["cobranca"], alvo["pagamento"],
                                alvo["agendamento_id"])
    assert {rota: r.status_code for rota, r in respostas.items()} == {
        "sugestao": 403,
        "listar": 200,
        "detalhe": 200,
        "alterar_valor": 403,
        "cancelar": 403,
        "pagar": 201,
        "alterar_pagamento": 200,
        "excluir_pagamento": 204,
    }


def test_psicologo_do_atendimento_faz_tudo(cliente, c, alvo):
    respostas = _todas_as_rotas(cliente, c.ana, alvo["cobranca"], alvo["pagamento"],
                                alvo["agendamento_id"])
    codigos = {rota: r.status_code for rota, r in respostas.items()}
    # O cancelamento vem depois do pagamento recém-registrado: 409, não 403
    assert codigos == {
        "sugestao": 200, "listar": 200, "detalhe": 200, "alterar_valor": 200,
        "cancelar": 409, "pagar": 201, "alterar_pagamento": 200, "excluir_pagamento": 204,
    }


def test_psicologo_com_acesso_administrativo_acessa_como_psicologo(cliente, conexao, c):
    cobranca = cobranca_de(cliente, conexao, c, psicologo=c.carla)
    assert cancelar(cliente, c.carla, cobranca["id"]).status_code == 200


def test_sem_login_da_401(cliente, c):
    assert cliente.get("/api/cobrancas").status_code == 401


# --------------------------------------------------------------------------
# 8. Concorrência, com controle negativo
# --------------------------------------------------------------------------
# A primeira operação roda na conexão do teste e para sem commit, segurando o
# FOR UPDATE da cobrança. A segunda roda em outra conexão e, com o bloqueio,
# espera; sem ele, roda até o fim, porque o INSERT do pagamento só toma o
# FOR KEY SHARE da chave estrangeira, que não conflita com o UPDATE da cobrança.
# A redução e o cancelamento rodam nas duas ordens. Os dois pagamentos são a
# mesma operação, então a ordem entre eles não muda nada.


def _servico(conexao, usuario) -> ServicoFinanceiro:
    return ServicoFinanceiro(conexao, logado(usuario))


def _pagamento(valor) -> PagamentoCriar:
    return PagamentoCriar(valor=Decimal(valor), data_pagamento=hoje(), forma_pagamento="pix")


def _estado(conexao, cobranca_id) -> dict:
    linha = conexao.execute(
        "SELECT c.valor, c.cancelada, "
        "       (SELECT coalesce(sum(valor), 0) FROM pagamento WHERE cobranca_id = c.id) AS pago, "
        "       (SELECT count(*) FROM pagamento WHERE cobranca_id = c.id) AS pagamentos "
        "  FROM cobranca c WHERE c.id = %s", (cobranca_id,)
    ).fetchone()
    conexao.commit()
    return linha


def test_dois_pagamentos_simultaneos_nao_passam_do_valor(
    cliente, conexao, c, url_banco, schema_de_teste
):
    cobranca = cobranca_de(cliente, conexao, c, "100.00")

    _servico(conexao, c.secretaria).registrar_pagamento(cobranca["id"], _pagamento("60"))
    erro = em_paralelo(
        url_banco, schema_de_teste, conexao,
        lambda outra: _servico(outra, c.ana).registrar_pagamento(cobranca["id"],
                                                                 _pagamento("60")),
    )

    assert isinstance(erro, RegraViolada)
    assert "R$ 40,00" in erro.mensagem
    estado = _estado(conexao, cobranca["id"])
    assert estado["pago"] == Decimal("60")
    assert estado["pago"] <= estado["valor"]


def _reduzir(conexao, c, cobranca, valor):
    atual = conexao.execute("SELECT atualizado_em FROM cobranca WHERE id = %s",
                            (cobranca["id"],)).fetchone()
    return _servico(conexao, c.ana).alterar(
        cobranca["id"],
        CobrancaAlterar(valor=Decimal(valor), atualizado_em=atual["atualizado_em"]),
    )


@pytest.mark.parametrize("primeiro", ["pagamento", "reducao"])
def test_reduzir_valor_e_pagar_ao_mesmo_tempo(
    cliente, conexao, c, url_banco, schema_de_teste, primeiro
):
    cobranca = cobranca_de(cliente, conexao, c, "100.00")

    def pagar_80(con):
        return _servico(con, c.secretaria).registrar_pagamento(cobranca["id"], _pagamento("80"))

    def reduzir_para_50(con):
        return _reduzir(con, c, cobranca, "50")

    primeira, segunda = (pagar_80, reduzir_para_50) if primeiro == "pagamento" else (
        reduzir_para_50, pagar_80)
    primeira(conexao)
    erro = em_paralelo(url_banco, schema_de_teste, conexao, segunda)

    assert isinstance(erro, RegraViolada)
    estado = _estado(conexao, cobranca["id"])
    assert estado["pago"] <= estado["valor"]


@pytest.mark.parametrize("primeiro", ["pagamento", "cancelamento"])
def test_cancelar_e_pagar_ao_mesmo_tempo(
    cliente, conexao, c, url_banco, schema_de_teste, primeiro
):
    cobranca = cobranca_de(cliente, conexao, c, "100.00")

    def pagar_10(con):
        return _servico(con, c.secretaria).registrar_pagamento(cobranca["id"], _pagamento("10"))

    def cancelar_cobranca(con):
        return _servico(con, c.ana).cancelar(cobranca["id"], "isencao")

    primeira, segunda = (pagar_10, cancelar_cobranca) if primeiro == "pagamento" else (
        cancelar_cobranca, pagar_10)
    primeira(conexao)
    erro = em_paralelo(url_banco, schema_de_teste, conexao, segunda)

    assert isinstance(erro, Conflito)
    estado = _estado(conexao, cobranca["id"])
    assert not (estado["cancelada"] and estado["pagamentos"] > 0)
