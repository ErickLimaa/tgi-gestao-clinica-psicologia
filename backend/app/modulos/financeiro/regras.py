"""Regras de cobrança que não dependem do banco.

Funções puras, usadas pela agenda e pelo financeiro, para que a regra fique num
lugar só. A agenda importa este arquivo e o RepositorioCobranca, nunca o
ServicoFinanceiro. Este arquivo não importa nada da agenda, e assim não há
import circular.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal

from app.base.repositorio import Linha
from app.erros import RegraViolada

MENSAGEM_SEM_VALOR = (
    "Informe o valor da cobrança. Este paciente não tem valor de sessão acordado."
)


def em_reais(valor: Decimal) -> str:
    """1234.5 vira "R$ 1.234,50", para as mensagens ao usuário."""
    texto = f"{valor:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")
    return f"R$ {texto}"


def valor_da_cobranca(informado: Decimal | None, acordado: Decimal | None) -> Decimal:
    """D-E8-1: o valor informado na requisição, senão o valor acordado do paciente.

    Sem nenhum dos dois, recusa com 422, pedindo o valor.
    """
    if informado is not None:
        return informado
    if acordado is not None:
        return acordado
    raise RegraViolada(
        MENSAGEM_SEM_VALOR, {"erros": [{"campo": "valor", "mensagem": MENSAGEM_SEM_VALOR}]}
    )


def cancelamento_tardio(inicio: datetime, agora: datetime, antecedencia_horas: int) -> bool:
    """Tardio quando faltam menos de `antecedencia_horas` até o início, contando de agora."""
    return inicio - agora < timedelta(hours=antecedencia_horas)


def sugerir_cobranca(
    configuracao: Linha | None,
    inicio: datetime,
    agora: datetime,
    valor_acordado: Decimal | None,
) -> dict:
    """D-E8-3: sugestão para a tela deixar a decisão pré-marcada. Nunca decide nada.

    Sem configuração de atendimento, sugere não cobrar, e os campos da
    configuração vêm nulos.
    """
    if configuracao is None:
        return {
            "valor_sugerido": valor_acordado,
            "cobra_falta": None,
            "cobra_cancelamento_tardio": None,
            "antecedencia_cancelamento_horas": None,
            "falta": {"cobrar": False},
            "cancelamento_pelo_paciente": {"tardio": None, "cobrar": False},
        }

    antecedencia = configuracao["antecedencia_cancelamento_horas"]
    tardio = cancelamento_tardio(inicio, agora, antecedencia)
    return {
        "valor_sugerido": valor_acordado,
        "cobra_falta": configuracao["cobra_falta"],
        "cobra_cancelamento_tardio": configuracao["cobra_cancelamento_tardio"],
        "antecedencia_cancelamento_horas": antecedencia,
        "falta": {"cobrar": configuracao["cobra_falta"]},
        "cancelamento_pelo_paciente": {
            "tardio": tardio,
            "cobrar": tardio and configuracao["cobra_cancelamento_tardio"],
        },
    }
