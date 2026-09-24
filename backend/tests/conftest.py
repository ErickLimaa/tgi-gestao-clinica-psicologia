"""Preparação dos testes que usam banco de dados.

Cada execução cria um schema temporário no banco configurado em DATABASE_URL,
roda o 001_criacao_banco.sql dentro dele e apaga tudo no fim. Assim os testes
rodam contra o banco de verdade, com os triggers e restrições reais, sem sujar
o schema principal e sem precisar criar um banco novo.

Sem DATABASE_URL configurada, estes testes são ignorados, e os demais rodam
normalmente.
"""

from __future__ import annotations

import os
import uuid
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parent.parent
ARQUIVO_SQL = RAIZ / "sql" / "001_criacao_banco.sql"

TABELAS = (
    "log_auditoria",
    "pagamento",
    "cobranca",
    "interacao_ia",
    "sessao_adendo",
    "sessao",
    "prontuario_encerramento",
    "prontuario",
    "agendamento",
    "responsavel_legal",
    "paciente",
    "integracao_google",
    "horario_atendimento",
    "configuracao_atendimento",
    "usuario",
)


@pytest.fixture(scope="session")
def url_banco() -> str:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        pytest.skip("DATABASE_URL não configurada: testes de banco ignorados.")
    return url


@pytest.fixture(scope="session")
def schema_de_teste(url_banco: str):
    """Cria o schema temporário, roda o script do banco e apaga no fim."""
    import psycopg

    nome = f"teste_{uuid.uuid4().hex[:8]}"
    script = ARQUIVO_SQL.read_text(encoding="utf-8")

    with psycopg.connect(url_banco, autocommit=True) as conexao:
        conexao.execute(f'CREATE SCHEMA "{nome}"')

    try:
        with psycopg.connect(
            url_banco, autocommit=True, options=f"-c search_path={nome}"
        ) as conexao:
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
            cursor.execute(f"TRUNCATE {', '.join(TABELAS)} RESTART IDENTITY CASCADE")
        conexao.commit()
        conexao.close()
