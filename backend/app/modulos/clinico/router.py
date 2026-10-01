"""Rotas do prontuário e da sessão.

Apenas recebem a requisição e chamam o ServicoClinico. Todas exigem login, e
quem pode é decidido no serviço: só o psicólogo responsável pelo prontuário.

A rota GET /api/pacientes/{id}/prontuario fica aqui, e não no módulo de
pacientes, porque devolve conteúdo clínico.
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Request, status

from app.base.servico import UsuarioLogado
from app.db import Conexao
from app.modulos.clinico.schemas import (
    AdendoCriar,
    AdendoResposta,
    EncerramentoCriar,
    ProntuarioAlterar,
    ProntuarioDetalhe,
    ProntuarioResumo,
    SessaoAlterar,
    SessaoCriar,
    SessaoDetalhe,
    SessaoFinalizar,
)
from app.modulos.clinico.servico import ServicoClinico
from app.seguranca.acesso import ip_da_requisicao, usuario_atual

router = APIRouter(prefix="/api", tags=["clinico"])


def _servico(conexao, usuario: UsuarioLogado, request: Request) -> ServicoClinico:
    return ServicoClinico(conexao, usuario, ip_da_requisicao(request))


# --------------------------------------------------------------------------
# Prontuário
# --------------------------------------------------------------------------


@router.get("/prontuarios", response_model=list[ProntuarioResumo])
def listar_prontuarios(
    conexao: Conexao,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Prontuários do psicólogo logado, sem conteúdo clínico."""
    return _servico(conexao, usuario, request).listar_prontuarios()


@router.get("/pacientes/{paciente_id}/prontuario", response_model=ProntuarioDetalhe)
def ler_prontuario(
    conexao: Conexao,
    paciente_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Prontuário do paciente, com conteúdo. A leitura fica registrada na auditoria."""
    return _servico(conexao, usuario, request).ler_prontuario_do_paciente(str(paciente_id))


@router.patch("/prontuarios/{prontuario_id}", response_model=ProntuarioDetalhe)
def alterar_prontuario(
    conexao: Conexao,
    prontuario_id: UUID,
    dados: ProntuarioAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Altera a demanda inicial e os objetivos de trabalho."""
    return _servico(conexao, usuario, request).alterar_prontuario(str(prontuario_id), dados)


@router.post("/prontuarios/{prontuario_id}/encerrar", response_model=ProntuarioDetalhe)
def encerrar(
    conexao: Conexao,
    prontuario_id: UUID,
    dados: EncerramentoCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Encerra o prontuário. Não encerra com sessão em rascunho."""
    return _servico(conexao, usuario, request).encerrar(str(prontuario_id), dados)


@router.post("/prontuarios/{prontuario_id}/reabrir", response_model=ProntuarioDetalhe)
def reabrir(
    conexao: Conexao,
    prontuario_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Reabre o prontuário encerrado. O histórico de encerramentos é mantido."""
    return _servico(conexao, usuario, request).reabrir(str(prontuario_id))


# --------------------------------------------------------------------------
# Sessão e adendo
# --------------------------------------------------------------------------


@router.post("/sessoes", response_model=SessaoDetalhe, status_code=status.HTTP_201_CREATED)
def criar_sessao(
    conexao: Conexao,
    dados: SessaoCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Registra a sessão de um atendimento realizado. A primeira cria o prontuário."""
    return _servico(conexao, usuario, request).criar_sessao(dados)


@router.get("/sessoes/{sessao_id}", response_model=SessaoDetalhe)
def ler_sessao(
    conexao: Conexao,
    sessao_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Sessão com conteúdo e adendos. A leitura fica registrada na auditoria."""
    return _servico(conexao, usuario, request).ler_sessao(str(sessao_id))


@router.patch("/sessoes/{sessao_id}", response_model=SessaoDetalhe)
def alterar_sessao(
    conexao: Conexao,
    sessao_id: UUID,
    dados: SessaoAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Altera o rascunho. Sessão finalizada se corrige por adendo."""
    return _servico(conexao, usuario, request).alterar_sessao(str(sessao_id), dados)


@router.post("/sessoes/{sessao_id}/finalizar", response_model=SessaoDetalhe)
def finalizar_sessao(
    conexao: Conexao,
    sessao_id: UUID,
    dados: SessaoFinalizar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Finaliza a sessão. As anotações em tópicos são apagadas."""
    return _servico(conexao, usuario, request).finalizar_sessao(str(sessao_id), dados)


@router.delete("/sessoes/{sessao_id}", status_code=status.HTTP_204_NO_CONTENT)
def excluir_sessao(
    conexao: Conexao,
    sessao_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Exclui o rascunho. Sessão finalizada não é excluída."""
    _servico(conexao, usuario, request).excluir_sessao(str(sessao_id))


@router.post(
    "/sessoes/{sessao_id}/adendos",
    response_model=AdendoResposta,
    status_code=status.HTTP_201_CREATED,
)
def criar_adendo(
    conexao: Conexao,
    sessao_id: UUID,
    dados: AdendoCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Acrescenta um adendo a uma sessão finalizada."""
    return _servico(conexao, usuario, request).criar_adendo(str(sessao_id), dados)
