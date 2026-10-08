"""Rota da consulta do log de auditoria. Apenas recebe a requisição e chama o ServicoAuditoria.

Não existe rota para criar, alterar nem excluir linha do log: a gravação é
feita pelos serviços, e o banco recusa alteração e exclusão.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import AfterValidator

from app.base.servico import UsuarioLogado
from app.db import Conexao
from app.modulos.auditoria.schemas import (
    LIMITE_PADRAO,
    Acao,
    Entidade,
    Origem,
    PaginaLog,
    limite_valido,
)
from app.modulos.auditoria.servico import ServicoAuditoria
from app.seguranca.acesso import ip_da_requisicao, usuario_administrador

router = APIRouter(prefix="/api/auditoria", tags=["auditoria"])


@router.get("", response_model=PaginaLog)
def listar(
    conexao: Conexao,
    request: Request,
    usuario_id: UUID | None = None,
    acao: Acao | None = None,
    entidade: Entidade | None = None,
    entidade_id: UUID | None = None,
    origem: Origem | None = None,
    de: datetime | None = None,
    ate: datetime | None = None,
    antes_de: int | None = None,
    limite: Annotated[int, AfterValidator(limite_valido)] = LIMITE_PADRAO,
    # Só o perfil administrador (F6). O psicólogo, mesmo com acesso
    # administrativo, recebe 403.
    usuario: UsuarioLogado = Depends(usuario_administrador),
):
    """Lista o log, do mais recente para o mais antigo.

    O período é semiaberto: a partir de `de` e antes de `ate`; sem fuso, vale o
    da clínica. Para a página seguinte, envie em `antes_de` o valor de `proximo`.
    A consulta fica registrada no log.
    """
    servico = ServicoAuditoria(conexao, usuario, ip_da_requisicao(request))
    return servico.listar(
        limite=limite,
        antes_de=antes_de,
        usuario_id=str(usuario_id) if usuario_id else None,
        acao=acao,
        entidade=entidade,
        entidade_id=str(entidade_id) if entidade_id else None,
        origem=origem,
        de=de,
        ate=ate,
    )
