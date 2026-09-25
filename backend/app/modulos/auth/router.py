"""Rota de login. Apenas recebe a requisição e chama o ServicoAutenticacao."""

from __future__ import annotations

import psycopg
from fastapi import APIRouter, Depends, Request

from app.db import obter_conexao
from app.modulos.auth.schemas import LoginPedido, LoginResposta
from app.modulos.auth.servico import ServicoAutenticacao
from app.seguranca.acesso import ip_da_requisicao

router = APIRouter(prefix="/api/auth", tags=["autenticacao"])


@router.post("/login", response_model=LoginResposta)
def entrar(
    dados: LoginPedido,
    request: Request,
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Entra no sistema e recebe o token de acesso."""
    servico = ServicoAutenticacao(conexao, ip=ip_da_requisicao(request))
    return servico.entrar(dados.email, dados.senha)
