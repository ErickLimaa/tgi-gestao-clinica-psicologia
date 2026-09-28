"""Rotas de pacientes e responsáveis legais.

Apenas recebem a requisição e chamam o ServicoPaciente. Todas exigem login,
e nenhuma exige perfil específico (D-E5-2).
"""

from __future__ import annotations

from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Request, status

from app.base.servico import UsuarioLogado
from app.db import obter_conexao
from app.modulos.pacientes.schemas import (
    PacienteAlterar,
    PacienteCriar,
    PacienteDetalhe,
    PacienteResposta,
    ResponsavelAlterar,
    ResponsavelCriar,
    ResponsavelResposta,
)
from app.modulos.pacientes.servico import ServicoPaciente
from app.seguranca.acesso import ip_da_requisicao, usuario_atual

router = APIRouter(prefix="/api", tags=["pacientes"])


def _servico(conexao, usuario: UsuarioLogado, request: Request) -> ServicoPaciente:
    return ServicoPaciente(conexao, usuario, ip_da_requisicao(request))


# --------------------------------------------------------------------------
# Paciente
# --------------------------------------------------------------------------


@router.get("/pacientes", response_model=list[PacienteResposta])
def listar(
    request: Request,
    ativo: bool | None = None,
    busca: str | None = None,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Lista por nome. A busca procura pelo início do texto: se, sem ponto, traço
    e espaço, ela tiver só dígitos, procura no CPF; senão, no nome."""
    return _servico(conexao, usuario, request).listar(ativo=ativo, busca=busca)


@router.post("/pacientes", response_model=PacienteDetalhe, status_code=status.HTTP_201_CREATED)
def criar(
    dados: PacienteCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Cria o paciente e, quando houver, os responsáveis, na mesma transação."""
    return _servico(conexao, usuario, request).criar(dados)


@router.get("/pacientes/{paciente_id}", response_model=PacienteDetalhe)
def obter(
    paciente_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Detalhe do paciente, com os responsáveis."""
    return _servico(conexao, usuario, request).obter(str(paciente_id))


@router.patch("/pacientes/{paciente_id}", response_model=PacienteResposta)
def alterar(
    paciente_id: UUID,
    dados: PacienteAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Altera os dados cadastrais."""
    return _servico(conexao, usuario, request).alterar(str(paciente_id), dados)


@router.post("/pacientes/{paciente_id}/desativar", response_model=PacienteResposta)
def desativar(
    paciente_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Desativa o paciente. Ninguém é excluído de verdade."""
    return _servico(conexao, usuario, request).desativar(str(paciente_id))


@router.post("/pacientes/{paciente_id}/reativar", response_model=PacienteResposta)
def reativar(
    paciente_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Reativa um paciente desativado."""
    return _servico(conexao, usuario, request).reativar(str(paciente_id))


# --------------------------------------------------------------------------
# Responsável legal
# --------------------------------------------------------------------------


@router.get("/pacientes/{paciente_id}/responsaveis", response_model=list[ResponsavelResposta])
def listar_responsaveis(
    paciente_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Responsáveis legais do paciente."""
    return _servico(conexao, usuario, request).listar_responsaveis(str(paciente_id))


@router.post(
    "/pacientes/{paciente_id}/responsaveis",
    response_model=ResponsavelResposta,
    status_code=status.HTTP_201_CREATED,
)
def criar_responsavel(
    paciente_id: UUID,
    dados: ResponsavelCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Acrescenta um responsável legal ao paciente."""
    return _servico(conexao, usuario, request).criar_responsavel(str(paciente_id), dados)


@router.patch("/responsaveis/{responsavel_id}", response_model=ResponsavelResposta)
def alterar_responsavel(
    responsavel_id: UUID,
    dados: ResponsavelAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Altera um responsável legal."""
    return _servico(conexao, usuario, request).alterar_responsavel(str(responsavel_id), dados)


@router.delete("/responsaveis/{responsavel_id}", status_code=status.HTTP_204_NO_CONTENT)
def excluir_responsavel(
    responsavel_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    conexao: psycopg.Connection = Depends(obter_conexao),
):
    """Exclui o responsável de verdade. O último responsável de um menor não sai."""
    _servico(conexao, usuario, request).excluir_responsavel(str(responsavel_id))
