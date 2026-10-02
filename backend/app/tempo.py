"""Datas no fuso da clínica, compartilhadas pelos módulos.

O servidor pode estar em outro fuso. Toda regra que depende de "hoje" usa a
data no fuso configurado em FUSO_HORARIO, e toda data e hora recebida sem fuso
é lida nesse mesmo fuso.
"""

from __future__ import annotations

from datetime import date, datetime

from app import config as modulo_config


def hoje() -> date:
    """Data de hoje no fuso da clínica, e não no fuso do servidor."""
    return datetime.now(modulo_config.config.fuso).date()


def no_fuso_da_clinica(valor: datetime | None) -> datetime | None:
    """Data e hora sem fuso recebem o fuso da clínica. Com fuso, valem como vieram."""
    if valor is None or valor.tzinfo is not None:
        return valor
    return valor.replace(tzinfo=modulo_config.config.fuso)
