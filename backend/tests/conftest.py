"""Preparação dos testes que usam banco de dados.

Cada execução cria um schema temporário no banco configurado em DATABASE_URL,
roda os scripts do banco dentro dele, o 001_criacao_banco.sql e as migrações
seguintes, em ordem, e apaga tudo no fim. Assim os testes
rodam contra o banco de verdade, com os triggers e restrições reais, sem sujar
o schema principal e sem precisar criar um banco novo.

Sem DATABASE_URL configurada, estes testes são ignorados, e os demais rodam
normalmente.
"""

from __future__ import annotations

import os
import smtplib
import uuid
from pathlib import Path

import httpx
import pytest

# --------------------------------------------------------------------------
# Configuração dos testes, independente do .env de quem roda
# --------------------------------------------------------------------------
# Toda variável que muda comportamento recebe aqui um valor próprio dos testes.
# Isto roda antes de qualquer import do app: como o config.py nunca sobrescreve
# uma variável que já existe no ambiente, o .env só contribui com o que NÃO
# está nesta lista, ou seja, a DATABASE_URL do banco de teste.
#
# Um teste que precise de outro valor (Google ligado, IA ligada, chave de
# criptografia, dígito do CPF) troca a configuração no próprio teste, com monkeypatch.
# test_base.py confere que esta lista cobre todas as variáveis do config.py.
CONFIGURACAO_DOS_TESTES = {
    "AMBIENTE": "desenvolvimento",
    "FUSO_HORARIO": "America/Sao_Paulo",
    "CORS_ORIGENS": "http://localhost:5173",
    "DB_SCHEMA": "",
    "JWT_SEGREDO": "segredo-dos-testes-com-tamanho-suficiente-para-hs256",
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
    "SMTP_SERVIDOR": "smtp.teste.invalid",
    "SMTP_PORTA": "465",
    "SMTP_USUARIO": "",
    "SMTP_SENHA": "",
    "EMAIL_REMETENTE_NOME": "MindCare",
    "FRONTEND_URL": "http://localhost:5173",
    "DEMO_SENHA_PSICOLOGO": "",
}
os.environ.update(CONFIGURACAO_DOS_TESTES)


# --------------------------------------------------------------------------
# Nenhum teste acessa a rede
# --------------------------------------------------------------------------
# Toda requisição HTTP real passa pelo HTTPTransport do httpx. Aqui ela falha
# na hora, antes de sair da máquina, com um erro que derruba o teste. O Google
# e o Groq simulados (MockTransport) e o cliente de teste do FastAPI não passam
# por ele.
class RedeBloqueada(AssertionError):
    """Um teste tentou fazer uma requisição de rede real."""


def _bloquear_rede(self, requisicao: httpx.Request) -> httpx.Response:
    raise RedeBloqueada(
        f"Teste tentou acessar a rede: {requisicao.method} {requisicao.url.host}. "
        "Use o Google simulado (httpx.MockTransport)."
    )


httpx.HTTPTransport.handle_request = _bloquear_rede


# O mesmo para o e-mail: nenhuma conexão SMTP sai da máquina. Os testes usam o
# enviador falso, e o enviador de verdade é testado com um SMTP_SSL simulado.
def _bloquear_smtp(*args, **kwargs):
    raise RedeBloqueada("Teste tentou abrir conexão SMTP. Use o enviador de e-mail falso.")


smtplib.SMTP.connect = _bloquear_smtp

RAIZ = Path(__file__).resolve().parent.parent
ARQUIVO_SQL = RAIZ / "sql" / "001_criacao_banco.sql"
# Os scripts do banco, na ordem em que são aplicados.
ARQUIVOS_SQL = (
    ARQUIVO_SQL,
    RAIZ / "sql" / "002_senha_provisoria.sql",
    RAIZ / "sql" / "003_psicologo_administrativo.sql",
)

# Limpeza entre testes. O TRUNCATE recria os arquivos de cada tabela, índice e
# sequência, o que no PostgreSQL para Windows custa cerca de 1,7 s para as 15
# tabelas. O DELETE em tabela quase vazia custa poucos milissegundos. Por isso
# só vão por TRUNCATE as tabelas cujos gatilhos recusam DELETE:
# - log_auditoria, sessao_adendo e prontuario_encerramento são somente de
#   inclusão (fn_somente_insercao) e recusam qualquer DELETE;
# - sessao é diferente: aceita excluir rascunho, mas o gatilho fn_sessao_regras
#   recusa excluir sessão finalizada. Um DELETE funcionaria até o primeiro teste
#   que finalizar uma sessão, e então a limpeza quebraria.
# O TRUNCATE não dispara gatilhos de linha, e o RESTART IDENTITY zera o id de
# log_auditoria, a única tabela com identidade.
TABELAS_TRUNCATE = (
    "log_auditoria",
    "sessao_adendo",
    "prontuario_encerramento",
    "sessao",
)

# As demais, em ordem de dependência: quem aponta para outra tabela vem antes dela.
TABELAS_DELETE = (
    "pagamento",
    "cobranca",
    "interacao_ia",
    "prontuario",
    "agendamento",
    "responsavel_legal",
    "paciente",
    "integracao_google",
    "horario_atendimento",
    "configuracao_atendimento",
    "usuario",
)

LIMPEZA = "; ".join(
    [f"TRUNCATE {', '.join(TABELAS_TRUNCATE)} RESTART IDENTITY"]
    + [f"DELETE FROM {tabela}" for tabela in TABELAS_DELETE]
)


@pytest.fixture(scope="session")
def url_banco() -> str:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        pytest.skip("DATABASE_URL não configurada: testes de banco ignorados.")
    return url


@pytest.fixture(scope="session")
def schema_de_teste(url_banco: str):
    """Cria o schema temporário, roda os scripts do banco e apaga no fim."""
    import psycopg

    nome = f"teste_{uuid.uuid4().hex[:8]}"
    scripts = [arquivo.read_text(encoding="utf-8") for arquivo in ARQUIVOS_SQL]

    with psycopg.connect(url_banco, autocommit=True) as conexao:
        conexao.execute(f'CREATE SCHEMA "{nome}"')

    try:
        with psycopg.connect(
            url_banco, autocommit=True, options=f"-c search_path={nome}"
        ) as conexao:
            for script in scripts:
                conexao.execute(script)
        yield nome
    finally:
        with psycopg.connect(url_banco, autocommit=True) as conexao:
            conexao.execute(f'DROP SCHEMA IF EXISTS "{nome}" CASCADE')


@pytest.fixture
def conexao(url_banco: str, schema_de_teste: str):
    """Conexão pronta para o teste, com o schema temporário no caminho.

    No fim de cada teste as tabelas são esvaziadas, para um teste não
    interferir no outro.
    """
    from app.db import criar_conexao

    conexao = criar_conexao(url_banco, schema_de_teste)
    try:
        yield conexao
    finally:
        conexao.rollback()
        with conexao.cursor() as cursor:
            # Um comando só, para ser uma única ida e volta ao servidor.
            cursor.execute(LIMPEZA)
        conexao.commit()
        conexao.close()
