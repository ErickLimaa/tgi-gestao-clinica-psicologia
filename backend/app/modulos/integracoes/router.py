"""Rotas da integração com o Google Calendar.

Apenas recebem a requisição e chamam o ServicoIntegracaoGoogle. Todas exigem
login, menos o callback: quem chega nele é o navegador, vindo do Google, e a
identidade vem do parâmetro state. O callback responde com um redirecionamento
para a tela de configurações, com o resultado no fragmento do endereço (F6).
"""

from __future__ import annotations

import httpx
from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import RedirectResponse

from app.base.servico import UsuarioLogado
from app.db import Conexao
from app.modulos.integracoes.google import ClienteGoogle, obter_cliente_http
from app.modulos.integracoes.schemas import (
    Desconexao,
    EstadoIntegracao,
    ResultadoSincronizacao,
    UrlAutorizacao,
)
from app.modulos.integracoes.servico import ServicoIntegracaoGoogle, endereco_de_retorno
from app.seguranca.acesso import ip_da_requisicao, usuario_atual

router = APIRouter(prefix="/api/integracoes/google", tags=["integracoes"])


def _servico(
    conexao, usuario: UsuarioLogado | None, request: Request, http: httpx.Client
) -> ServicoIntegracaoGoogle:
    return ServicoIntegracaoGoogle(
        conexao, usuario, ip_da_requisicao(request), google=ClienteGoogle.da_configuracao(http)
    )


@router.get("", response_model=EstadoIntegracao)
def estado(
    conexao: Conexao,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    http: httpx.Client = Depends(obter_cliente_http),
):
    """Estado da integração do próprio psicólogo. Nunca expõe o token."""
    return _servico(conexao, usuario, request, http).estado()


@router.get("/autorizar", response_model=UrlAutorizacao)
def autorizar(
    conexao: Conexao,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    http: httpx.Client = Depends(obter_cliente_http),
):
    """Devolve a URL de autorização do Google, para abrir no navegador.

    Devolve JSON, e não um redirecionamento, porque é chamada pela página /docs
    com o token no cabeçalho, e um 302 não levaria o navegador para o Google.
    """
    return _servico(conexao, usuario, request, http).url_de_autorizacao()


@router.get(
    "/callback",
    response_class=RedirectResponse,
    status_code=status.HTTP_303_SEE_OTHER,
)
def callback(
    conexao: Conexao,
    request: Request,
    code: str | None = None,
    state: str | None = None,
    http: httpx.Client = Depends(obter_cliente_http),
):
    """Retorno do Google depois da autorização. Conclui a conexão, envia a agenda
    e leva o navegador de volta à tela de configurações.

    O destino leva só o resultado: conectado, com quantos agendamentos foram
    enviados, ou erro, com um código fixo. Nunca o code, o state nem o token.
    """
    resultado = _servico(conexao, None, request, http).retorno_da_conexao(code, state)
    return RedirectResponse(endereco_de_retorno(resultado), status_code=status.HTTP_303_SEE_OTHER)


@router.post("/sincronizar", response_model=ResultadoSincronizacao)
def sincronizar(
    conexao: Conexao,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    http: httpx.Client = Depends(obter_cliente_http),
):
    """Reenvia ao Google os agendamentos pendentes do próprio psicólogo."""
    return _servico(conexao, usuario, request, http).sincronizar_pendentes()


@router.post("/desconectar", response_model=Desconexao)
def desconectar(
    conexao: Conexao,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    http: httpx.Client = Depends(obter_cliente_http),
):
    """Revoga o acesso no Google e desativa a integração. Os eventos criados ficam."""
    return _servico(conexao, usuario, request, http).desconectar()
