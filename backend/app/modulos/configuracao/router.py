"""Rotas de configuração de atendimento e horários.

Apenas recebem a requisição e chamam o ServicoConfiguracao. Nas três rotas
em /api/usuarios/{usuario_id}, o identificador é o do usuário psicólogo.
"""

from __future__ import annotations

from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Request, status

from app.base.servico import UsuarioLogado
from app.db import obter_conexao
from app.modulos.configuracao.schemas import (
    ConfiguracaoResposta,
    ConfiguracaoSubstituir,
    HorarioAlterar,
    HorarioCriar,
    HorarioResposta,
)
from app.modulos.configuracao.servico import ServicoConfiguracao
from app.seguranca.acesso import ip_da_requisicao, usuario_atual

router = APIRouter(prefix="/api", tags=["configuracao"])


def _servico(conexao, usuario: UsuarioLogado, request: Request) -> ServicoConfiguracao:
    return ServicoConfiguracao(conexao, usuario, ip_da_requisicao(request))


# --------------------------------------------------------------------------
# Configuração de atendimento
# --------------------------------------------------------------------------


@router.get("/usuarios/{usuario_id}/configuracao", response_model=ConfiguracaoResposta)
def obter_configuracao(
    usuario_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Configuração de atendimento do psicólogo."""
    return _servico(conexao, usuario, request).obter_configuracao(str(usuario_id))


@router.put("/usuarios/{usuario_id}/configuracao", response_model=ConfiguracaoResposta)
def substituir_configuracao(
    usuario_id: UUID,
    dados: ConfiguracaoSubstituir,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Substitui os quatro campos. Cria a configuração, se o psicólogo ainda não tiver."""
    return _servico(conexao, usuario, request).substituir_configuracao(str(usuario_id), dados)


# --------------------------------------------------------------------------
# Grade de horários
# --------------------------------------------------------------------------


@router.get("/usuarios/{usuario_id}/horarios", response_model=list[HorarioResposta])
def listar_horarios(
    usuario_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Grade semanal do psicólogo, ordenada por dia e hora de início."""
    return _servico(conexao, usuario, request).listar_horarios(str(usuario_id))


@router.post(
    "/usuarios/{usuario_id}/horarios",
    response_model=HorarioResposta,
    status_code=status.HTTP_201_CREATED,
)
def criar_horario(
    usuario_id: UUID,
    dados: HorarioCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Cria um bloco na grade do psicólogo."""
    return _servico(conexao, usuario, request).criar_horario(str(usuario_id), dados)


@router.patch("/horarios/{horario_id}", response_model=HorarioResposta)
def alterar_horario(
    horario_id: UUID,
    dados: HorarioAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Altera dia, início ou fim do bloco."""
    return _servico(conexao, usuario, request).alterar_horario(str(horario_id), dados)


@router.delete("/horarios/{horario_id}", status_code=status.HTTP_204_NO_CONTENT)
def excluir_horario(
    horario_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Exclui o bloco de verdade. Agendamentos já marcados não são afetados."""
    _servico(conexao, usuario, request).excluir_horario(str(horario_id))
