"""Testes das correções da 0.25.0 no assistente de IA.

- Texto da segunda chamada: limpo e, se não servir, trocado pelo texto fixo do
  backend, com o motivo no log e sem o texto do modelo. O quadro não muda.
- Pergunta sem período: o backend usa este mês, ou os próximos 7 dias em
  horarios_livres, e o período padrão vai ao modelo e à tela.

A busca pelo nome social está em test_pacientes.py. O Groq é sempre o simulado.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest

from app.modulos.ia.funcoes import (
    DESCRICAO_DAS_FUNCOES,
    PERIODO_PADRAO,
    REGRA_PERIODO_PADRAO,
)
from app.modulos.ia.resposta import (
    FRASES_DE_ERRO,
    LIMITE_CARACTERES,
    LIMITE_TOKENS_SEGUNDA_CHAMADA,
    TEXTO_CONFIRA_O_QUADRO,
    limpar,
    motivo_da_troca,
)
from app.tempo import hoje, periodos_de_referencia
from tests.test_agenda import c, gravar  # noqa: F401  (c é fixture)
from tests.test_ia import (  # noqa: F401  (groq e ia_ligada são fixtures)
    chama,
    gravar_atendimento,
    groq,
    ia_ligada,
    interacoes,
    perguntar,
    perguntar_ok,
    texto,
)
from tests.test_usuarios import cliente, token_de  # noqa: F401  (cliente é fixture)

FUSO = ZoneInfo("America/Sao_Paulo")

# O texto do teste real, com as dezenas de linhas só com reticências
TEXTO_DO_TESTE_REAL = (
    "...\n" * 40
    + "The...\n"
    + "Desculpe, parece que houve um erro. Vou tentar novamente.Ela participou de 7 sessões."
)


def texto_com_fim(conteudo, finish_reason="stop", *, entrada=150, saida=30):
    """A segunda resposta do modelo, com o finish_reason escolhido."""
    def responder(requisicao):
        return httpx.Response(200, json={
            "choices": [{"index": 0, "finish_reason": finish_reason,
                         "message": {"role": "assistant", "content": conteudo}}],
            "usage": {"prompt_tokens": entrada, "completion_tokens": saida},
        })
    return responder


def _periodo_padrao(nome: str) -> dict:
    de, ate = periodos_de_referencia(hoje())[nome]
    return {"de": de.isoformat(), "ate": ate.isoformat(), "padrao": nome}


# --------------------------------------------------------------------------
# Limpeza e motivo da troca (funções puras)
# --------------------------------------------------------------------------


def test_limpar_tira_linhas_vazias_e_so_com_reticencias():
    assert limpar("...\n\n  …  \n. . .\nForam 7 sessões.\n...\n") == "Foram 7 sessões."
    assert limpar("Foram 7.\nNo total, 9 agendados.") == "Foram 7.\nNo total, 9 agendados."
    # Reticências no meio de uma frase ficam
    assert limpar("Foram 7... e 2 faltas.") == "Foram 7... e 2 faltas."
    assert limpar(None) == ""
    assert limpar("...\n…\n   ") == ""


@pytest.mark.parametrize("conteudo, finish_reason, motivo", [
    ("", "stop", "vazia"),
    ("Foram 7 sessões.", "length", "cortada"),
    ("", "length", "vazia"),
    ("a" * (LIMITE_CARACTERES + 1), "stop", "longa"),
    ("Desculpe, parece que houve um erro.", "stop", "frase_de_erro"),
    ("OCORREU UM ERRO ao calcular.", "stop", "frase_de_erro"),
    ("Vou tentar novamente. Foram 7.", "stop", "frase_de_erro"),
    ("Não consegui; vou tentar de novo.", "stop", "frase_de_erro"),
    ("Foram 7 sessões.", "stop", None),
    ("a" * LIMITE_CARACTERES, "stop", None),
    ("Foram 7 sessões.", None, None),
])
def test_motivo_da_troca(conteudo, finish_reason, motivo):
    assert motivo_da_troca(conteudo, finish_reason) == motivo


@pytest.mark.parametrize("valida", [
    "Não houve erro de cobrança: as 2 faltas foram cobradas.",
    "Erro nenhum: foram 7 sessões realizadas.",
    "Você teve 3 cancelamentos e pode tentar remarcar.",
])
def test_a_palavra_erro_sozinha_nao_troca_a_resposta(valida):
    assert motivo_da_troca(valida, "stop") is None


def test_frases_de_erro_sao_frases_e_nunca_a_palavra_erro_sozinha():
    assert "erro" not in FRASES_DE_ERRO
    assert all(" " in frase for frase in FRASES_DE_ERRO)


# --------------------------------------------------------------------------
# Texto da segunda chamada, pela API
# --------------------------------------------------------------------------

_JANEIRO = {"de": "2026-01-01", "ate": "2026-01-31"}


@pytest.mark.parametrize("conteudo, finish_reason, motivo", [
    (TEXTO_DO_TESTE_REAL, "stop", "frase_de_erro"),
    ("...\n" * 30, "stop", "vazia"),
    ("…\n\n…", "stop", "vazia"),
    ("", "stop", "vazia"),
    (None, "stop", "vazia"),
    ("Foram 7 sessões. " * 40, "stop", "longa"),
    ("Ela participou de", "length", "cortada"),
    # O limite atingido só no raciocínio: o content vem vazio (conferido no Groq real)
    (None, "length", "vazia"),
], ids=["teste_real", "so_reticencias", "reticencia_unicode", "vazia", "nula", "longa",
        "cortada", "limite_no_raciocinio"])
def test_resposta_que_nao_serve_vira_o_texto_fixo(cliente, conexao, groq, c, caplog,
                                                  conteudo, finish_reason, motivo):
    caplog.set_level(logging.WARNING)
    groq.programar(chama("resumo_atendimentos", **_JANEIRO),
                   texto_com_fim(conteudo, finish_reason))

    resposta = perguntar_ok(cliente, c.ana, "Quantos atendimentos tive em janeiro?")

    assert resposta["texto"] == TEXTO_CONFIRA_O_QUADRO
    # O quadro continua igual, e a interação é respondida, e não erro
    assert resposta["funcao"] == "resumo_atendimentos"
    assert resposta["dados"]["periodo"] == {**_JANEIRO, "padrao": None}
    assert resposta["dados"]["total"] == 0
    [linha] = interacoes(conexao)
    assert (linha["resultado"], linha["funcao_chamada"]) == ("respondido", "resumo_atendimentos")
    # O log tem só o motivo, nunca o texto do modelo
    [registro] = [r for r in caplog.records if "trocada pelo texto fixo" in r.getMessage()]
    assert registro.levelno == logging.WARNING
    assert registro.getMessage() == (
        f"Resposta do assistente trocada pelo texto fixo: motivo={motivo}"
    )
    for trecho in ("Desculpe", "sessões", "participou", "The..."):
        assert trecho not in caplog.text


def test_resposta_normal_fica_como_veio(cliente, groq, c, caplog):
    caplog.set_level(logging.WARNING)
    groq.programar(chama("resumo_atendimentos", **_JANEIRO),
                   texto_com_fim("  Ela participou de 7 sessões em janeiro.\n...\n"))

    resposta = perguntar_ok(cliente, c.ana, "Quantas sessões em janeiro?")

    assert resposta["texto"] == "Ela participou de 7 sessões em janeiro."
    assert "trocada pelo texto fixo" not in caplog.text


def test_sugestao_tambem_recebe_o_texto_fixo(cliente, groq, c):
    """A proposta não depende do texto: a sugestão continua pendente, com o cartão."""
    inicio = datetime.combine(hoje() + timedelta(days=7), time(9), tzinfo=FUSO)
    groq.programar(
        chama("sugerir_agendamento", paciente="P1", inicio=inicio.strftime("%Y-%m-%dT%H:%M"),
              modalidade="presencial"),
        texto_com_fim("Desculpe, houve um erro."),
    )

    resposta = perguntar_ok(cliente, c.ana, "Agende @P1 semana que vem às 9h",
                            {"P1": str(c.paciente["id"])})

    assert resposta["texto"] == TEXTO_CONFIRA_O_QUADRO
    assert resposta["resultado"] == "pendente"
    assert resposta["sugestao"]["proposta"]["paciente_id"] == str(c.paciente["id"])


def test_limite_de_tokens_so_na_segunda_chamada(cliente, groq, c):
    groq.programar(chama("cobrancas_pendentes"), texto())

    perguntar_ok(cliente, c.ana)

    primeira, segunda = groq.corpos()
    assert "max_completion_tokens" not in primeira
    assert segunda["max_completion_tokens"] == LIMITE_TOKENS_SEGUNDA_CHAMADA == 1024


def test_funcao_na_segunda_chamada_continua_erro(cliente, conexao, groq, c):
    groq.programar(chama("cobrancas_pendentes"), chama("cobrancas_pendentes"))

    resposta = perguntar(cliente, c.ana)

    assert resposta.status_code == 503
    assert interacoes(conexao)[0]["resultado"] == "erro"


# --------------------------------------------------------------------------
# Pergunta sem período
# --------------------------------------------------------------------------


@pytest.mark.parametrize("funcao", ["resumo_atendimentos", "resumo_financeiro",
                                    "faltas_no_periodo", "horarios_livres"])
def test_de_e_ate_sao_opcionais_e_aceitam_null(funcao):
    [descricao] = [f["function"] for f in DESCRICAO_DAS_FUNCOES if f["function"]["name"] == funcao]
    parametros = descricao["parameters"]
    assert "de" not in parametros["required"]
    assert "ate" not in parametros["required"]
    assert parametros["properties"]["de"]["type"] == ["string", "null"]
    assert parametros["properties"]["ate"]["type"] == ["string", "null"]


def test_periodo_padrao_de_cada_funcao():
    assert PERIODO_PADRAO == {
        "resumo_atendimentos": "este mês",
        "resumo_financeiro": "este mês",
        "faltas_no_periodo": "este mês",
        "horarios_livres": "próximos 7 dias",
    }
    # cobrancas_pendentes não tem período e não muda
    [pendentes] = [f["function"] for f in DESCRICAO_DAS_FUNCOES
                   if f["function"]["name"] == "cobrancas_pendentes"]
    assert set(pendentes["parameters"]["properties"]) == {"paciente"}


def test_instrucao_tem_a_regra_do_periodo_padrao(cliente, groq, c):
    groq.programar(texto())

    perguntar_ok(cliente, c.ana)

    instrucao = groq.corpos()[0]["messages"][0]["content"]
    assert REGRA_PERIODO_PADRAO in instrucao
    inicio, fim = periodos_de_referencia(hoje())["próximos 7 dias"]
    assert f"- próximos 7 dias: de {inicio.isoformat()} a {fim.isoformat()}" in instrucao


@pytest.mark.parametrize("funcao", ["resumo_atendimentos", "resumo_financeiro",
                                    "faltas_no_periodo", "horarios_livres"])
@pytest.mark.parametrize("argumentos", [{}, {"de": None, "ate": None}, {"de": "", "ate": " "}],
                         ids=["ausentes", "null", "vazios"])
def test_sem_periodo_usa_o_padrao_e_avisa_o_modelo_e_a_tela(cliente, groq, c, funcao, argumentos):
    groq.programar(chama(funcao, **argumentos), texto("Neste mês, foram 2."))

    resposta = perguntar_ok(cliente, c.ana, "Quantas faltas tive?")

    esperado = _periodo_padrao(PERIODO_PADRAO[funcao])
    assert groq.resultado_enviado()["periodo"] == esperado
    assert resposta["dados"]["periodo"] == esperado
    assert resposta["resultado"] == "respondido"


def test_pergunta_real_de_faltas_sem_periodo_conta_este_mes(cliente, conexao, groq, c):
    """"@P1 teve quantas faltas?": antes, fora de escopo; agora, as faltas deste mês."""
    primeiro = periodos_de_referencia(hoje())["este mês"][0]
    gravar_atendimento(conexao, c.paciente, c.ana,
                       datetime.combine(primeiro, time(9), tzinfo=FUSO), status="falta")
    gravar_atendimento(conexao, c.paciente, c.ana,
                       datetime.combine(primeiro - timedelta(days=1), time(9), tzinfo=FUSO),
                       status="falta")
    groq.programar(chama("faltas_no_periodo", paciente="P1"),
                   texto("Neste mês, @P1 teve 1 falta."))

    resposta = perguntar_ok(cliente, c.ana, "@P1 teve quantas faltas?",
                            {"P1": str(c.paciente["id"])})

    assert resposta["dados"]["periodo"] == _periodo_padrao("este mês")
    assert resposta["dados"]["faltas"] == {"com_cobranca": 0, "sem_cobranca": 1}
    assert resposta["dados"]["paciente"]["id"] == str(c.paciente["id"])


def test_periodo_informado_nao_tem_padrao(cliente, groq, c):
    groq.programar(chama("faltas_no_periodo", **_JANEIRO), texto())

    resposta = perguntar_ok(cliente, c.ana)

    assert resposta["dados"]["periodo"] == {**_JANEIRO, "padrao": None}


@pytest.mark.parametrize("argumentos", [{"de": "2026-01-01"}, {"ate": "2026-01-31"},
                                        {"de": "2026-01-01", "ate": None}])
def test_so_uma_das_datas_continua_resposta_invalida(cliente, conexao, groq, c, argumentos):
    groq.programar(chama("resumo_atendimentos", **argumentos))

    resposta = perguntar(cliente, c.ana)

    assert resposta.status_code == 503
    assert interacoes(conexao)[0]["resultado"] == "erro"


def test_resultado_enviado_ao_modelo_e_json_com_o_padrao(cliente, groq, c):
    groq.programar(chama("horarios_livres"), texto())

    perguntar_ok(cliente, c.ana, "Quais horários livres eu tenho?")

    mensagem = groq.corpos()[-1]["messages"][-1]
    assert json.loads(mensagem["content"])["periodo"]["padrao"] == "próximos 7 dias"
