"""Datas no fuso da clínica, compartilhadas pelos módulos.

O servidor pode estar em outro fuso. Toda regra que depende de "hoje" usa a
data no fuso configurado em FUSO_HORARIO, e toda data e hora recebida sem fuso
é lida nesse mesmo fuso.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta

from app import config as modulo_config


def hoje() -> date:
    """Data de hoje no fuso da clínica, e não no fuso do servidor."""
    return datetime.now(modulo_config.config.fuso).date()


def periodos_de_referencia(dia: date) -> dict[str, tuple[date, date]]:
    """Os períodos de uso comum a partir de um dia, com início e fim incluídos.

    Função pura: quem chama passa o hoje() no fuso da clínica. A semana vai de
    segunda a domingo (ISO 8601). Usada pelo assistente de IA, que recebe os
    períodos já calculados para não variar entre uma pergunta e outra. Os
    próximos 7 dias vão de hoje até hoje mais 6, e são o período padrão de
    horarios_livres na pergunta sem período (0.25.0).
    """
    segunda = dia - timedelta(days=dia.isoweekday() - 1)
    primeiro_do_mes = dia.replace(day=1)
    proximo_mes = (primeiro_do_mes + timedelta(days=32)).replace(day=1)
    ultimo_do_mes_passado = primeiro_do_mes - timedelta(days=1)
    return {
        "hoje": (dia, dia),
        "esta semana": (segunda, segunda + timedelta(days=6)),
        "semana passada": (segunda - timedelta(days=7), segunda - timedelta(days=1)),
        "semana que vem": (segunda + timedelta(days=7), segunda + timedelta(days=13)),
        "este mês": (primeiro_do_mes, proximo_mes - timedelta(days=1)),
        "mês passado": (ultimo_do_mes_passado.replace(day=1), ultimo_do_mes_passado),
        "próximos 7 dias": (dia, dia + timedelta(days=6)),
    }


def no_fuso_da_clinica(valor: datetime | None) -> datetime | None:
    """Data e hora sem fuso recebem o fuso da clínica. Com fuso, valem como vieram."""
    if valor is None or valor.tzinfo is not None:
        return valor
    return valor.replace(tzinfo=modulo_config.config.fuso)
