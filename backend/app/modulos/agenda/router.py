"""Rotas da agenda.

Apenas recebem a requisição e chamam o ServicoAgenda. Todas exigem login. Quem
pode o quê é decidido no serviço, porque depende do agendamento.
"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Request, status

from app.base.servico import UsuarioLogado
from app.db import obter_conexao
from app.modulos.agenda.schemas import (
    AgendamentoAlterar,
    AgendamentoCriar,
    AgendamentoResposta,
    CancelamentoCriar,
    SerieCriar,
    Status,
)
from app.modulos.agenda.servico import ServicoAgenda
from app.seguranca.acesso import ip_da_requisicao, usuario_atual

router = APIRouter(prefix="/api/agendamentos", tags=["agenda"])


def _servico(conexao, usuario: UsuarioLogado, request: Request) -> ServicoAgenda:
    return ServicoAgenda(conexao, usuario, ip_da_requisicao(request))


@router.get("", response_model=list[AgendamentoResposta])
def listar(
    request: Request,
    psicologo_id: UUID | None = None,
    paciente_id: UUID | None = None,
    status: Status | None = None,
    de: datetime | None = None,
    ate: datetime | None = None,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Lista por início. O período é semiaberto: início a partir de `de` e antes de `ate`.
    Data e hora sem fuso são lidas no fuso da clínica."""
    return _servico(conexao, usuario, request).listar(
        psicologo_id=str(psicologo_id) if psicologo_id else None,
        paciente_id=str(paciente_id) if paciente_id else None,
        status=status,
        de=de,
        ate=ate,
    )


@router.post("", response_model=AgendamentoResposta, status_code=status.HTTP_201_CREATED)
def criar(
    dados: AgendamentoCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Cria um agendamento. Sem `fim`, usa a duração da configuração do psicólogo."""
    return _servico(conexao, usuario, request).criar(dados)


@router.post(
    "/recorrentes",
    response_model=list[AgendamentoResposta],
    status_code=status.HTTP_201_CREATED,
)
def criar_serie(
    dados: SerieCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Cria uma série semanal ou quinzenal. Se alguma data tiver problema, nenhuma é
    gravada, e a resposta lista cada data com o motivo."""
    return _servico(conexao, usuario, request).criar_serie(dados)


@router.get("/{agendamento_id}", response_model=AgendamentoResposta)
def obter(
    agendamento_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Detalhe do agendamento."""
    return _servico(conexao, usuario, request).obter(str(agendamento_id))


@router.patch("/{agendamento_id}", response_model=AgendamentoResposta)
def alterar(
    agendamento_id: UUID,
    dados: AgendamentoAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Altera horário, modalidade, paciente ou psicólogo."""
    return _servico(conexao, usuario, request).alterar(str(agendamento_id), dados)


@router.post("/{agendamento_id}/confirmar", response_model=AgendamentoResposta)
def confirmar(
    agendamento_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Confirma o agendamento."""
    return _servico(conexao, usuario, request).confirmar(str(agendamento_id))


@router.post("/{agendamento_id}/cancelar", response_model=AgendamentoResposta)
def cancelar(
    agendamento_id: UUID,
    dados: CancelamentoCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Cancela. Pelo paciente, só o psicólogo do atendimento."""
    return _servico(conexao, usuario, request).cancelar(str(agendamento_id), dados.origem)


@router.post("/{agendamento_id}/realizado", response_model=AgendamentoResposta)
def marcar_realizado(
    agendamento_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Marca o atendimento como realizado. Só o psicólogo do atendimento."""
    return _servico(conexao, usuario, request).marcar_realizado(str(agendamento_id))


@router.post("/{agendamento_id}/falta", response_model=AgendamentoResposta)
def marcar_falta(
    agendamento_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Marca falta do paciente. Só o psicólogo do atendimento."""
    return _servico(conexao, usuario, request).marcar_falta(str(agendamento_id))
