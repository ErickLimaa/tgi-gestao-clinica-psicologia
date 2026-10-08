"""Rotas de usuário. Apenas recebem a requisição e chamam o ServicoUsuario."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Request, status

from app.base.servico import UsuarioLogado
from app.db import Conexao
from app.modulos.usuarios.schemas import (
    Perfil,
    PsicologoResumo,
    RedefinicaoDeSenha,
    TrocaDeSenha,
    UsuarioAlterar,
    UsuarioCriar,
    UsuarioResposta,
)
from app.modulos.usuarios.servico import ServicoUsuario
from app.seguranca.acesso import (
    ip_da_requisicao,
    usuario_administrativo,
    usuario_atual,
    usuario_com_senha_provisoria,
)

router = APIRouter(prefix="/api/usuarios", tags=["usuarios"])


def _servico(conexao, usuario: UsuarioLogado, request: Request) -> ServicoUsuario:
    return ServicoUsuario(conexao, usuario, ip_da_requisicao(request))


# --------------------------------------------------------------------------
# Próprio usuário
# --------------------------------------------------------------------------


@router.get("/eu", response_model=UsuarioResposta)
def obter_proprio(
    conexao: Conexao,
    request: Request,
    # Aceita a senha provisória (DF6-3): a tela de troca precisa dos dados.
    usuario: UsuarioLogado = Depends(usuario_com_senha_provisoria),
):
    """Dados do usuário logado."""
    return _servico(conexao, usuario, request).obter_proprio()


@router.post("/eu/senha", status_code=status.HTTP_204_NO_CONTENT)
def trocar_propria_senha(
    conexao: Conexao,
    dados: TrocaDeSenha,
    request: Request,
    # Aceita a senha provisória (DF6-3): é por aqui que a pessoa sai dela.
    usuario: UsuarioLogado = Depends(usuario_com_senha_provisoria),
):
    """Troca a própria senha, informando a senha atual."""
    _servico(conexao, usuario, request).trocar_propria_senha(dados.senha_atual, dados.senha_nova)


# --------------------------------------------------------------------------
# Psicólogos (qualquer usuário logado)
# --------------------------------------------------------------------------


# Declarada antes de /{usuario_id}, para "psicologos" não ser lido como id.
@router.get("/psicologos", response_model=list[PsicologoResumo])
def listar_psicologos(
    conexao: Conexao,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Psicólogos ativos, só com id e nome, em ordem de nome (DF3-7)."""
    return _servico(conexao, usuario, request).listar_psicologos()


# --------------------------------------------------------------------------
# Gestão (acesso administrativo)
# --------------------------------------------------------------------------


@router.get("", response_model=list[UsuarioResposta])
def listar(
    conexao: Conexao,
    request: Request,
    ativo: bool | None = None,
    perfil: Perfil | None = None,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
):
    """Lista os usuários, com filtro opcional por ativo e por perfil."""
    return _servico(conexao, usuario, request).listar(ativo=ativo, perfil=perfil)


@router.post("", response_model=UsuarioResposta, status_code=status.HTTP_201_CREATED)
def criar(
    conexao: Conexao,
    dados: UsuarioCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
):
    """Cria um usuário."""
    return _servico(conexao, usuario, request).criar(dados)


@router.get("/{usuario_id}", response_model=UsuarioResposta)
def obter(
    conexao: Conexao,
    usuario_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
):
    """Detalhe de um usuário."""
    return _servico(conexao, usuario, request).obter(str(usuario_id))


@router.patch("/{usuario_id}", response_model=UsuarioResposta)
def alterar(
    conexao: Conexao,
    usuario_id: UUID,
    dados: UsuarioAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
):
    """Altera nome, e-mail, perfil, CRP e acesso administrativo."""
    return _servico(conexao, usuario, request).alterar(str(usuario_id), dados)


@router.post("/{usuario_id}/desativar", response_model=UsuarioResposta)
def desativar(
    conexao: Conexao,
    usuario_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
):
    """Desativa o usuário. Ninguém é excluído de verdade."""
    return _servico(conexao, usuario, request).desativar(str(usuario_id))


@router.post("/{usuario_id}/reativar", response_model=UsuarioResposta)
def reativar(
    conexao: Conexao,
    usuario_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
):
    """Reativa um usuário desativado."""
    return _servico(conexao, usuario, request).reativar(str(usuario_id))


@router.post("/{usuario_id}/senha", status_code=status.HTTP_204_NO_CONTENT)
def redefinir_senha(
    conexao: Conexao,
    usuario_id: UUID,
    dados: RedefinicaoDeSenha,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_administrativo),
):
    """Redefine a senha de alguém, sem pedir a senha atual."""
    _servico(conexao, usuario, request).redefinir_senha(str(usuario_id), dados.senha_nova)
