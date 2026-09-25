"""Rotas de usuário. Apenas recebem a requisição e chamam o ServicoUsuario."""

from __future__ import annotations

from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Request, status

from app.base.servico import UsuarioLogado
from app.db import obter_conexao
from app.modulos.usuarios.schemas import (
    Perfil,
    RedefinicaoDeSenha,
    TrocaDeSenha,
    UsuarioAlterar,
    UsuarioCriar,
    UsuarioResposta,
)
from app.modulos.usuarios.servico import ServicoUsuario
from app.seguranca.acesso import ip_da_requisicao, usuario_administrativo, usuario_atual

router = APIRouter(prefix="/api/usuarios", tags=["usuarios"])


def _servico(conexao, usuario: UsuarioLogado, request: Request) -> ServicoUsuario:
    return ServicoUsuario(conexao, usuario, ip_da_requisicao(request))


# --------------------------------------------------------------------------
# Próprio usuário
# --------------------------------------------------------------------------


@router.get("/eu", response_model=UsuarioResposta)
def obter_proprio(
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Dados do usuário logado."""
    return _servico(conexao, usuario, request).obter_proprio()


@router.post("/eu/senha", status_code=status.HTTP_204_NO_CONTENT)
def trocar_propria_senha(
    dados: TrocaDeSenha,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Troca a própria senha, informando a senha atual."""
    _servico(conexao, usuario, request).trocar_propria_senha(dados.senha_atual, dados.senha_nova)


# --------------------------------------------------------------------------
# Gestão (acesso administrativo)
# --------------------------------------------------------------------------


@router.get("", response_model=list[UsuarioResposta])
def listar(
    request: Request,
    ativo: bool | None = None,
    perfil: Perfil | None = None,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Lista os usuários, com filtro opcional por ativo e por perfil."""
    return _servico(conexao, usuario, request).listar(ativo=ativo, perfil=perfil)


@router.post("", response_model=UsuarioResposta, status_code=status.HTTP_201_CREATED)
def criar(
    dados: UsuarioCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Cria um usuário."""
    return _servico(conexao, usuario, request).criar(dados)


@router.get("/{usuario_id}", response_model=UsuarioResposta)
def obter(
    usuario_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Detalhe de um usuário."""
    return _servico(conexao, usuario, request).obter(str(usuario_id))


@router.patch("/{usuario_id}", response_model=UsuarioResposta)
def alterar(
    usuario_id: UUID,
    dados: UsuarioAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Altera nome, e-mail, perfil, CRP e acesso administrativo."""
    return _servico(conexao, usuario, request).alterar(str(usuario_id), dados)


@router.post("/{usuario_id}/desativar", response_model=UsuarioResposta)
def desativar(
    usuario_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Desativa o usuário. Ninguém é excluído de verdade."""
    return _servico(conexao, usuario, request).desativar(str(usuario_id))


@router.post("/{usuario_id}/reativar", response_model=UsuarioResposta)
def reativar(
    usuario_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Reativa um usuário desativado."""
    return _servico(conexao, usuario, request).reativar(str(usuario_id))


@router.post("/{usuario_id}/senha", status_code=status.HTTP_204_NO_CONTENT)
def redefinir_senha(
    usuario_id: UUID,
    dados: RedefinicaoDeSenha,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Redefine a senha de alguém, sem pedir a senha atual."""
    _servico(conexao, usuario, request).redefinir_senha(str(usuario_id), dados.senha_nova)
