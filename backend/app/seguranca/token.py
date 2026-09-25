"""Criação e leitura do token de acesso (JWT, HS256).

O token leva só o identificador do usuário (``sub``), o momento de emissão
(``iat``) e o de expiração (``exp``). Perfil, nome e e-mail ficam de fora de
propósito: o backend relê o usuário no banco a cada requisição, e assim uma
mudança de permissão ou uma desativação valem na hora.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import jwt

from app.config import config
from app.erros import NaoAutenticado

ALGORITMO = "HS256"

MENSAGEM_TOKEN_INVALIDO = "Sua sessão expirou ou não é válida. Entre novamente."


def criar_token(
    usuario_id: str,
    *,
    segredo: str | None = None,
    minutos: int | None = None,
    agora: datetime | None = None,
) -> tuple[str, datetime]:
    """Gera o token e devolve junto o momento em que ele expira."""
    agora = agora or datetime.now(timezone.utc)
    minutos = minutos if minutos is not None else config.jwt_expiracao_minutos
    expira_em = agora + timedelta(minutes=minutos)
    conteudo = {"sub": str(usuario_id), "iat": agora, "exp": expira_em}
    token = jwt.encode(conteudo, segredo or config.jwt_segredo, algorithm=ALGORITMO)
    return token, expira_em


def ler_token(token: str, *, segredo: str | None = None) -> str:
    """Valida o token e devolve o identificador do usuário.

    Token vencido, adulterado, assinado com outra chave ou sem os campos
    esperados resulta em NaoAutenticado.
    """
    try:
        conteudo = jwt.decode(
            token,
            segredo or config.jwt_segredo,
            algorithms=[ALGORITMO],
            options={"require": ["sub", "iat", "exp"]},
        )
        return str(uuid.UUID(conteudo["sub"]))
    except (jwt.PyJWTError, ValueError, TypeError) as erro:
        raise NaoAutenticado(MENSAGEM_TOKEN_INVALIDO) from erro
