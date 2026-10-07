"""Dependências do FastAPI que identificam quem está fazendo a requisição.

O token chega no cabeçalho ``Authorization: Bearer <token>``. A cada
requisição o usuário é relido no banco, para que desativação e mudança de
permissão valham na hora.
"""

from __future__ import annotations

import ipaddress

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.base.servico import UsuarioLogado
from app.db import Conexao
from app.erros import AcessoNegado, NaoAutenticado
from app.modulos.usuarios.repositorio import RepositorioUsuario
from app.seguranca.token import MENSAGEM_TOKEN_INVALIDO, ler_token

# auto_error=False: a falta do token é tratada aqui, com o erro padrão do projeto.
# O HTTPBearer também faz aparecer o botão Authorize na documentação (/docs).
_esquema_bearer = HTTPBearer(auto_error=False)


def ip_da_requisicao(request: Request) -> str | None:
    """IP de quem fez a requisição, para a auditoria.

    Segurança: o endereço é validado antes de ir para o log. A coluna
    log_auditoria.ip é do tipo inet e recusa texto que não seja IP (o cliente
    de teste do FastAPI, por exemplo, informa "testclient"). Um valor assim
    faria a gravação da auditoria falhar e, com ela, a operação inteira.
    Nesses casos o IP é gravado como nulo, e a ação continua registrada.
    """
    if request.client is None:
        return None
    try:
        return str(ipaddress.ip_address(request.client.host))
    except ValueError:
        return None


def credenciais_bearer(
    credenciais: HTTPAuthorizationCredentials | None = Depends(_esquema_bearer),
) -> HTTPAuthorizationCredentials | None:
    """O token do cabeçalho, para a renovação (DF4-6), que precisa dele inteiro."""
    return credenciais


def usuario_atual(
    conexao: Conexao,
    credenciais: HTTPAuthorizationCredentials | None = Depends(_esquema_bearer),
) -> UsuarioLogado:
    """Valida o token, carrega o usuário e confere se ele continua ativo."""
    if credenciais is None or credenciais.scheme.lower() != "bearer":
        raise NaoAutenticado("É preciso entrar no sistema para fazer isso.")

    usuario_id = ler_token(credenciais.credentials)
    usuario = RepositorioUsuario(conexao).buscar_por_id(usuario_id)
    if usuario is None or not usuario["ativo"]:
        raise NaoAutenticado(MENSAGEM_TOKEN_INVALIDO)

    return UsuarioLogado(
        id=str(usuario["id"]),
        perfil=usuario["perfil"],
        acesso_administrativo=usuario["acesso_administrativo"],
        crp=usuario["crp"],
    )


def usuario_administrativo(usuario: UsuarioLogado = Depends(usuario_atual)) -> UsuarioLogado:
    """Exige, além do login, o acesso administrativo."""
    if not usuario.acesso_administrativo:
        raise AcessoNegado("Esta operação exige acesso administrativo.")
    return usuario
