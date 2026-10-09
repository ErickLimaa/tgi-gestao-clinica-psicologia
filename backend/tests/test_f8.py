"""Testes da etapa F8 no backend (0.23.0).

- DF8-9: nome de paciente digitado sem @ é recusado antes do modelo.
- DF8-10: as duas regras novas da instrução de sistema.
- DF8-13: atendimentos do paciente por mês, pelo status do agendamento.
"""

from __future__ import annotations

import logging
from datetime import datetime, time, timedelta

import pytest

from app import config as modulo_config
from app.modulos.ia.funcoes import (
    DESCRICAO_DAS_FUNCOES,
    REGRA_ATENDIMENTOS_REALIZADOS,
    REGRA_CANCELAMENTOS,
)
from app.modulos.ia.nomes import cita_nome_sem_mencao, palavras
from app.tempo import hoje
from tests.test_agenda import c, gravar  # noqa: F401  (c é fixture)
from tests.test_ia import (  # noqa: F401  (groq e ia_ligada são fixtures)
    chama,
    groq,
    ia_ligada,
    interacoes,
    perguntar,
    perguntar_ok,
    texto,
)
from tests.test_pacientes import gravar_paciente
from tests.test_usuarios import cliente, token_de  # noqa: F401  (cliente é fixture)

RECUSA = "Use @ para citar o paciente. A pergunta não foi enviada ao serviço de IA."

NOMES = ["Maria da Silva Souza", "Alexandre Lima", "Alex Lima", "João Pereira", None, "Zeca"]


# --------------------------------------------------------------------------
# DF8-9: comparação de nomes (funções puras)
# --------------------------------------------------------------------------


def test_palavras_sem_acento_minusculas_e_sem_as_curtas():
    assert palavras("Maria da Silva SOUZA, João e Zé") == ["maria", "silva", "souza", "joao"]


@pytest.mark.parametrize("pergunta", [
    "Quantos atendimentos a Maria da Silva Souza teve?",   # nome completo
    "Quantas faltas da maria silva?",                      # duas palavras seguidas, sem o "da"
    "E a SILVA SOUZA?",                                     # maiúsculas
    "Cobranças do Joao Pereira",                            # sem acento
    "Agende Alex Lima amanhã",                              # nome social
    "Alexandre    Lima, por favor",                         # espaços a mais
])
def test_nome_sem_mencao_e_achado(pergunta):
    assert cita_nome_sem_mencao(pergunta, NOMES)


@pytest.mark.parametrize("pergunta", [
    "Quantos atendimentos tive este mês?",
    "A Maria faltou?",                                      # uma palavra sozinha
    "Quanto recebi de Lima?",                               # uma palavra sozinha
    "Agende @P1 amanhã às 14h",                             # menção
    "Compare @P1 e @P2 na semana",                          # menções
    "Como está o Zeca?",                                    # nome social de uma palavra (limitação)
    "Silva e depois Maria",                                 # palavras fora de ordem
])
def test_pergunta_sem_nome_seguido_nao_e_recusada(pergunta):
    assert not cita_nome_sem_mencao(pergunta, NOMES)


# --------------------------------------------------------------------------
# DF8-9: pela rota
# --------------------------------------------------------------------------


@pytest.fixture
def paciente_com_nome(conexao):
    return gravar_paciente(conexao, nome="Zuleica Paranhos Quintela", nome_social="Zeca Varanda")


@pytest.mark.parametrize("pergunta", [
    "Quantos atendimentos a Zuleica Paranhos Quintela teve?",
    "E a zeca varanda?",
    "Cobranças da ZULEICA paranhos",
    "Faltas da Zuléica Paranhos",
])
def test_nome_sem_mencao_e_recusado_sem_chamar_o_groq(
    cliente, conexao, groq, c, paciente_com_nome, caplog, pergunta
):
    caplog.set_level(logging.DEBUG)

    resposta = perguntar(cliente, c.ana, pergunta)

    assert resposta.status_code == 422
    assert resposta.json() == {
        "detalhe": RECUSA,
        "erros": [{"campo": "texto", "mensagem": RECUSA}],
    }
    assert groq.requisicoes == []
    assert interacoes(conexao) == []
    for parte in ("Zuleica", "Paranhos", "Zeca", "Varanda"):
        assert parte.lower() not in caplog.text.lower()


def test_paciente_inativo_tambem_e_protegido(cliente, conexao, groq, c, paciente_com_nome):
    conexao.execute(
        "UPDATE paciente SET ativo = false, inativado_em = now(), atualizado_em = now() "
        "WHERE id = %s", (paciente_com_nome["id"],))
    conexao.commit()

    resposta = perguntar(cliente, c.ana, "Quantas faltas da Zuleica Paranhos?")

    assert resposta.status_code == 422
    assert groq.requisicoes == []


def test_com_mencao_ou_uma_palavra_a_pergunta_segue(cliente, groq, c, paciente_com_nome):
    groq.programar(texto())
    com_mencao = perguntar(cliente, c.ana, "Como está @P1?", {"P1": str(paciente_com_nome["id"])})
    groq.programar(texto())
    uma_palavra = perguntar(cliente, c.ana, "A Zuleica faltou?")

    assert com_mencao.status_code == 200, com_mencao.text
    assert uma_palavra.status_code == 200, uma_palavra.text
    assert len(groq.requisicoes) == 2


# --------------------------------------------------------------------------
# DF8-10: instrução de sistema
# --------------------------------------------------------------------------


def test_instrucao_traz_as_regras_de_atendimentos_e_cancelamentos(cliente, groq, c):
    groq.programar(texto())

    perguntar_ok(cliente, c.ana)

    instrucao = groq.corpos()[0]["messages"][0]["content"]
    assert REGRA_ATENDIMENTOS_REALIZADOS in instrucao
    assert REGRA_CANCELAMENTOS in instrucao
    assert "realizados" in REGRA_ATENDIMENTOS_REALIZADOS
    descricoes = {f["function"]["name"]: f["function"]["description"] for f in DESCRICAO_DAS_FUNCOES}
    assert "cancelamentos em geral" in descricoes["resumo_atendimentos"]
    assert "Não conta os cancelamentos pelo profissional" in descricoes["faltas_no_periodo"]


# --------------------------------------------------------------------------
# DF8-13: atendimentos por mês
# --------------------------------------------------------------------------


def _no_mes(meses_atras: int, dia: int = 2, hora: str = "10:00") -> datetime:
    """Um momento no mês de `meses_atras` meses antes do atual, no fuso da clínica."""
    primeiro = hoje().replace(day=1)
    for _ in range(meses_atras):
        primeiro = (primeiro - timedelta(days=1)).replace(day=1)
    return datetime.combine(primeiro.replace(day=dia), time.fromisoformat(hora),
                            tzinfo=modulo_config.config.fuso)


def _mes(meses_atras: int) -> str:
    return f"{_no_mes(meses_atras):%Y-%m}"


@pytest.fixture
def historico(conexao, c):
    """O paciente atendido pela Ana e pelo Bruno; um outro paciente, pela Ana."""
    outro = gravar_paciente(conexao, nome="Bianca Torres")
    gravar(conexao, c.paciente, c.ana, _no_mes(0, 1, "08:00"), status="realizado")
    gravar(conexao, c.paciente, c.ana, _no_mes(1, 3), status="realizado")
    gravar(conexao, c.paciente, c.ana, _no_mes(1, 4), status="falta")
    gravar(conexao, c.paciente, c.ana, _no_mes(1, 5), status="cancelado")
    gravar(conexao, c.paciente, c.ana, _no_mes(1, 6), status="agendado")  # não conta
    gravar(conexao, c.paciente, c.bruno, _no_mes(1, 7), status="realizado")
    gravar(conexao, c.paciente, c.bruno, _no_mes(11, 8), status="falta")
    gravar(conexao, c.paciente, c.ana, _no_mes(12, 9), status="realizado")  # fora dos 12 meses
    gravar(conexao, outro, c.ana, _no_mes(1, 10), status="realizado")
    return outro


def _por_mes(cliente, quem, paciente):
    return cliente.get(f"/api/pacientes/{paciente['id']}/atendimentos-por-mes",
                       headers=token_de(quem))


def test_secretaria_ve_todos_os_atendimentos_do_paciente(cliente, c, historico):
    resposta = _por_mes(cliente, c.secretaria, c.paciente)

    assert resposta.status_code == 200, resposta.text
    meses = resposta.json()
    assert len(meses) == 12
    assert [m["mes"] for m in meses] == [_mes(i) for i in range(12)]  # do mais recente
    por_mes = {m["mes"]: m for m in meses}
    assert por_mes[_mes(0)] == {"mes": _mes(0), "realizados": 1, "faltas": 0, "cancelados": 0}
    assert por_mes[_mes(1)] == {"mes": _mes(1), "realizados": 2, "faltas": 1, "cancelados": 1}
    assert por_mes[_mes(11)] == {"mes": _mes(11), "realizados": 0, "faltas": 1, "cancelados": 0}
    assert _mes(12) not in por_mes
    assert por_mes[_mes(5)] == {"mes": _mes(5), "realizados": 0, "faltas": 0, "cancelados": 0}


def test_psicologo_ve_so_os_proprios_atendimentos_com_o_paciente(cliente, c, historico):
    da_ana = {m["mes"]: m for m in _por_mes(cliente, c.ana, c.paciente).json()}
    do_bruno = {m["mes"]: m for m in _por_mes(cliente, c.bruno, c.paciente).json()}

    assert da_ana[_mes(1)] == {"mes": _mes(1), "realizados": 1, "faltas": 1, "cancelados": 1}
    assert da_ana[_mes(11)]["faltas"] == 0
    assert do_bruno[_mes(1)] == {"mes": _mes(1), "realizados": 1, "faltas": 0, "cancelados": 0}
    assert do_bruno[_mes(11)]["faltas"] == 1
    assert do_bruno[_mes(0)]["realizados"] == 0


def test_carla_sem_atendimentos_ve_tudo_zerado(cliente, c, historico):
    """Psicóloga com acesso administrativo: o acesso não amplia o que ela vê aqui."""
    meses = _por_mes(cliente, c.carla, c.paciente).json()

    assert all((m["realizados"], m["faltas"], m["cancelados"]) == (0, 0, 0) for m in meses)


def test_administrador_recebe_403(cliente, c, historico):
    resposta = _por_mes(cliente, c.admin, c.paciente)

    assert resposta.status_code == 403
    assert resposta.json() == {
        "detalhe": "Os atendimentos por mês são vistos só pela secretária e pelo psicólogo."
    }


def test_paciente_inexistente_da_404(cliente, c):
    resposta = cliente.get("/api/pacientes/00000000-0000-0000-0000-000000000000/atendimentos-por-mes",
                           headers=token_de(c.secretaria))

    assert resposta.status_code == 404


def test_atendimentos_por_mes_nao_le_tabela_clinica(cliente, conexao, c, historico, monkeypatch):
    """Só agendamento e paciente: nada de prontuário, sessão nem adendo."""
    import app.base.repositorio as base

    executados: list[str] = []
    original = base.RepositorioBase._buscar_varios

    def anotar(self, sql, parametros=()):
        executados.append(sql)
        return original(self, sql, parametros)

    monkeypatch.setattr(base.RepositorioBase, "_buscar_varios", anotar)

    assert _por_mes(cliente, c.secretaria, c.paciente).status_code == 200
    for sql in executados:
        for tabela in ("prontuario", "sessao", "sessao_adendo"):
            assert f" {tabela}" not in sql.lower()
