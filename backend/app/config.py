"""Configuração do backend, lida de variáveis de ambiente.

Nenhuma biblioteca externa é usada aqui: apenas a biblioteca padrão do Python.
A leitura de arquivo .env será decidida na Etapa 2, junto com o banco.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

AMBIENTES_VALIDOS = ("desenvolvimento", "producao")

PADROES = {
    "AMBIENTE": "desenvolvimento",
    "FUSO_HORARIO": "America/Sao_Paulo",
    "CORS_ORIGENS": "http://localhost:5173",
}


@dataclass(frozen=True)
class Config:
    """Valores de configuração já validados."""

    ambiente: str
    fuso_horario: str
    cors_origens: tuple[str, ...]

    @property
    def em_desenvolvimento(self) -> bool:
        return self.ambiente == "desenvolvimento"

    @property
    def fuso(self) -> ZoneInfo:
        """Fuso horário da clínica, usado nos cálculos de agenda."""
        return ZoneInfo(self.fuso_horario)


def _texto(variaveis: dict[str, str], nome: str) -> str:
    valor = variaveis.get(nome, PADROES[nome]).strip()
    return valor or PADROES[nome]


def carregar(variaveis: dict[str, str] | None = None) -> Config:
    """Lê e valida a configuração.

    Recebe um dicionário de variáveis para facilitar os testes. Sem argumento,
    usa as variáveis de ambiente do processo.
    """
    variaveis = dict(os.environ) if variaveis is None else variaveis

    ambiente = _texto(variaveis, "AMBIENTE")
    if ambiente not in AMBIENTES_VALIDOS:
        raise ValueError(
            f"AMBIENTE inválido: {ambiente!r}. Use um destes: {', '.join(AMBIENTES_VALIDOS)}."
        )

    fuso_horario = _texto(variaveis, "FUSO_HORARIO")
    try:
        ZoneInfo(fuso_horario)
    except (ZoneInfoNotFoundError, ValueError) as erro:
        raise ValueError(f"FUSO_HORARIO inválido: {fuso_horario!r}.") from erro

    origens = tuple(
        parte.strip() for parte in _texto(variaveis, "CORS_ORIGENS").split(",") if parte.strip()
    )
    if not origens:
        raise ValueError("CORS_ORIGENS não pode ficar vazio.")

    return Config(ambiente=ambiente, fuso_horario=fuso_horario, cors_origens=origens)


config = carregar()
