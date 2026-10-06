"""Criação e leitura do token de acesso (JWT, HS256).

O token leva só o identificador do usuário (``sub``), o momento de emissão
(``iat``) e o de expiração (``exp``). Perfil, nome e e-mail ficam de fora de
propósito: o backend relê o usuário no banco a cada requisição, e assim uma
mudança de permissão ou uma desativação valem na hora.

O mesmo segredo assina o ``state`` do OAuth do Google (Etapa 10), que leva uma
``finalidade`` fixa e vale 10 minutos. As duas leituras se excluem: o token de
login recusa qualquer token com finalidade, e o state exige a finalidade certa.
Sem isso, um state valeria como login por 10 minutos, e um token de login
serviria para concluir a conexão com o Google no lugar de outra pessoa.

A proposta assinada do assistente de IA (Etapa 11, D-E11-3) segue o mesmo
desenho, com a finalidade ``sugestao_ia`` e validade de 1 hora. Ela leva a
proposta original, o id da interação e o do usuário, sempre ids e nunca nome
de paciente. Nada da proposta fica no banco: na aprovação, o backend compara
o que veio no token com o que o psicólogo enviou.

O link de redefinição de senha (etapa RS) usa a finalidade ``redefinir_senha``
e vale 30 minutos. Para ser de uso único sem tabela nova, ele leva a
impressão do ``senha_hash`` atual: quando a senha muda, a impressão deixa de
bater, e o mesmo link passa a ser recusado.
"""

from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timedelta, timezone

import jwt

from app.config import config
from app.erros import Conflito, NaoAutenticado, RegraViolada

ALGORITMO = "HS256"

MENSAGEM_TOKEN_INVALIDO = "Sua sessão expirou ou não é válida. Entre novamente."

FINALIDADE_GOOGLE_OAUTH = "google_oauth"
MINUTOS_STATE = 10

MENSAGEM_STATE_INVALIDO = (
    "O retorno do Google não é válido ou expirou. Comece a conexão com o Google de novo."
)

FINALIDADE_SUGESTAO_IA = "sugestao_ia"
MINUTOS_PROPOSTA = 60

MENSAGEM_PROPOSTA_INVALIDA = "A sugestão não é válida. Peça uma nova sugestão ao assistente."
MENSAGEM_PROPOSTA_VENCIDA = (
    "Esta sugestão venceu. Peça uma nova sugestão ao assistente ou descarte esta."
)

FINALIDADE_REDEFINIR_SENHA = "redefinir_senha"
MINUTOS_REDEFINICAO = 30

MENSAGEM_REDEFINICAO_INVALIDA = "O link de redefinição é inválido ou expirou. Peça um novo."

# Caracteres hexadecimais do SHA-256 guardados no token: 64 bits bastam para
# saber se o hash mudou.
TAMANHO_IMPRESSAO = 16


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
        if "finalidade" in conteudo:
            # Token de outra finalidade, como o state do Google: não é login
            raise ValueError("token com finalidade")
        return str(uuid.UUID(conteudo["sub"]))
    except (jwt.PyJWTError, ValueError, TypeError) as erro:
        raise NaoAutenticado(MENSAGEM_TOKEN_INVALIDO) from erro


def criar_state(
    usuario_id: str, *, segredo: str | None = None, agora: datetime | None = None
) -> str:
    """State do OAuth do Google: identifica o usuário no callback, que chega sem login."""
    agora = agora or datetime.now(timezone.utc)
    conteudo = {
        "sub": str(usuario_id),
        "iat": agora,
        "exp": agora + timedelta(minutes=MINUTOS_STATE),
        "finalidade": FINALIDADE_GOOGLE_OAUTH,
    }
    return jwt.encode(conteudo, segredo or config.jwt_segredo, algorithm=ALGORITMO)


def ler_state(state: str | None, *, segredo: str | None = None) -> str:
    """Valida o state e devolve o identificador do usuário.

    Recusa state ausente, adulterado, vencido ou de outra finalidade, inclusive
    um token de login. Como ninguém produz um state válido sem o segredo, isso
    também protege o callback contra falsificação de requisição.
    """
    if not state:
        raise NaoAutenticado(MENSAGEM_STATE_INVALIDO)
    try:
        conteudo = jwt.decode(
            state,
            segredo or config.jwt_segredo,
            algorithms=[ALGORITMO],
            options={"require": ["sub", "iat", "exp", "finalidade"]},
        )
        if conteudo["finalidade"] != FINALIDADE_GOOGLE_OAUTH:
            raise ValueError("finalidade diferente")
        return str(uuid.UUID(conteudo["sub"]))
    except (jwt.PyJWTError, ValueError, TypeError) as erro:
        raise NaoAutenticado(MENSAGEM_STATE_INVALIDO) from erro


def criar_proposta(
    usuario_id: str,
    interacao_id: str,
    proposta: dict,
    *,
    segredo: str | None = None,
    agora: datetime | None = None,
) -> tuple[str, datetime]:
    """Proposta assinada de uma sugestão do assistente. Devolve o token e quando ele vence."""
    agora = agora or datetime.now(timezone.utc)
    expira_em = agora + timedelta(minutes=MINUTOS_PROPOSTA)
    conteudo = {
        "sub": str(usuario_id),
        "iat": agora,
        "exp": expira_em,
        "finalidade": FINALIDADE_SUGESTAO_IA,
        "interacao_id": str(interacao_id),
        "proposta": proposta,
    }
    token = jwt.encode(conteudo, segredo or config.jwt_segredo, algorithm=ALGORITMO)
    return token, expira_em


def ler_proposta(token: str, *, segredo: str | None = None) -> dict:
    """Valida a proposta e devolve usuário, interação e proposta.

    Vencida dá 409, pedindo uma nova sugestão. Adulterada, de outra
    finalidade (inclusive um token de login) ou sem os campos esperados dá
    422. Não é 401: o psicólogo continua logado, só a sugestão não vale.
    """
    try:
        conteudo = jwt.decode(
            token,
            segredo or config.jwt_segredo,
            algorithms=[ALGORITMO],
            options={"require": ["sub", "iat", "exp", "finalidade"]},
        )
    except jwt.ExpiredSignatureError as erro:
        raise Conflito(MENSAGEM_PROPOSTA_VENCIDA) from erro
    except jwt.PyJWTError as erro:
        raise RegraViolada(MENSAGEM_PROPOSTA_INVALIDA) from erro
    try:
        if conteudo["finalidade"] != FINALIDADE_SUGESTAO_IA:
            raise ValueError("finalidade diferente")
        if not isinstance(conteudo.get("proposta"), dict):
            raise ValueError("sem proposta")
        return {
            "usuario_id": str(uuid.UUID(conteudo["sub"])),
            "interacao_id": str(uuid.UUID(conteudo["interacao_id"])),
            "proposta": conteudo["proposta"],
        }
    except (KeyError, ValueError, TypeError, AttributeError) as erro:
        raise RegraViolada(MENSAGEM_PROPOSTA_INVALIDA) from erro


def impressao_do_hash(senha_hash: str) -> str:
    """Impressão curta do senha_hash, levada no link de redefinição.

    O Argon2id sorteia um sal novo a cada hash, então qualquer troca de senha
    muda a impressão, mesmo que a senha nova seja igual à antiga. Ela não ajuda
    a descobrir a senha: sem o hash completo, que tem o sal, não há o que testar.
    """
    return hashlib.sha256(senha_hash.encode("utf-8")).hexdigest()[:TAMANHO_IMPRESSAO]


def criar_token_redefinicao(
    usuario_id: str,
    senha_hash: str,
    *,
    segredo: str | None = None,
    agora: datetime | None = None,
) -> str:
    """Token do link de redefinição de senha, válido por 30 minutos."""
    agora = agora or datetime.now(timezone.utc)
    conteudo = {
        "sub": str(usuario_id),
        "iat": agora,
        "exp": agora + timedelta(minutes=MINUTOS_REDEFINICAO),
        "finalidade": FINALIDADE_REDEFINIR_SENHA,
        "impressao": impressao_do_hash(senha_hash),
    }
    return jwt.encode(conteudo, segredo or config.jwt_segredo, algorithm=ALGORITMO)


def ler_token_redefinicao(token: str, *, segredo: str | None = None) -> tuple[str, str]:
    """Valida o token de redefinição e devolve (usuario_id, impressao).

    Vencido, adulterado, de outra finalidade (inclusive um token de login) ou
    sem os campos esperados: RegraViolada (422), sempre com a mesma mensagem.
    A impressão é conferida pelo serviço, contra o hash lido no banco.
    """
    try:
        conteudo = jwt.decode(
            token,
            segredo or config.jwt_segredo,
            algorithms=[ALGORITMO],
            options={"require": ["sub", "iat", "exp", "finalidade", "impressao"]},
        )
        if conteudo["finalidade"] != FINALIDADE_REDEFINIR_SENHA:
            raise ValueError("finalidade diferente")
        impressao = conteudo["impressao"]
        if (
            not isinstance(impressao, str)
            or len(impressao) != TAMANHO_IMPRESSAO
            or any(c not in "0123456789abcdef" for c in impressao)
        ):
            raise ValueError("impressão inválida")
        return str(uuid.UUID(conteudo["sub"])), conteudo["impressao"]
    except (jwt.PyJWTError, ValueError, TypeError) as erro:
        raise RegraViolada(MENSAGEM_REDEFINICAO_INVALIDA) from erro
