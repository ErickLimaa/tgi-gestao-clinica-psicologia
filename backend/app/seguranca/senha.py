"""Hash e conferência de senha com Argon2id.

Os parâmetros são os padrões do argon2-cffi. Quando eles mudarem em uma
versão futura, ``conferir`` avisa que o hash precisa ser refeito, e o login
grava o hash novo.

A senha em texto nunca é registrada em log nem devolvida em mensagem.
"""

from __future__ import annotations

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

TAMANHO_MINIMO = 10

_hasher = PasswordHasher()

# Hash de uma senha qualquer, usado quando o e-mail do login não existe.
# Conferir contra ele gasta o mesmo tempo de uma conferência real, e assim o
# tempo de resposta não revela quem tem conta no sistema.
_HASH_FICTICIO = _hasher.hash("senha-ficticia-para-igualar-o-tempo")


def problemas_da_senha(senha: str) -> list[str]:
    """Lista o que falta para a senha atender à regra. Lista vazia é senha válida."""
    faltas = []
    if len(senha) < TAMANHO_MINIMO:
        faltas.append(f"pelo menos {TAMANHO_MINIMO} caracteres")
    if not any(c.isupper() for c in senha):
        faltas.append("uma letra maiúscula")
    if not any(c.islower() for c in senha):
        faltas.append("uma letra minúscula")
    if not any(c.isdigit() for c in senha):
        faltas.append("um número")
    if not any(not c.isalnum() and not c.isspace() for c in senha):
        faltas.append("um caractere especial")
    return faltas


def validar_forca(senha: str) -> str:
    """Devolve a senha se ela atende à regra, ou levanta ValueError dizendo o que falta."""
    faltas = problemas_da_senha(senha)
    if faltas:
        raise ValueError("A senha precisa ter " + _juntar(faltas) + ".")
    return senha


def gerar_hash(senha: str) -> str:
    return _hasher.hash(senha)


def conferir(senha_hash: str, senha: str) -> tuple[bool, bool]:
    """Confere a senha contra o hash.

    Devolve (confere, precisa_refazer). O segundo só é verdadeiro quando a
    senha confere e os parâmetros do hash estão desatualizados.
    """
    try:
        _hasher.verify(senha_hash, senha)
    except (VerificationError, InvalidHashError):
        return False, False
    return True, _hasher.check_needs_rehash(senha_hash)


def gastar_tempo_de_conferencia(senha: str) -> None:
    """Faz uma conferência que sempre falha, só para igualar o tempo de resposta."""
    conferir(_HASH_FICTICIO, senha + "x")


def _juntar(itens: list[str]) -> str:
    if len(itens) == 1:
        return itens[0]
    return ", ".join(itens[:-1]) + " e " + itens[-1]
