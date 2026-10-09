"""Schemas do Pydantic do módulo de pacientes e responsáveis legais.

As validações repetem as restrições do banco para devolver uma mensagem em
português, apontando o campo, antes de o banco recusar. Texto opcional vazio
vira None (regra 7), porque os CHECKs recusam texto em branco.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, ValidationInfo, field_validator

from app.modulos.pacientes.cpf import normalizar_cpf
from app.modulos.usuarios.schemas import normalizar_email
from app.tempo import hoje

Vinculo = Literal["mae", "pai", "tutor", "curador", "outro"]

# Limite do tipo numeric(10,2) da coluna. Não é regra de negócio: sem esta
# checagem, o banco arredondaria casas a mais em silêncio ou recusaria um
# número grande com erro inesperado.
VALOR_MAXIMO = Decimal("99999999.99")
CENTAVO = Decimal("0.01")

MENSAGEM_CONTATO_EMERGENCIA = (
    "Informe o nome e o telefone do contato de emergência, ou nenhum dos dois."
)


# --------------------------------------------------------------------------
# Normalizações
# --------------------------------------------------------------------------


def _obrigatorio(valor: str | None, mensagem: str) -> str:
    if valor is None or not valor.strip():
        raise ValueError(mensagem)
    return valor.strip()


def _opcional(valor: str | None) -> str | None:
    if valor is None:
        return None
    return valor.strip() or None


def _email(valor: str | None) -> str | None:
    """E-mail em minúsculas (regra 8).

    Atenção: diferente de usuario, a tabela paciente NÃO tem CHECK de
    minúsculas. Para o paciente, a regra é garantida só aqui, pelo backend.
    """
    valor = _opcional(valor)
    return normalizar_email(valor) if valor is not None else None


def _data_nascimento(valor: date) -> date:
    if valor > hoje():
        raise ValueError("A data de nascimento não pode estar no futuro.")
    return valor


def _valor_sessao(valor: Decimal | None) -> Decimal | None:
    if valor is None:
        return None
    if valor < 0:
        raise ValueError("O valor da sessão não pode ser negativo.")
    if valor != valor.quantize(CENTAVO):
        raise ValueError("O valor da sessão pode ter no máximo 2 casas decimais.")
    if valor > VALOR_MAXIMO:
        raise ValueError("O valor da sessão pode ser no máximo 99.999.999,99.")
    return valor


def _nao_pode_ser_nulo(valor, rotulo: str):
    if valor is None:
        raise ValueError(f"O campo {rotulo} não pode ficar vazio.")
    return valor


def contato_emergencia_coerente(nome: str | None, telefone: str | None) -> bool:
    """Nome e telefone de emergência vão juntos, ou nenhum dos dois."""
    return (nome is None) == (telefone is None)


# --------------------------------------------------------------------------
# Responsável legal
# --------------------------------------------------------------------------


class AtendimentosDoMes(BaseModel):
    """Contagem de um mês no detalhe do paciente (F8, DF8-13). Mês como "2026-10"."""

    mes: str
    realizados: int
    faltas: int
    cancelados: int


class ResponsavelCriar(BaseModel):
    nome: str
    cpf: str | None = None
    telefone: str
    vinculo: Vinculo
    autorizacao_atendimento_em: date | None = None

    @field_validator("nome")
    @classmethod
    def _validar_nome(cls, valor: str) -> str:
        return _obrigatorio(valor, "Informe o nome do responsável.")

    @field_validator("cpf")
    @classmethod
    def _validar_cpf(cls, valor: str | None) -> str | None:
        return normalizar_cpf(valor)

    @field_validator("telefone")
    @classmethod
    def _validar_telefone(cls, valor: str) -> str:
        return _obrigatorio(valor, "Informe o telefone do responsável.")


class ResponsavelAlterar(BaseModel):
    """Alteração parcial: só os campos enviados mudam."""

    nome: str | None = None
    cpf: str | None = None
    telefone: str | None = None
    vinculo: Vinculo | None = None
    autorizacao_atendimento_em: date | None = None
    atualizado_em: datetime

    @field_validator("nome")
    @classmethod
    def _validar_nome(cls, valor: str | None) -> str:
        return _obrigatorio(_nao_pode_ser_nulo(valor, "nome"), "Informe o nome do responsável.")

    @field_validator("cpf")
    @classmethod
    def _validar_cpf(cls, valor: str | None) -> str | None:
        return normalizar_cpf(valor)

    @field_validator("telefone")
    @classmethod
    def _validar_telefone(cls, valor: str | None) -> str:
        return _obrigatorio(
            _nao_pode_ser_nulo(valor, "telefone"), "Informe o telefone do responsável."
        )

    @field_validator("vinculo")
    @classmethod
    def _validar_vinculo(cls, valor: str | None) -> str:
        return _nao_pode_ser_nulo(valor, "vínculo")


class ResponsavelResposta(BaseModel):
    id: UUID
    paciente_id: UUID
    nome: str
    cpf: str | None
    telefone: str
    vinculo: Vinculo
    autorizacao_atendimento_em: date | None
    criado_em: datetime
    atualizado_em: datetime


# --------------------------------------------------------------------------
# Paciente
# --------------------------------------------------------------------------


class PacienteCriar(BaseModel):
    """Paciente e, quando houver, os responsáveis, gravados na mesma transação.

    Menor de 18 anos precisa de pelo menos um responsável (D-E5-1). Essa
    checagem é do serviço, porque depende da data de hoje no fuso da clínica.
    """

    nome_completo: str
    nome_social: str | None = None
    data_nascimento: date
    cpf: str | None = None
    telefone: str
    email: str | None = None
    contato_emergencia_nome: str | None = None
    # validate_default: a checagem do par roda mesmo quando o telefone não vem
    contato_emergencia_telefone: str | None = Field(default=None, validate_default=True)
    valor_sessao_acordado: Decimal | None = None
    responsaveis: list[ResponsavelCriar] = []

    @field_validator("nome_completo")
    @classmethod
    def _validar_nome(cls, valor: str) -> str:
        return _obrigatorio(valor, "Informe o nome completo.")

    @field_validator("nome_social", "contato_emergencia_nome")
    @classmethod
    def _validar_opcional(cls, valor: str | None) -> str | None:
        return _opcional(valor)

    @field_validator("data_nascimento")
    @classmethod
    def _validar_data(cls, valor: date) -> date:
        return _data_nascimento(valor)

    @field_validator("cpf")
    @classmethod
    def _validar_cpf(cls, valor: str | None) -> str | None:
        return normalizar_cpf(valor)

    @field_validator("telefone")
    @classmethod
    def _validar_telefone(cls, valor: str) -> str:
        return _obrigatorio(valor, "Informe o telefone.")

    @field_validator("email")
    @classmethod
    def _validar_email(cls, valor: str | None) -> str | None:
        return _email(valor)

    @field_validator("contato_emergencia_telefone")
    @classmethod
    def _validar_contato(cls, valor: str | None, info: ValidationInfo) -> str | None:
        valor = _opcional(valor)
        if "contato_emergencia_nome" in info.data and not contato_emergencia_coerente(
            info.data["contato_emergencia_nome"], valor
        ):
            raise ValueError(MENSAGEM_CONTATO_EMERGENCIA)
        return valor

    @field_validator("valor_sessao_acordado")
    @classmethod
    def _validar_valor(cls, valor: Decimal | None) -> Decimal | None:
        return _valor_sessao(valor)


class PacienteAlterar(BaseModel):
    """Alteração parcial dos dados cadastrais. Responsáveis têm rotas próprias.

    A coerência do contato de emergência é conferida no serviço, depois de
    juntar os campos enviados com os valores atuais.
    """

    nome_completo: str | None = None
    nome_social: str | None = None
    data_nascimento: date | None = None
    cpf: str | None = None
    telefone: str | None = None
    email: str | None = None
    contato_emergencia_nome: str | None = None
    contato_emergencia_telefone: str | None = None
    valor_sessao_acordado: Decimal | None = None
    atualizado_em: datetime

    @field_validator("nome_completo")
    @classmethod
    def _validar_nome(cls, valor: str | None) -> str:
        return _obrigatorio(_nao_pode_ser_nulo(valor, "nome completo"), "Informe o nome completo.")

    @field_validator("nome_social", "contato_emergencia_nome", "contato_emergencia_telefone")
    @classmethod
    def _validar_opcional(cls, valor: str | None) -> str | None:
        return _opcional(valor)

    @field_validator("data_nascimento")
    @classmethod
    def _validar_data(cls, valor: date | None) -> date:
        return _data_nascimento(_nao_pode_ser_nulo(valor, "data de nascimento"))

    @field_validator("cpf")
    @classmethod
    def _validar_cpf(cls, valor: str | None) -> str | None:
        return normalizar_cpf(valor)

    @field_validator("telefone")
    @classmethod
    def _validar_telefone(cls, valor: str | None) -> str:
        return _obrigatorio(_nao_pode_ser_nulo(valor, "telefone"), "Informe o telefone.")

    @field_validator("email")
    @classmethod
    def _validar_email(cls, valor: str | None) -> str | None:
        return _email(valor)

    @field_validator("valor_sessao_acordado")
    @classmethod
    def _validar_valor(cls, valor: Decimal | None) -> Decimal | None:
        return _valor_sessao(valor)


class PacienteResposta(BaseModel):
    id: UUID
    nome_completo: str
    nome_social: str | None
    data_nascimento: date
    cpf: str | None
    telefone: str
    email: str | None
    contato_emergencia_nome: str | None
    contato_emergencia_telefone: str | None
    valor_sessao_acordado: Decimal | None
    ativo: bool
    inativado_em: datetime | None
    criado_em: datetime
    atualizado_em: datetime


class PacienteDetalhe(PacienteResposta):
    responsaveis: list[ResponsavelResposta]
