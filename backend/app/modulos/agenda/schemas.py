"""Schemas do Pydantic do módulo de agenda.

Data e hora sem fuso são lidas no fuso da clínica. Com fuso, valem como
vieram. A regra vale para início, fim e para os filtros da listagem (D-E6-8).
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ValidationInfo, field_validator

from app import config as modulo_config
from app.modulos.integracoes.schemas import SincronizacaoGoogle

Modalidade = Literal["presencial", "online"]
Status = Literal["agendado", "confirmado", "realizado", "cancelado", "falta"]
OrigemCancelamento = Literal["paciente", "profissional"]
Frequencia = Literal["semanal", "quinzenal"]

MENSAGEM_FIM_ANTES_DO_INICIO = "O fim do atendimento deve ser depois do início."


def no_fuso_da_clinica(valor: datetime | None) -> datetime | None:
    """Data e hora sem fuso recebem o fuso da clínica."""
    if valor is None or valor.tzinfo is not None:
        return valor
    return valor.replace(tzinfo=modulo_config.config.fuso)


def _nao_pode_ser_nulo(valor, rotulo: str):
    if valor is None:
        raise ValueError(f"O campo {rotulo} não pode ficar vazio.")
    return valor


def _fim_depois_do_inicio(fim: datetime | None, inicio: datetime | None) -> datetime | None:
    if fim is not None and inicio is not None and fim <= inicio:
        raise ValueError(MENSAGEM_FIM_ANTES_DO_INICIO)
    return fim


class AgendamentoCriar(BaseModel):
    """Sem fim, ele é o início mais a duração da configuração do psicólogo."""

    paciente_id: UUID
    psicologo_id: UUID
    inicio: datetime
    fim: datetime | None = None
    modalidade: Modalidade

    @field_validator("inicio")
    @classmethod
    def _validar_inicio(cls, valor: datetime) -> datetime:
        return no_fuso_da_clinica(valor)

    @field_validator("fim")
    @classmethod
    def _validar_fim(cls, valor: datetime | None, info: ValidationInfo) -> datetime | None:
        return _fim_depois_do_inicio(no_fuso_da_clinica(valor), info.data.get("inicio"))


class SerieCriar(AgendamentoCriar):
    """Série semanal ou quinzenal, da data do início até a data final, inclusiva (V12)."""

    frequencia: Frequencia
    data_final: date


class AgendamentoAlterar(BaseModel):
    """Alteração parcial: só os campos enviados mudam.

    Se só o início vier, o fim acompanha, mantendo a duração atual. A
    comparação entre início e fim é refeita no serviço, depois de juntar os
    campos enviados com os valores atuais.
    """

    paciente_id: UUID | None = None
    psicologo_id: UUID | None = None
    inicio: datetime | None = None
    fim: datetime | None = None
    modalidade: Modalidade | None = None
    atualizado_em: datetime

    @field_validator("paciente_id")
    @classmethod
    def _validar_paciente(cls, valor: UUID | None) -> UUID:
        return _nao_pode_ser_nulo(valor, "paciente")

    @field_validator("psicologo_id")
    @classmethod
    def _validar_psicologo(cls, valor: UUID | None) -> UUID:
        return _nao_pode_ser_nulo(valor, "psicólogo")

    @field_validator("inicio")
    @classmethod
    def _validar_inicio(cls, valor: datetime | None) -> datetime:
        return no_fuso_da_clinica(_nao_pode_ser_nulo(valor, "início"))

    @field_validator("fim")
    @classmethod
    def _validar_fim(cls, valor: datetime | None, info: ValidationInfo) -> datetime:
        valor = no_fuso_da_clinica(_nao_pode_ser_nulo(valor, "fim"))
        return _fim_depois_do_inicio(valor, info.data.get("inicio"))

    @field_validator("modalidade")
    @classmethod
    def _validar_modalidade(cls, valor: str | None) -> str:
        return _nao_pode_ser_nulo(valor, "modalidade")


class CancelamentoCriar(BaseModel):
    origem: OrigemCancelamento


class AgendamentoResposta(BaseModel):
    id: UUID
    paciente_id: UUID
    psicologo_id: UUID
    inicio: datetime
    fim: datetime
    modalidade: Modalidade
    status: Status
    cancelado_em: datetime | None
    origem_cancelamento: OrigemCancelamento | None
    grupo_recorrencia_id: UUID | None
    criado_em: datetime
    atualizado_em: datetime
    # Resultado do envio ao Google (D-E10-7). Vem nas operações que mudam o
    # Google: criar, série, alterar e cancelar. Nas demais, null.
    google: SincronizacaoGoogle | None = None
