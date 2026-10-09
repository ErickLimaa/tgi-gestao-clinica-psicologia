"""Nome de paciente digitado sem @ na pergunta (F8, DF8-9). Funções puras.

A pergunta só pode citar paciente pela menção (@P1). Antes de chamar o modelo,
o serviço compara a pergunta com os nomes de todos os pacientes, ativos e
inativos (nome completo e nome social). A comparação:

- ignora maiúsculas e acentos;
- descarta palavras de até 2 letras ("da", "de", "dos", "e");
- só considera duas palavras seguidas do nome: "Maria Silva" casa com
  "Maria da Silva Souza". Uma palavra sozinha não bloqueia, para não recusar à
  toa perguntas com palavras comuns.

Limitação conhecida: nome social de uma palavra só não é bloqueado, porque uma
palavra sozinha nunca bloqueia.

Nada daqui grava ou registra: o nome achado não vai para o log.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable

TAMANHO_MINIMO_DA_PALAVRA = 3

_MARCADOR = re.compile(r"@?\bP\d{1,3}\b", re.IGNORECASE)
_PALAVRA = re.compile(r"[a-z]+")


def palavras(texto: str) -> list[str]:
    """As palavras do texto, sem acento, em minúsculas e sem as de até 2 letras."""
    sem_acento = unicodedata.normalize("NFKD", texto)
    sem_acento = "".join(c for c in sem_acento if not unicodedata.combining(c))
    return [p for p in _PALAVRA.findall(sem_acento.casefold()) if len(p) >= TAMANHO_MINIMO_DA_PALAVRA]


def pares(texto: str) -> set[tuple[str, str]]:
    """Os pares de palavras seguidas, já sem as palavras curtas."""
    lista = palavras(texto)
    return set(zip(lista, lista[1:]))


def pares_dos_nomes(nomes: Iterable[str | None]) -> set[tuple[str, str]]:
    conjunto: set[tuple[str, str]] = set()
    for nome in nomes:
        if nome:
            conjunto |= pares(nome)
    return conjunto


def cita_nome_sem_mencao(pergunta: str, nomes: Iterable[str | None]) -> bool:
    """Verdadeiro se a pergunta, sem as menções (@P1), tem duas palavras seguidas de
    algum nome."""
    sem_marcadores = _MARCADOR.sub(" ", pergunta)
    return not pares(sem_marcadores).isdisjoint(pares_dos_nomes(nomes))
