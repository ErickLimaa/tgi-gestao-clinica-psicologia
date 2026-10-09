"""Rotas de pacientes e responsáveis legais.

Apenas recebem a requisição e chamam o ServicoPaciente. Todas exigem login,
e nenhuma exige perfil específico (D-E5-2).
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Request, status

from app.base.servico import UsuarioLogado
from app.db import Conexao
from app.modulos.pacientes.schemas import (
    AtendimentosDoMes,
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
    conexao: Conexao,
    request: Request,
    ativo: bool | None = None,
    busca: str | None = None,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Lista por nome. A busca procura pelo início do texto: se, sem ponto, traço
    e espaço, ela tiver só dígitos, procura no CPF; senão, no nome."""
    return _servico(conexao, usuario, request).listar(ativo=ativo, busca=busca)


@router.post("/pacientes", response_model=PacienteDetalhe, status_code=status.HTTP_201_CREATED)
def criar(
    conexao: Conexao,
    dados: PacienteCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Cria o paciente e, quando houver, os responsáveis, na mesma transação."""
    return _servico(conexao, usuario, request).criar(dados)


@router.get("/pacientes/{paciente_id}", response_model=PacienteDetalhe)
def obter(
    conexao: Conexao,
    paciente_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Detalhe do paciente, com os responsáveis."""
    return _servico(conexao, usuario, request).obter(str(paciente_id))


@router.get("/pacientes/{paciente_id}/atendimentos-por-mes", response_model=list[AtendimentosDoMes])
def atendimentos_por_mes(
    conexao: Conexao,
    paciente_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Realizados, faltas e cancelados dos últimos 12 meses, pelo status do agendamento.
    A secretária vê todos; o psicólogo, só os dele; o administrador recebe 403."""
    return _servico(conexao, usuario, request).atendimentos_por_mes(str(paciente_id))


@router.patch("/pacientes/{paciente_id}", response_model=PacienteResposta)
def alterar(
    conexao: Conexao,
    paciente_id: UUID,
    dados: PacienteAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Altera os dados cadastrais."""
    return _servico(conexao, usuario, request).alterar(str(paciente_id), dados)


@router.post("/pacientes/{paciente_id}/desativar", response_model=PacienteResposta)
def desativar(
    conexao: Conexao,
    paciente_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Desativa o paciente. Ninguém é excluído de verdade."""
    return _servico(conexao, usuario, request).desativar(str(paciente_id))


@router.post("/pacientes/{paciente_id}/reativar", response_model=PacienteResposta)
def reativar(
    conexao: Conexao,
    paciente_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Reativa um paciente desativado."""
    return _servico(conexao, usuario, request).reativar(str(paciente_id))


# --------------------------------------------------------------------------
# Responsável legal
# --------------------------------------------------------------------------


@router.get("/pacientes/{paciente_id}/responsaveis", response_model=list[ResponsavelResposta])
def listar_responsaveis(
    conexao: Conexao,
    paciente_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Responsáveis legais do paciente."""
    return _servico(conexao, usuario, request).listar_responsaveis(str(paciente_id))


@router.post(
    "/pacientes/{paciente_id}/responsaveis",
    response_model=ResponsavelResposta,
    status_code=status.HTTP_201_CREATED,
)
def criar_responsavel(
    conexao: Conexao,
    paciente_id: UUID,
    dados: ResponsavelCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Acrescenta um responsável legal ao paciente."""
    return _servico(conexao, usuario, request).criar_responsavel(str(paciente_id), dados)


@router.patch("/responsaveis/{responsavel_id}", response_model=ResponsavelResposta)
def alterar_responsavel(
    conexao: Conexao,
    responsavel_id: UUID,
    dados: ResponsavelAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Altera um responsável legal."""
    return _servico(conexao, usuario, request).alterar_responsavel(str(responsavel_id), dados)


@router.delete("/responsaveis/{responsavel_id}", status_code=status.HTTP_204_NO_CONTENT)
def excluir_responsavel(
    conexao: Conexao,
    responsavel_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Exclui o responsável de verdade. O último responsável de um menor não sai."""
    _servico(conexao, usuario, request).excluir_responsavel(str(responsavel_id))
