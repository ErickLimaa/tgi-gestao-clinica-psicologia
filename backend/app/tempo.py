"""Datas no fuso da clínica, compartilhadas pelos módulos.

O servidor pode estar em outro fuso. Toda regra que depende de "hoje" usa a
data no fuso configurado em FUSO_HORARIO.
"""

from __future__ import annotations

from datetime import date, datetime

from app import config as modulo_config


def hoje() -> date:
    """Data de hoje no fuso da clínica, e não no fuso do servidor."""
    return datetime.now(modulo_config.config.fuso).date()
