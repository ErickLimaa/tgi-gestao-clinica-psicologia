"""Rotas de login, renovação do token e recuperação de senha. Apenas recebem a
requisição e chamam o ServicoAutenticacao."""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Request, status
from fastapi.security import HTTPAuthorizationCredentials

from app.base.servico import UsuarioLogado
from app.db import Conexao
from app.modulos.auth.email import (
    EnviadorEmail,
    enviar_link_de_redefinicao,
    obter_enviador_email,
)
from app.modulos.auth.schemas import (
    LoginPedido,
    LoginResposta,
    MensagemResposta,
    PedidoRedefinicao,
    Redefinicao,
)
from app.modulos.auth.servico import MENSAGEM_PEDIDO_RECEBIDO, ServicoAutenticacao
from app.seguranca.acesso import (
    credenciais_bearer,
    ip_da_requisicao,
    usuario_com_senha_provisoria,
)

router = APIRouter(prefix="/api/auth", tags=["autenticacao"])


@router.post("/login", response_model=LoginResposta)
def entrar(
    conexao: Conexao,
    dados: LoginPedido,
    request: Request,
):
    """Entra no sistema e recebe o token de acesso."""
    servico = ServicoAutenticacao(conexao, ip=ip_da_requisicao(request))
    return servico.entrar(dados.email, dados.senha)


@router.post("/renovar", response_model=LoginResposta)
def renovar(
    conexao: Conexao,
    request: Request,
    # Aceita a senha provisória (DF6-3): a sessão continua enquanto a pessoa
    # cria a própria senha.
    usuario: UsuarioLogado = Depends(usuario_com_senha_provisoria),
    credenciais: HTTPAuthorizationCredentials | None = Depends(credenciais_bearer),
):
    """Troca o token de login válido por um novo, com nova validade (DF4-6).

    Recusa (401) token vencido, de outra finalidade, de usuário desativado e a
    sessão que passou do limite absoluto, contado do login. Não grava auditoria.
    """
    servico = ServicoAutenticacao(conexao, usuario, ip=ip_da_requisicao(request))
    # A dependência do usuário já recusou a requisição sem token.
    return servico.renovar(credenciais.credentials if credenciais else "")


@router.post(
    "/esqueci-senha", response_model=MensagemResposta, status_code=status.HTTP_202_ACCEPTED
)
def esqueci_senha(
    conexao: Conexao,
    dados: PedidoRedefinicao,
    request: Request,
    tarefas: BackgroundTasks,
    enviador: EnviadorEmail = Depends(obter_enviador_email),
):
    """Pede o link de redefinição. A resposta é a mesma exista ou não o e-mail.

    O envio é agendado sempre e roda depois da resposta, fora da transação.
    """
    servico = ServicoAutenticacao(conexao, ip=ip_da_requisicao(request))
    destinatario, token = servico.pedir_redefinicao(dados.email)
    tarefas.add_task(enviar_link_de_redefinicao, enviador, destinatario, token)
    return {"mensagem": MENSAGEM_PEDIDO_RECEBIDO}


@router.post("/redefinir-senha", status_code=status.HTTP_204_NO_CONTENT)
def redefinir_senha(
    conexao: Conexao,
    dados: Redefinicao,
    request: Request,
):
    """Troca a senha pelo link recebido por e-mail."""
    servico = ServicoAutenticacao(conexao, ip=ip_da_requisicao(request))
    servico.redefinir_senha(dados.token, dados.senha_nova)
