"""Configuração do backend, lida de variáveis de ambiente.

Nenhuma biblioteca externa é usada aqui: apenas a biblioteca padrão do Python.
Se existir um arquivo .env na pasta do backend, ele é lido na inicialização,
sem sobrescrever variáveis que já estejam definidas no sistema.
"""

from __future__ import annotations

import logging
import os
import secrets
from dataclasses import dataclass
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

AMBIENTES_VALIDOS = ("desenvolvimento", "producao")

PADROES = {
    "AMBIENTE": "desenvolvimento",
    "FUSO_HORARIO": "America/Sao_Paulo",
    "CORS_ORIGENS": "http://localhost:5173",
    "DATABASE_URL": "",
    "DB_SCHEMA": "",
    "JWT_SEGREDO": "",
    "JWT_EXPIRACAO_MINUTOS": "60",
    "VALIDAR_DIGITO_CPF": "false",
}

log = logging.getLogger(__name__)

ARQUIVO_ENV = Path(__file__).resolve().parent.parent / ".env"


def carregar_env(caminho: Path = ARQUIVO_ENV) -> None:
    """Lê um arquivo .env simples, no formato CHAVE=valor.

    Linhas em branco e começadas com # são ignoradas. Variáveis já definidas
    no ambiente têm prioridade, então o .env nunca sobrescreve o sistema.
    """
    if not caminho.is_file():
        return
    for linha in caminho.read_text(encoding="utf-8").splitlines():
        linha = linha.strip()
        if not linha or linha.startswith("#") or "=" not in linha:
            continue
        chave, valor = linha.split("=", 1)
        chave = chave.strip()
        valor = valor.strip().strip('"').strip("'")
        if chave and chave not in os.environ:
            os.environ[chave] = valor


@dataclass(frozen=True)
class Config:
    """Valores de configuração já validados."""

    ambiente: str
    fuso_horario: str
    cors_origens: tuple[str, ...]
    database_url: str
    db_schema: str
    jwt_segredo: str
    jwt_expiracao_minutos: int
    # Liga a conferência do dígito verificador do CPF (D-E5-4). Desligada, vale
    # só a regra do banco, de 11 dígitos, o que permite usar CPFs inventados.
    validar_digito_cpf: bool = False

    @property
    def em_desenvolvimento(self) -> bool:
        return self.ambiente == "desenvolvimento"

    @property
    def fuso(self) -> ZoneInfo:
        """Fuso horário da clínica, usado nos cálculos de agenda."""
        return ZoneInfo(self.fuso_horario)

    @property
    def tem_banco(self) -> bool:
        return bool(self.database_url)


def _texto(variaveis: dict[str, str], nome: str) -> str:
    valor = variaveis.get(nome, PADROES[nome]).strip()
    return valor or PADROES[nome]


def carregar(variaveis: dict[str, str] | None = None) -> Config:
    """Lê e valida a configuração.

    Recebe um dicionário de variáveis para facilitar os testes. Sem argumento,
    usa as variáveis de ambiente do processo, depois de ler o .env.
    """
    if variaveis is None:
        carregar_env()
        variaveis = dict(os.environ)

    ambiente = _texto(variaveis, "AMBIENTE")
    if ambiente not in AMBIENTES_VALIDOS:
        raise ValueError(
            f"AMBIENTE inválido: {ambiente!r}. Use um destes: {', '.join(AMBIENTES_VALIDOS)}."
        )

    fuso_horario = _texto(variaveis, "FUSO_HORARIO")
    try:
        ZoneInfo(fuso_horario)
    except (ZoneInfoNotFoundError, ValueError) as erro:
        raise ValueError(f"FUSO_HORARIO inválido: {fuso_horario!r}.") from erro

    origens = tuple(
        parte.strip() for parte in _texto(variaveis, "CORS_ORIGENS").split(",") if parte.strip()
    )
    if not origens:
        raise ValueError("CORS_ORIGENS não pode ficar vazio.")

    database_url = _texto(variaveis, "DATABASE_URL")
    if database_url and not database_url.startswith(("postgresql://", "postgres://")):
        raise ValueError(
            "DATABASE_URL inválida: precisa começar com postgresql:// ou postgres://."
        )
    if ambiente == "producao" and not database_url:
        raise ValueError("DATABASE_URL é obrigatória quando AMBIENTE=producao.")

    db_schema = _texto(variaveis, "DB_SCHEMA")
    if db_schema and not db_schema.replace("_", "").isalnum():
        raise ValueError(f"DB_SCHEMA inválido: {db_schema!r}. Use letras, números e underline.")

    jwt_segredo = _texto(variaveis, "JWT_SEGREDO")
    if not jwt_segredo:
        if ambiente == "producao":
            raise ValueError("JWT_SEGREDO é obrigatório quando AMBIENTE=producao.")
        jwt_segredo = secrets.token_urlsafe(48)
        log.warning(
            "JWT_SEGREDO não definido: foi gerada uma chave aleatória. "
            "Os tokens deixam de valer a cada reinício da API."
        )

    texto_expiracao = _texto(variaveis, "JWT_EXPIRACAO_MINUTOS")
    try:
        jwt_expiracao_minutos = int(texto_expiracao)
    except ValueError:
        jwt_expiracao_minutos = 0
    if jwt_expiracao_minutos <= 0:
        raise ValueError(
            f"JWT_EXPIRACAO_MINUTOS inválido: {texto_expiracao!r}. Use um número maior que zero."
        )

    texto_cpf = _texto(variaveis, "VALIDAR_DIGITO_CPF").lower()
    if texto_cpf not in ("true", "false"):
        raise ValueError(f"VALIDAR_DIGITO_CPF inválido: {texto_cpf!r}. Use true ou false.")

    return Config(
        ambiente=ambiente,
        fuso_horario=fuso_horario,
        cors_origens=origens,
        database_url=database_url,
        db_schema=db_schema,
        jwt_segredo=jwt_segredo,
        jwt_expiracao_minutos=jwt_expiracao_minutos,
        validar_digito_cpf=texto_cpf == "true",
    )


config = carregar()
