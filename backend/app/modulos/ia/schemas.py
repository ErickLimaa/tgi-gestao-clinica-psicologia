"""Schemas do Pydantic do assistente de IA."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, ValidationInfo, field_validator

from app.modulos.agenda.schemas import (
    MENSAGEM_FIM_ANTES_DO_INICIO,
    AgendamentoResposta,
    CancelamentoCriar,
    Modalidade,
)
from app.tempo import no_fuso_da_clinica

# Regra H da Etapa 11: a pergunta tem no máximo 500 caracteres, por causa do
# limite de tokens por minuto do plano gratuito do Groq.
TAMANHO_MAXIMO_PERGUNTA = 500

MARCADOR = re.compile(r"^P[1-9][0-9]{0,2}$")

Resultado = Literal[
    "pendente", "respondido", "aprovado", "aprovado_com_edicao", "descartado",
    "fora_escopo", "erro",
]


class PerguntaCriar(BaseModel):
    """Uma pergunta, sem histórico (D-E11-4). O paciente vem só como marcador, como @P1,
    e o mapa diz a qual paciente cada marcador se refere."""

    texto: str
    mencoes: dict[str, UUID] = Field(default_factory=dict)

    @field_validator("texto")
    @classmethod
    def _validar_texto(cls, valor: str) -> str:
        valor = valor.strip()
        if not valor:
            raise ValueError("Escreva a pergunta.")
        if len(valor) > TAMANHO_MAXIMO_PERGUNTA:
            raise ValueError(
                f"A pergunta pode ter no máximo {TAMANHO_MAXIMO_PERGUNTA} caracteres."
            )
        return valor

    @field_validator("mencoes")
    @classmethod
    def _validar_mencoes(cls, valor: dict[str, UUID]) -> dict[str, UUID]:
        normalizado = {}
        for marcador, paciente_id in valor.items():
            marcador = marcador.strip().lstrip("@").upper()
            if not MARCADOR.match(marcador):
                raise ValueError("Menção inválida. Use marcadores como P1, P2 e assim por diante.")
            normalizado[marcador] = paciente_id
        return normalizado


class Sugestao(BaseModel):
    tipo: Literal["agendamento", "cancelamento"]
    # Com o nome do paciente: vai só para a tela, nunca para o modelo
    proposta: dict
    token: str
    expira_em: datetime


class RespostaPergunta(BaseModel):
    interacao_id: UUID
    resultado: Resultado
    # A função chamada, a mesma gravada em funcao_chamada, ou null (F7).
    funcao: str | None = None
    # Com menção, nas funções que não filtram por paciente (F7): o resultado é de
    # todos os atendimentos. Só para a tela, nunca para o modelo.
    aviso: str | None = None
    texto: str
    # Resultado da função para a tela, que pode ter nomes. Null sem função.
    dados: dict | None = None
    sugestao: Sugestao | None = None


class AprovacaoAgendamento(BaseModel):
    """Os dados finais do agendamento. Iguais à proposta, aprovado; diferentes,
    aprovado com edição. O psicólogo é sempre quem aprova."""

    tipo: Literal["agendamento"]
    token: str
    paciente_id: UUID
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
        valor = no_fuso_da_clinica(valor)
        inicio = info.data.get("inicio")
        if valor is not None and inicio is not None and valor <= inicio:
            raise ValueError(MENSAGEM_FIM_ANTES_DO_INICIO)
        return valor


class AprovacaoCancelamento(CancelamentoCriar):
    """Origem e cobrança são decisão do psicólogo, com as mesmas regras do formulário
    (V1 e Etapa 8). A IA nunca decide cobrança."""

    tipo: Literal["cancelamento"]
    token: str
    agendamento_id: UUID


# Valores do discriminador. O Pydantic põe o tipo escolhido no caminho do erro
# (cancelamento.cobrar); o tratador de erros de app/main.py tira esse prefixo
# nesta rota, para o campo sair só com o nome, como no resto do sistema.
TIPOS_DE_APROVACAO = ("agendamento", "cancelamento")

Aprovacao = Annotated[
    AprovacaoAgendamento | AprovacaoCancelamento, Field(discriminator="tipo")
]


class RespostaAprovacao(BaseModel):
    interacao_id: UUID
    resultado: Resultado
    agendamento: AgendamentoResposta


class RespostaDescarte(BaseModel):
    interacao_id: UUID
    resultado: Resultado
