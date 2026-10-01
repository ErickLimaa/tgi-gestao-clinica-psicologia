"""Schemas do Pydantic da integração com o Google.

Nenhum deles expõe o refresh token, nem cifrado.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel

# D-E10-7: situação explícita, para o frontend só alertar em "falhou". Não ter
# o Google conectado é normal; uma falha pede atenção e reenvio.
SituacaoGoogle = Literal["sincronizado", "falhou", "sem_integracao"]


class SincronizacaoGoogle(BaseModel):
    """Campo ``google`` das respostas da agenda."""

    situacao: SituacaoGoogle
    motivo: str | None = None


class EstadoIntegracao(BaseModel):
    conectada: bool
    conectada_em: datetime | None
    pendentes: int


class UrlAutorizacao(BaseModel):
    url: str


class ConexaoConcluida(BaseModel):
    conectada: bool
    enviados: int
    falhas: int


class ResultadoSincronizacao(BaseModel):
    enviados: int
    falhas: int


class Desconexao(BaseModel):
    conectada: bool
    revogado_no_google: bool
    motivo: str | None = None
