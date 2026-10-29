"""Defesa do texto da segunda chamada ao modelo (0.25.0). Funções puras, sem banco.

No teste real, a pergunta "@P1 quantas sessões ela participou?" voltou com
dezenas de linhas só com reticências, um "The..." e "Desculpe, parece que houve
um erro. Vou tentar novamente.", e a tela mostrou o texto como veio. O backend
não confia no modelo: tira as linhas vazias ou só com reticências e, se o texto
ficar vazio, cortado pelo limite de tokens, longo demais ou com frase de erro ou
de nova tentativa, troca tudo pelo TEXTO_CONFIRA_O_QUADRO. O quadro de dados
não muda.
"""

from __future__ import annotations

import re
import unicodedata

TEXTO_CONFIRA_O_QUADRO = "Confira o resultado no quadro abaixo."

# Limite da segunda chamada, enviado como max_completion_tokens. No gpt-oss, o
# raciocínio conta dentro dele (conferido na chamada real: com 40 tokens, 38
# foram de raciocínio, o content veio vazio e o finish_reason, "length").
LIMITE_TOKENS_SEGUNDA_CHAMADA = 1024

# Limite do texto, depois da limpeza. As respostas normais têm uma ou duas frases.
LIMITE_CARACTERES = 600

# Frases de erro ou de nova tentativa, sem acento e em minúsculas. Só frases,
# nunca a palavra "erro" sozinha, para não trocar respostas válidas.
FRASES_DE_ERRO = (
    "houve um erro",
    "ocorreu um erro",
    "deu um erro",
    "parece que houve",
    "vou tentar novamente",
    "vou tentar de novo",
    "tentar novamente",
    "tentar de novo",
)

# Motivos da troca, que vão para o log (nunca o texto do modelo)
VAZIA = "vazia"
CORTADA = "cortada"
LONGA = "longa"
FRASE_DE_ERRO = "frase_de_erro"

# Linha só com pontos, reticências e espaços
_LINHA_DE_RETICENCIAS = re.compile(r"[\s.…]*")


def limpar(texto: str | None) -> str:
    """Tira as linhas vazias ou só com reticências e os espaços das pontas."""
    linhas = (texto or "").splitlines()
    return "\n".join(
        linha.strip() for linha in linhas if not _LINHA_DE_RETICENCIAS.fullmatch(linha)
    ).strip()


def _sem_acento(texto: str) -> str:
    decomposto = unicodedata.normalize("NFD", texto.lower())
    return "".join(letra for letra in decomposto if not unicodedata.combining(letra))


def motivo_da_troca(texto_limpo: str, finish_reason: str | None) -> str | None:
    """O motivo para trocar o texto pelo fixo, ou None se o texto serve."""
    if not texto_limpo:
        return VAZIA
    if finish_reason == "length":
        return CORTADA
    if len(texto_limpo) > LIMITE_CARACTERES:
        return LONGA
    normalizado = _sem_acento(texto_limpo)
    if any(frase in normalizado for frase in FRASES_DE_ERRO):
        return FRASE_DE_ERRO
    return None
