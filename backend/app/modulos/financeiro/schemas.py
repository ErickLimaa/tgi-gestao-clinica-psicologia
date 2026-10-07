"""Schemas do Pydantic do módulo financeiro.

Valores em dinheiro são Decimal, nunca float. As validações de valor repetem o
limite da coluna numeric(10,2): sem elas, o banco arredondaria casas a mais em
silêncio. A validação do valor da cobrança também é usada pela agenda, nos
corpos das transições que criam cobrança.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, field_validator, model_validator

from app.tempo import hoje

FormaPagamento = Literal["pix", "dinheiro", "cartao_debito", "cartao_credito", "transferencia"]
MotivoCancelamento = Literal[
    "isencao", "cancelamento_no_prazo", "cancelamento_pelo_profissional", "erro_lancamento", "outro"
]
Situacao = Literal["pendente", "parcial", "quitada", "cancelada"]

# Limite do tipo numeric(10,2) das colunas de valor
VALOR_MAXIMO = Decimal("99999999.99")
CENTAVO = Decimal("0.01")

MENSAGEM_VALOR_PAGAMENTO_FIXO = (
    "O valor do pagamento não pode ser alterado. Exclua o pagamento e registre de novo."
)


def _formato_do_valor(valor: Decimal, rotulo: str) -> Decimal:
    if valor != valor.quantize(CENTAVO):
        raise ValueError(f"O valor {rotulo} pode ter no máximo 2 casas decimais.")
    if valor > VALOR_MAXIMO:
        raise ValueError(f"O valor {rotulo} pode ser no máximo 99.999.999,99.")
    return valor


def valor_da_cobranca_valido(valor: Decimal | None) -> Decimal | None:
    """Zero é aceito: uma cobrança de valor zero sai como quitada."""
    if valor is None:
        return None
    if valor < 0:
        raise ValueError("O valor da cobrança não pode ser negativo.")
    return _formato_do_valor(valor, "da cobrança")


def valor_do_pagamento_valido(valor: Decimal) -> Decimal:
    if valor <= 0:
        raise ValueError("O valor do pagamento deve ser maior que zero.")
    return _formato_do_valor(valor, "do pagamento")


def data_de_pagamento_valida(valor: date | None) -> date | None:
    """D-E8-4: pagamento com data no futuro é recusado, no fuso da clínica."""
    if valor is not None and valor > hoje():
        raise ValueError("A data do pagamento não pode estar no futuro.")
    return valor


def _nao_pode_ser_nulo(valor, rotulo: str):
    if valor is None:
        raise ValueError(f"O campo {rotulo} não pode ficar vazio.")
    return valor


# --------------------------------------------------------------------------
# Entrada
# --------------------------------------------------------------------------


class CobrancaAlterar(BaseModel):
    """Alteração parcial. O valor é decisão do psicólogo; o vencimento, dos dois.

    Enviar data_vencimento nula tira o vencimento da cobrança.
    """

    valor: Decimal | None = None
    data_vencimento: date | None = None
    atualizado_em: datetime

    @field_validator("valor")
    @classmethod
    def _validar_valor(cls, valor: Decimal | None) -> Decimal:
        return valor_da_cobranca_valido(_nao_pode_ser_nulo(valor, "valor"))

    @model_validator(mode="after")
    def _algo_para_alterar(self) -> "CobrancaAlterar":
        if not {"valor", "data_vencimento"} & self.model_fields_set:
            raise ValueError("Informe o valor ou a data de vencimento a alterar.")
        return self


class CobrancaCancelar(BaseModel):
    motivo: MotivoCancelamento


class PagamentoCriar(BaseModel):
    valor: Decimal
    data_pagamento: date
    forma_pagamento: FormaPagamento

    @field_validator("valor")
    @classmethod
    def _validar_valor(cls, valor: Decimal) -> Decimal:
        return valor_do_pagamento_valido(valor)

    @field_validator("data_pagamento")
    @classmethod
    def _validar_data(cls, valor: date) -> date:
        return data_de_pagamento_valida(valor)


class PagamentoAlterar(BaseModel):
    """Só data e forma mudam (V3). Valor errado se corrige excluindo e lançando de novo."""

    valor: Decimal | None = None
    data_pagamento: date | None = None
    forma_pagamento: FormaPagamento | None = None
    atualizado_em: datetime

    @field_validator("valor", mode="before")
    @classmethod
    def _recusar_valor(cls, valor):
        raise ValueError(MENSAGEM_VALOR_PAGAMENTO_FIXO)

    @field_validator("data_pagamento")
    @classmethod
    def _validar_data(cls, valor: date | None) -> date:
        return data_de_pagamento_valida(_nao_pode_ser_nulo(valor, "data do pagamento"))

    @field_validator("forma_pagamento")
    @classmethod
    def _validar_forma(cls, valor: str | None) -> str:
        return _nao_pode_ser_nulo(valor, "forma de pagamento")

    @model_validator(mode="after")
    def _algo_para_alterar(self) -> "PagamentoAlterar":
        if not {"data_pagamento", "forma_pagamento"} & self.model_fields_set:
            raise ValueError("Informe a data ou a forma de pagamento a alterar.")
        return self


# --------------------------------------------------------------------------
# Saída
# --------------------------------------------------------------------------


class PessoaResumo(BaseModel):
    id: UUID
    nome: str


class PacienteResumo(PessoaResumo):
    """O nome é o completo; o social vem à parte, para o destaque da DF2-4 (F5)."""

    nome_social: str | None


class PagamentoResposta(BaseModel):
    id: UUID
    cobranca_id: UUID
    valor: Decimal
    data_pagamento: date
    forma_pagamento: FormaPagamento
    registrado_por: UUID
    criado_em: datetime
    atualizado_em: datetime


class CobrancaResposta(BaseModel):
    id: UUID
    agendamento_id: UUID
    atendimento_inicio: datetime
    status_agendamento: str
    paciente: PacienteResumo
    psicologo: PessoaResumo
    valor: Decimal
    total_pago: Decimal
    saldo: Decimal
    situacao: Situacao
    data_vencimento: date | None
    cancelada: bool
    motivo_cancelamento: MotivoCancelamento | None
    criado_em: datetime
    atualizado_em: datetime


class PagamentoDetalhado(PagamentoResposta):
    """Pagamento no detalhe da cobrança, com o nome de quem registrou (F5)."""

    registrado_por_nome: str | None


class CobrancaDetalhe(CobrancaResposta):
    pagamentos: list[PagamentoDetalhado]


class SugestaoFalta(BaseModel):
    cobrar: bool


class SugestaoCancelamento(BaseModel):
    tardio: bool | None
    cobrar: bool


class SugestaoResposta(BaseModel):
    """D-E8-3: só deixa a decisão pré-marcada na tela. Quem decide é o campo cobrar."""

    valor_sugerido: Decimal | None
    cobra_falta: bool | None
    cobra_cancelamento_tardio: bool | None
    antecedencia_cancelamento_horas: int | None
    falta: SugestaoFalta
    cancelamento_pelo_paciente: SugestaoCancelamento
