"""Schemas do Pydantic do módulo de usuários.

Nenhum schema de resposta tem senha_hash. A senha em texto só existe nos
schemas de entrada e nunca é devolvida.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, field_validator

from app.seguranca.senha import validar_forca

Perfil = Literal["psicologo", "secretaria", "administrador"]

TAMANHO_MAXIMO_EMAIL = 254


# --------------------------------------------------------------------------
# Normalizações usadas pelos schemas e pelo comando criar_admin
# --------------------------------------------------------------------------


def normalizar_nome(valor: str) -> str:
    valor = valor.strip()
    if not valor:
        raise ValueError("Informe o nome.")
    return valor


def normalizar_email(valor: str) -> str:
    """Tira espaços das pontas, passa para minúsculas e faz uma checagem simples."""
    valor = valor.strip().lower()
    if not valor:
        raise ValueError("Informe o e-mail.")
    if len(valor) > TAMANHO_MAXIMO_EMAIL:
        raise ValueError(f"O e-mail pode ter no máximo {TAMANHO_MAXIMO_EMAIL} caracteres.")
    partes = valor.split("@")
    if len(partes) != 2 or not partes[0] or not partes[1] or any(c.isspace() for c in valor):
        raise ValueError("Informe um e-mail válido, como nome@exemplo.com.")
    return valor


def normalizar_crp(valor: str | None) -> str | None:
    """CRP vazio vira None, porque o banco recusa texto vazio."""
    if valor is None:
        return None
    return valor.strip() or None


def _nao_pode_ser_nulo(valor, rotulo: str):
    if valor is None:
        raise ValueError(f"O campo {rotulo} não pode ficar vazio.")
    return valor


# --------------------------------------------------------------------------
# Entrada
# --------------------------------------------------------------------------


class UsuarioCriar(BaseModel):
    nome: str
    email: str
    senha: str
    perfil: Perfil
    acesso_administrativo: bool = False
    crp: str | None = None

    @field_validator("nome")
    @classmethod
    def _validar_nome(cls, valor: str) -> str:
        return normalizar_nome(valor)

    @field_validator("email")
    @classmethod
    def _validar_email(cls, valor: str) -> str:
        return normalizar_email(valor)

    @field_validator("senha")
    @classmethod
    def _validar_senha(cls, valor: str) -> str:
        return validar_forca(valor)

    @field_validator("crp")
    @classmethod
    def _validar_crp(cls, valor: str | None) -> str | None:
        return normalizar_crp(valor)


class UsuarioAlterar(BaseModel):
    """Alteração parcial: só os campos enviados mudam.

    O atualizado_em é obrigatório e deve ser o último valor lido. Se alguém
    tiver alterado o usuário nesse meio tempo, a resposta é 409.
    """

    nome: str | None = None
    email: str | None = None
    perfil: Perfil | None = None
    crp: str | None = None
    acesso_administrativo: bool | None = None
    atualizado_em: datetime

    @field_validator("nome")
    @classmethod
    def _validar_nome(cls, valor: str | None) -> str:
        return normalizar_nome(_nao_pode_ser_nulo(valor, "nome"))

    @field_validator("email")
    @classmethod
    def _validar_email(cls, valor: str | None) -> str:
        return normalizar_email(_nao_pode_ser_nulo(valor, "e-mail"))

    @field_validator("perfil")
    @classmethod
    def _validar_perfil(cls, valor: str | None) -> str:
        return _nao_pode_ser_nulo(valor, "perfil")

    @field_validator("acesso_administrativo")
    @classmethod
    def _validar_acesso(cls, valor: bool | None) -> bool:
        return _nao_pode_ser_nulo(valor, "acesso administrativo")

    @field_validator("crp")
    @classmethod
    def _validar_crp(cls, valor: str | None) -> str | None:
        return normalizar_crp(valor)


class TrocaDeSenha(BaseModel):
    # Opcional só no primeiro acesso, com a senha provisória (DF6-3): fora dele,
    # o serviço exige a senha atual.
    senha_atual: str | None = None
    senha_nova: str

    @field_validator("senha_nova")
    @classmethod
    def _validar_senha_nova(cls, valor: str) -> str:
        return validar_forca(valor)


class RedefinicaoDeSenha(BaseModel):
    senha_nova: str

    @field_validator("senha_nova")
    @classmethod
    def _validar_senha_nova(cls, valor: str) -> str:
        return validar_forca(valor)


# --------------------------------------------------------------------------
# Saída
# --------------------------------------------------------------------------


class UsuarioResposta(BaseModel):
    id: UUID
    nome: str
    email: str
    perfil: Perfil
    acesso_administrativo: bool
    crp: str | None
    ativo: bool
    # DF6-3: verdadeiro enquanto a pessoa não trocar a senha definida pelo
    # administrador. Nesse estado, só a troca da própria senha é aceita.
    senha_provisoria: bool
    criado_em: datetime
    atualizado_em: datetime


class PsicologoResumo(BaseModel):
    """Psicólogo ativo para o seletor da agenda (DF3-7): só id e nome."""

    id: UUID
    nome: str
