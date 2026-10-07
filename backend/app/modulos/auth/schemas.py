"""Schemas do login e da recuperação de senha."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, field_validator

from app.modulos.usuarios.schemas import UsuarioResposta
from app.seguranca.senha import validar_forca


class LoginPedido(BaseModel):
    # Sem checagem de formato: qualquer e-mail que não exista recebe a mesma
    # resposta de senha errada, para não revelar quem tem conta.
    email: str
    senha: str


class LoginResposta(BaseModel):
    """Resposta do login e da renovação (DF4-6)."""

    token: str
    tipo: str = "Bearer"
    expira_em: datetime
    # Duração do token a partir de agora, para o frontend não depender do relógio
    # do computador. Nunca passa do limite absoluto da sessão.
    validade_segundos: int
    usuario: UsuarioResposta


class PedidoRedefinicao(BaseModel):
    # Sem checagem de formato, como no login: qualquer texto recebe a mesma
    # resposta. Normalizado como no login, em minúsculas e sem espaços nas pontas.
    email: str

    @field_validator("email")
    @classmethod
    def _normalizar_email(cls, valor: str) -> str:
        return valor.strip().lower()


class Redefinicao(BaseModel):
    token: str
    senha_nova: str

    @field_validator("senha_nova")
    @classmethod
    def _validar_senha_nova(cls, valor: str) -> str:
        return validar_forca(valor)


class MensagemResposta(BaseModel):
    mensagem: str
