"""Schemas do Pydantic do módulo de agenda.

Data e hora sem fuso são lidas no fuso da clínica. Com fuso, valem como
vieram. A regra vale para início, fim e para os filtros da listagem (D-E6-8).
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, ValidationInfo, field_validator

from app.modulos.financeiro.schemas import valor_da_cobranca_valido
from app.modulos.integracoes.schemas import SincronizacaoGoogle
from app.tempo import no_fuso_da_clinica

Modalidade = Literal["presencial", "online"]
Status = Literal["agendado", "confirmado", "realizado", "cancelado", "falta"]
OrigemCancelamento = Literal["paciente", "profissional"]
Frequencia = Literal["semanal", "quinzenal"]

MENSAGEM_FIM_ANTES_DO_INICIO = "O fim do atendimento deve ser depois do início."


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


# --------------------------------------------------------------------------
# Transições com decisão de cobrança (Etapa 8)
# --------------------------------------------------------------------------

MENSAGEM_SEM_COBRANCA_PROFISSIONAL = (
    "O cancelamento pelo profissional nunca gera cobrança. Não envie cobrar, valor nem vencimento."
)


def _so_quando_cobrado(valor, info: ValidationInfo):
    """V1: valor e vencimento só fazem sentido quando o psicólogo decidiu cobrar."""
    if valor is not None and info.data.get("cobrar") is not True:
        raise ValueError("Valor e vencimento só podem ser enviados quando houver cobrança.")
    return valor


class RealizadoCriar(BaseModel):
    """D-E8-1: sem valor, vale o valor acordado do paciente. O vencimento é opcional."""

    valor: Decimal | None = None
    data_vencimento: date | None = None

    @field_validator("valor")
    @classmethod
    def _validar_valor(cls, valor: Decimal | None) -> Decimal | None:
        return valor_da_cobranca_valido(valor)


class FaltaCriar(BaseModel):
    """O psicólogo decide se cobra a falta. Sem cobrança, a decisão é definitiva (V1)."""

    # validate_default: sem o campo, a mensagem diz o que falta, apontando o campo
    cobrar: bool | None = Field(default=None, validate_default=True)
    valor: Decimal | None = None
    data_vencimento: date | None = None

    @field_validator("cobrar")
    @classmethod
    def _validar_cobrar(cls, valor: bool | None) -> bool:
        if valor is None:
            raise ValueError("Informe se a falta será cobrada.")
        return valor

    @field_validator("valor")
    @classmethod
    def _validar_valor(cls, valor: Decimal | None, info: ValidationInfo) -> Decimal | None:
        return _so_quando_cobrado(valor_da_cobranca_valido(valor), info)

    @field_validator("data_vencimento")
    @classmethod
    def _validar_vencimento(cls, valor: date | None, info: ValidationInfo) -> date | None:
        return _so_quando_cobrado(valor, info)


class CancelamentoCriar(BaseModel):
    """Pelo paciente, cobrar é obrigatório. Pelo profissional, nunca há cobrança."""

    origem: OrigemCancelamento
    # validate_default: o validador roda também quando o campo não vem, para
    # exigir a decisão no cancelamento pelo paciente.
    cobrar: bool | None = Field(default=None, validate_default=True)
    valor: Decimal | None = None
    data_vencimento: date | None = None

    @field_validator("cobrar")
    @classmethod
    def _validar_cobrar(cls, valor: bool | None, info: ValidationInfo) -> bool | None:
        origem = info.data.get("origem")
        if origem == "profissional" and valor is not None:
            raise ValueError(MENSAGEM_SEM_COBRANCA_PROFISSIONAL)
        if origem == "paciente" and valor is None:
            raise ValueError("Informe se o cancelamento pelo paciente será cobrado.")
        return valor

    @field_validator("valor")
    @classmethod
    def _validar_valor(cls, valor: Decimal | None, info: ValidationInfo) -> Decimal | None:
        if valor is not None and info.data.get("origem") == "profissional":
            raise ValueError(MENSAGEM_SEM_COBRANCA_PROFISSIONAL)
        return _so_quando_cobrado(valor_da_cobranca_valido(valor), info)

    @field_validator("data_vencimento")
    @classmethod
    def _validar_vencimento(cls, valor: date | None, info: ValidationInfo) -> date | None:
        if valor is not None and info.data.get("origem") == "profissional":
            raise ValueError(MENSAGEM_SEM_COBRANCA_PROFISSIONAL)
        return _so_quando_cobrado(valor, info)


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
    # Cobrança do agendamento, lida do banco em toda resposta. Null quer dizer
    # que não existe cobrança, nunca que a informação ficou de fora.
    cobranca_id: UUID | None
    # Resultado do envio ao Google (D-E10-7). Vem nas operações que mudam o
    # Google: criar, série, alterar e cancelar. Nas demais, null.
    google: SincronizacaoGoogle | None = None


class AgendamentoListado(AgendamentoResposta):
    """Item da listagem, com o nome do paciente para a tela da agenda (DF3-6).

    Só a listagem usa este schema. As outras respostas continuam sem nome.
    """

    paciente_nome_completo: str
    paciente_nome_social: str | None
    # Id da sessão do atendimento, só para o psicólogo do agendamento (F4). Para
    # os outros perfis, e quando não há sessão, vem nulo. Nunca conteúdo clínico.
    sessao_id: UUID | None


class IntervaloLivre(BaseModel):
    """Trecho livre da grade, no fuso da clínica (F3.1). O mesmo item da lista
    "horarios" da função horarios_livres da IA. Nunca leva dado de paciente."""

    inicio: datetime
    fim: datetime
