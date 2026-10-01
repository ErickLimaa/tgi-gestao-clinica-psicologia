"""Cifragem de dados sensíveis com Fernet.

Usada para o refresh token do Google (Etapa 10) e, na Etapa 7, para os dados
clínicos. As colunas bytea do banco recebem o conteúdo já cifrado, e a chave
nunca fica no banco.

As chaves vêm de CHAVES_CRIPTOGRAFIA, separadas por vírgula. Com MultiFernet,
a primeira chave cifra e todas decifram. Para trocar de chave, a nova entra na
frente e a antiga continua na lista até todo dado ser cifrado de novo.

A chave nunca é gerada automaticamente: ver o comentário em app/config.py.
"""

from __future__ import annotations

from cryptography.fernet import Fernet, InvalidToken, MultiFernet

from app import config as modulo_config


class ErroCriptografia(Exception):
    """Falha de configuração ou de chave. Não é erro de negócio: vira 500."""


def _multifernet(chaves: tuple[str, ...] | None = None) -> MultiFernet:
    chaves = chaves if chaves is not None else modulo_config.config.chaves_criptografia
    if not chaves:
        raise ErroCriptografia(
            "CHAVES_CRIPTOGRAFIA não está configurada: não é possível cifrar nem decifrar dados."
        )
    return MultiFernet([Fernet(chave.encode("ascii")) for chave in chaves])


def cifrar(dado: bytes, *, chaves: tuple[str, ...] | None = None) -> bytes:
    return _multifernet(chaves).encrypt(dado)


def decifrar(cifrado: bytes, *, chaves: tuple[str, ...] | None = None) -> bytes:
    try:
        return _multifernet(chaves).decrypt(bytes(cifrado))
    except InvalidToken as erro:
        raise ErroCriptografia(
            "Não foi possível decifrar o dado: nenhuma das chaves configuradas serve."
        ) from erro
