"""Schemas do Pydantic da consulta do log de auditoria.

Os valores aceitos em acao, entidade e origem saem das mesmas tuplas do
repositório, que repetem os CHECK do banco. Assim não existe uma segunda lista
para manter igual à primeira.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

from app.modulos.auditoria.repositorio import ACOES, ENTIDADES, ORIGENS

# Literal[tupla] equivale a Literal["a", "b", ...]
Acao = Literal[ACOES]
Entidade = Literal[ENTIDADES]
Origem = Literal[ORIGENS]

LIMITE_PADRAO = 50
LIMITE_MINIMO = 1
LIMITE_MAXIMO = 200


def limite_valido(valor: int) -> int:
    if not LIMITE_MINIMO <= valor <= LIMITE_MAXIMO:
        raise ValueError(
            f"Informe um limite entre {LIMITE_MINIMO} e {LIMITE_MAXIMO} linhas por página."
        )
    return valor


class UsuarioDoLog(BaseModel):
    """Quem fez a ação. Só nome e e-mail, nada além (D-E9-3)."""

    id: UUID
    nome: str
    email: str


class ItemLog(BaseModel):
    id: int
    ocorrido_em: datetime
    usuario: UsuarioDoLog | None
    acao: str
    entidade: str
    entidade_id: UUID | None
    origem: str
    ip: str | None


class PaginaLog(BaseModel):
    """Uma página do log. `proximo` é o antes_de da página seguinte, ou null no fim."""

    itens: list[ItemLog]
    proximo: int | None
