"""Schemas do Pydantic do módulo clínico.

As entradas só limpam o texto: vazio ou só com espaços vira None (regra 7). A
cifragem é feita no ServicoClinico, antes de o texto chegar ao repositório.

As respostas com conteúdo só são montadas para o psicólogo responsável. As de
listagem não têm campo clínico nenhum.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, field_validator

SituacaoProntuario = Literal["em_acompanhamento", "encerrado"]
SituacaoSessao = Literal["rascunho", "finalizado"]
MotivoEncerramento = Literal["alta", "encaminhamento", "desistencia", "outro"]


def texto_clinico(valor: str | None) -> str | None:
    """Texto vazio ou só com espaços vira None. O conteúdo não é alterado."""
    if valor is None or not valor.strip():
        return None
    return valor


# --------------------------------------------------------------------------
# Entradas
# --------------------------------------------------------------------------


class ProntuarioAlterar(BaseModel):
    """Alteração parcial: só os campos enviados mudam."""

    demanda_inicial: str | None = None
    objetivos_trabalho: str | None = None
    atualizado_em: datetime

    @field_validator("demanda_inicial", "objetivos_trabalho")
    @classmethod
    def _limpar(cls, valor: str | None) -> str | None:
        return texto_clinico(valor)


class EncerramentoCriar(BaseModel):
    """Sem data, vale a data de hoje no fuso da clínica."""

    motivo: MotivoEncerramento
    data_encerramento: date | None = None
    observacoes: str | None = None

    @field_validator("observacoes")
    @classmethod
    def _limpar(cls, valor: str | None) -> str | None:
        return texto_clinico(valor)


class SessaoCriar(BaseModel):
    agendamento_id: UUID
    anotacoes_topicos: str | None = None
    registro_evolucao: str | None = None

    @field_validator("anotacoes_topicos", "registro_evolucao")
    @classmethod
    def _limpar(cls, valor: str | None) -> str | None:
        return texto_clinico(valor)


class SessaoAlterar(BaseModel):
    """Alteração parcial do rascunho: só os campos enviados mudam."""

    anotacoes_topicos: str | None = None
    registro_evolucao: str | None = None
    atualizado_em: datetime

    @field_validator("anotacoes_topicos", "registro_evolucao")
    @classmethod
    def _limpar(cls, valor: str | None) -> str | None:
        return texto_clinico(valor)


class SessaoFinalizar(BaseModel):
    """O atualizado_em garante que se finaliza exatamente a versão que o psicólogo viu."""

    atualizado_em: datetime


class AdendoCriar(BaseModel):
    texto: str

    @field_validator("texto")
    @classmethod
    def _obrigatorio(cls, valor: str) -> str:
        if texto_clinico(valor) is None:
            raise ValueError("Escreva o texto do adendo.")
        return valor


# --------------------------------------------------------------------------
# Respostas
# --------------------------------------------------------------------------


class ProntuarioResumo(BaseModel):
    """Item da listagem: sem conteúdo clínico."""

    id: UUID
    paciente_id: UUID
    paciente_nome: str
    # Nome social, para a lista mostrar o nome em destaque (DF2-4, F4).
    paciente_nome_social: str | None
    situacao: SituacaoProntuario
    data_abertura: date


class SessaoResumo(BaseModel):
    """Sessão dentro do prontuário: sem conteúdo clínico."""

    id: UUID
    agendamento_id: UUID
    data_atendimento: datetime
    situacao_registro: SituacaoSessao
    finalizado_em: datetime | None


class EncerramentoResposta(BaseModel):
    id: UUID
    data_encerramento: date
    motivo: MotivoEncerramento
    observacoes: str | None
    registrado_por: UUID
    criado_em: datetime


class ProntuarioDetalhe(BaseModel):
    id: UUID
    paciente_id: UUID
    psicologo_responsavel_id: UUID
    data_abertura: date
    situacao: SituacaoProntuario
    demanda_inicial: str | None
    objetivos_trabalho: str | None
    criado_em: datetime
    atualizado_em: datetime
    encerramentos: list[EncerramentoResposta]
    sessoes: list[SessaoResumo]


class AdendoResposta(BaseModel):
    id: UUID
    sessao_id: UUID
    texto: str
    autor_id: UUID
    criado_em: datetime


class SessaoDetalhe(BaseModel):
    id: UUID
    agendamento_id: UUID
    situacao_registro: SituacaoSessao
    anotacoes_topicos: str | None
    registro_evolucao: str | None
    finalizado_por: UUID | None
    finalizado_em: datetime | None
    criado_em: datetime
    atualizado_em: datetime
    adendos: list[AdendoResposta]
