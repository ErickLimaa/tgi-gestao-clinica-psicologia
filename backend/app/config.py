"""Configuração do backend, lida de variáveis de ambiente.

Nenhuma biblioteca externa é usada aqui: apenas a biblioteca padrão do Python.
Se existir um arquivo .env na pasta do backend, ele é lido na inicialização,
sem sobrescrever variáveis que já estejam definidas no sistema.
"""

from __future__ import annotations

import base64
import binascii
import logging
import os
import secrets
from dataclasses import dataclass, field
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
    "JWT_EXPIRACAO_MINUTOS": "30",
    "JWT_LIMITE_SESSAO_HORAS": "12",
    "VALIDAR_DIGITO_CPF": "false",
    "GOOGLE_CLIENT_ID": "",
    "GOOGLE_CLIENT_SECRET": "",
    "GOOGLE_REDIRECT_URI": "http://localhost:8000/api/integracoes/google/callback",
    "CHAVES_CRIPTOGRAFIA": "",
    "IA_URL_BASE": "https://api.groq.com/openai/v1",
    "IA_CHAVE_API": "",
    "IA_MODELO": "openai/gpt-oss-120b",
    "SMTP_SERVIDOR": "smtp.gmail.com",
    "SMTP_PORTA": "465",
    "SMTP_USUARIO": "",
    "SMTP_SENHA": "",
    "EMAIL_REMETENTE_NOME": "MindCare",
    "FRONTEND_URL": "http://localhost:5173",
    "DEMO_SENHA_PSICOLOGO": "",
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
    # Validade do token e tempo de inatividade (DF4-6, revisão da D2): o token é
    # renovado enquanto há uso, e um token esquecido morre nesse prazo.
    jwt_expiracao_minutos: int
    # Limite absoluto da sessão, contado do login: depois dele, a renovação é
    # recusada e é preciso entrar de novo, mesmo com uso contínuo.
    jwt_limite_sessao_horas: int = 12
    # Liga a conferência do dígito verificador do CPF (D-E5-4). Desligada, vale
    # só a regra do banco, de 11 dígitos, o que permite usar CPFs inventados.
    validar_digito_cpf: bool = False
    # Cliente OAuth do Google (Etapa 10). Sem os dois, a integração fica
    # desligada, e o resto do sistema funciona normalmente.
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = PADROES["GOOGLE_REDIRECT_URI"]
    # Chaves Fernet. A primeira cifra; todas decifram. Nunca geradas aqui.
    chaves_criptografia: tuple[str, ...] = ()
    # Assistente de IA (Etapa 11): API compatível com OpenAI, provedor Groq.
    # Sem a chave, as rotas do assistente respondem 503, e o resto funciona.
    ia_url_base: str = PADROES["IA_URL_BASE"]
    ia_chave_api: str = ""
    ia_modelo: str = PADROES["IA_MODELO"]
    # E-mail da recuperação de senha (etapa RS): conta Gmail do sistema, com
    # senha de app, por SMTP com SSL desde o início. Sem usuário e senha, o
    # pedido de recuperação responde 503, e o resto funciona.
    smtp_servidor: str = PADROES["SMTP_SERVIDOR"]
    smtp_porta: int = int(PADROES["SMTP_PORTA"])
    smtp_usuario: str = ""
    smtp_senha: str = ""
    email_remetente_nome: str = PADROES["EMAIL_REMETENTE_NOME"]
    # Base do link enviado no e-mail, sem barra no fim
    frontend_url: str = PADROES["FRONTEND_URL"]
    # Senha do psicólogo de demonstração, usada só pelo python -m app.dados_demo
    # (Etapa 12.1). Opcional para o resto do sistema. Fora do repr, para nunca
    # aparecer se a configuração for exibida.
    demo_senha_psicologo: str = field(default="", repr=False)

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

    @property
    def google_configurado(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret)

    @property
    def ia_configurada(self) -> bool:
        return bool(self.ia_chave_api)

    @property
    def email_configurado(self) -> bool:
        return bool(self.smtp_usuario and self.smtp_senha)


def _texto(variaveis: dict[str, str], nome: str) -> str:
    valor = variaveis.get(nome, PADROES[nome]).strip()
    return valor or PADROES[nome]


def _chave_fernet_valida(chave: str) -> bool:
    """Chave Fernet: 32 bytes em base64 seguro para URL. Só confere o formato."""
    try:
        return len(base64.urlsafe_b64decode(chave.encode("ascii"))) == 32
    except (binascii.Error, ValueError, UnicodeEncodeError):
        return False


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

    texto_limite = _texto(variaveis, "JWT_LIMITE_SESSAO_HORAS")
    try:
        jwt_limite_sessao_horas = int(texto_limite)
    except ValueError:
        jwt_limite_sessao_horas = 0
    if jwt_limite_sessao_horas <= 0:
        raise ValueError(
            f"JWT_LIMITE_SESSAO_HORAS inválido: {texto_limite!r}. Use um número maior que zero."
        )
    if jwt_limite_sessao_horas * 60 < jwt_expiracao_minutos:
        raise ValueError(
            "JWT_LIMITE_SESSAO_HORAS não pode ser menor que a validade do token "
            "(JWT_EXPIRACAO_MINUTOS)."
        )

    texto_cpf = _texto(variaveis, "VALIDAR_DIGITO_CPF").lower()
    if texto_cpf not in ("true", "false"):
        raise ValueError(f"VALIDAR_DIGITO_CPF inválido: {texto_cpf!r}. Use true ou false.")

    # Diferente do JWT_SEGREDO, a chave de criptografia NUNCA é gerada aqui. Um
    # token de login perdido só obriga a entrar de novo; um dado cifrado com
    # uma chave perdida fica ilegível para sempre. Sem chave, a aplicação sobe
    # em desenvolvimento, e cifrar ou decifrar falha com erro de configuração.
    chaves_criptografia = tuple(
        parte.strip() for parte in _texto(variaveis, "CHAVES_CRIPTOGRAFIA").split(",")
        if parte.strip()
    )
    if ambiente == "producao" and not chaves_criptografia:
        raise ValueError("CHAVES_CRIPTOGRAFIA é obrigatória quando AMBIENTE=producao.")
    for posicao, chave in enumerate(chaves_criptografia, start=1):
        if not _chave_fernet_valida(chave):
            raise ValueError(
                f"CHAVES_CRIPTOGRAFIA inválida: a chave {posicao} não é uma chave Fernet. "
                "Gere uma com o comando indicado no .env.example."
            )

    texto_porta = _texto(variaveis, "SMTP_PORTA")
    try:
        smtp_porta = int(texto_porta)
    except ValueError:
        smtp_porta = 0
    if not 0 < smtp_porta < 65536:
        raise ValueError(f"SMTP_PORTA inválida: {texto_porta!r}. Use um número de porta.")

    return Config(
        ambiente=ambiente,
        fuso_horario=fuso_horario,
        cors_origens=origens,
        database_url=database_url,
        db_schema=db_schema,
        jwt_segredo=jwt_segredo,
        jwt_expiracao_minutos=jwt_expiracao_minutos,
        jwt_limite_sessao_horas=jwt_limite_sessao_horas,
        validar_digito_cpf=texto_cpf == "true",
        google_client_id=_texto(variaveis, "GOOGLE_CLIENT_ID"),
        google_client_secret=_texto(variaveis, "GOOGLE_CLIENT_SECRET"),
        google_redirect_uri=_texto(variaveis, "GOOGLE_REDIRECT_URI"),
        chaves_criptografia=chaves_criptografia,
        ia_url_base=_texto(variaveis, "IA_URL_BASE").rstrip("/"),
        ia_chave_api=_texto(variaveis, "IA_CHAVE_API"),
        ia_modelo=_texto(variaveis, "IA_MODELO"),
        smtp_servidor=_texto(variaveis, "SMTP_SERVIDOR"),
        smtp_porta=smtp_porta,
        smtp_usuario=_texto(variaveis, "SMTP_USUARIO"),
        smtp_senha=_texto(variaveis, "SMTP_SENHA"),
        email_remetente_nome=_texto(variaveis, "EMAIL_REMETENTE_NOME"),
        frontend_url=_texto(variaveis, "FRONTEND_URL").rstrip("/"),
        demo_senha_psicologo=_texto(variaveis, "DEMO_SENHA_PSICOLOGO"),
    )


config = carregar()
