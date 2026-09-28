"""Schemas do Pydantic do módulo de configuração de atendimento e horários.

As validações repetem as restrições do banco para devolver uma mensagem em
português, apontando o campo, antes de o banco recusar.
"""

from __future__ import annotations

from datetime import datetime, time
from uuid import UUID

from pydantic import BaseModel, ValidationInfo, field_validator

# Maior valor que cabe numa coluna smallint. Não é regra de negócio: sem esta
# checagem, um número maior faria o banco recusar com erro de tipo, e o
# usuário receberia um erro inesperado em vez de uma mensagem clara.
MAXIMO_SMALLINT = 32767


def _validar_dia_semana(valor: int) -> int:
    if not 1 <= valor <= 7:
        raise ValueError("O dia da semana deve ser de 1 (segunda-feira) a 7 (domingo).")
    return valor


def _validar_hora(valor: time) -> time:
    # A coluna é time, sem fuso. Um horário com fuso não pode ser comparado
    # com os blocos gravados.
    if valor.tzinfo is not None:
        raise ValueError("Informe o horário sem fuso, como 08:00.")
    return valor


def _validar_fim_depois_do_inicio(hora_fim: time, hora_inicio: time | None) -> time:
    if hora_inicio is not None and hora_fim <= hora_inicio:
        raise ValueError("A hora final deve ser depois da hora inicial.")
    return hora_fim


def _nao_pode_ser_nulo(valor, rotulo: str):
    if valor is None:
        raise ValueError(f"O campo {rotulo} não pode ficar vazio.")
    return valor


# --------------------------------------------------------------------------
# Configuração de atendimento
# --------------------------------------------------------------------------


class ConfiguracaoSubstituir(BaseModel):
    """Substitui os quatro campos de uma vez.

    O atualizado_em é o último valor lido e serve ao controle otimista. Ele só
    pode faltar quando o psicólogo ainda não tem configuração, caso dos
    psicólogos criados antes da Etapa 4: aí o PUT cria a configuração.
    """

    duracao_sessao_minutos: int
    antecedencia_cancelamento_horas: int
    cobra_cancelamento_tardio: bool
    cobra_falta: bool
    atualizado_em: datetime | None = None

    @field_validator("duracao_sessao_minutos")
    @classmethod
    def _validar_duracao(cls, valor: int) -> int:
        if valor <= 0:
            raise ValueError("A duração da sessão deve ser maior que zero.")
        if valor > MAXIMO_SMALLINT:
            raise ValueError(f"A duração da sessão pode ter no máximo {MAXIMO_SMALLINT} minutos.")
        return valor

    @field_validator("antecedencia_cancelamento_horas")
    @classmethod
    def _validar_antecedencia(cls, valor: int) -> int:
        if valor < 0:
            raise ValueError("A antecedência para cancelamento não pode ser negativa.")
        if valor > MAXIMO_SMALLINT:
            raise ValueError(
                f"A antecedência para cancelamento pode ter no máximo {MAXIMO_SMALLINT} horas."
            )
        return valor


class ConfiguracaoResposta(BaseModel):
    id: UUID
    psicologo_id: UUID
    duracao_sessao_minutos: int
    antecedencia_cancelamento_horas: int
    cobra_cancelamento_tardio: bool
    cobra_falta: bool
    criado_em: datetime
    atualizado_em: datetime


# --------------------------------------------------------------------------
# Grade de horários
# --------------------------------------------------------------------------


class HorarioCriar(BaseModel):
    """Um bloco da grade semanal. Dia em ISO 8601: 1 = segunda, 7 = domingo."""

    dia_semana: int
    hora_inicio: time
    hora_fim: time

    @field_validator("dia_semana")
    @classmethod
    def _validar_dia(cls, valor: int) -> int:
        return _validar_dia_semana(valor)

    @field_validator("hora_inicio")
    @classmethod
    def _validar_inicio(cls, valor: time) -> time:
        return _validar_hora(valor)

    @field_validator("hora_fim")
    @classmethod
    def _validar_fim(cls, valor: time, info: ValidationInfo) -> time:
        return _validar_fim_depois_do_inicio(_validar_hora(valor), info.data.get("hora_inicio"))


class HorarioAlterar(BaseModel):
    """Alteração parcial: só os campos enviados mudam.

    A comparação entre início e fim é feita no serviço, depois de juntar os
    campos enviados com os valores atuais do bloco.
    """

    dia_semana: int | None = None
    hora_inicio: time | None = None
    hora_fim: time | None = None
    atualizado_em: datetime

    @field_validator("dia_semana")
    @classmethod
    def _validar_dia(cls, valor: int | None) -> int:
        return _validar_dia_semana(_nao_pode_ser_nulo(valor, "dia da semana"))

    @field_validator("hora_inicio")
    @classmethod
    def _validar_inicio(cls, valor: time | None) -> time:
        return _validar_hora(_nao_pode_ser_nulo(valor, "hora inicial"))

    @field_validator("hora_fim")
    @classmethod
    def _validar_fim(cls, valor: time | None, info: ValidationInfo) -> time:
        valor = _validar_hora(_nao_pode_ser_nulo(valor, "hora final"))
        return _validar_fim_depois_do_inicio(valor, info.data.get("hora_inicio"))


class HorarioResposta(BaseModel):
    id: UUID
    psicologo_id: UUID
    dia_semana: int
    hora_inicio: time
    hora_fim: time
    criado_em: datetime
    atualizado_em: datetime
