"""Schemas do login."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel

from app.modulos.usuarios.schemas import UsuarioResposta


class LoginPedido(BaseModel):
    # Sem checagem de formato: qualquer e-mail que não exista recebe a mesma
    # resposta de senha errada, para não revelar quem tem conta.
    email: str
    senha: str


class LoginResposta(BaseModel):
    token: str
    tipo: str = "Bearer"
    expira_em: datetime
    usuario: UsuarioResposta
