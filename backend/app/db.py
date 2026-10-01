"""Conexão e transação com o PostgreSQL.

Decisões que este arquivo aplica:
- psycopg 3 com SQL explícito, sem ORM (D1);
- código síncrono (D3);
- sem pool de conexões por enquanto: uma conexão por requisição (B3 adiada);
- nenhuma chamada externa acontece com transação aberta.
"""

from __future__ import annotations

from contextlib import contextmanager
from typing import Annotated, Iterator

import psycopg
from fastapi import Depends
from psycopg.rows import dict_row

from app.config import config
from app.erros import BancoIndisponivel
from app.erros_banco import traduzir_erro


def _opcoes_de_schema(schema: str) -> dict[str, str]:
    """Faz a conexão enxergar primeiro o schema informado.

    Em produção o schema é o padrão (public). Nos testes, cada execução usa
    um schema temporário, o que permite testar contra o banco de verdade.
    """
    return {"options": f"-c search_path={schema}"} if schema else {}


def criar_conexao(url: str | None = None, schema: str | None = None) -> psycopg.Connection:
    """Abre uma conexão. As linhas voltam como dicionário."""
    url = url if url is not None else config.database_url
    if not url:
        raise BancoIndisponivel("DATABASE_URL não está configurada.")

    schema = schema if schema is not None else config.db_schema
    try:
        return psycopg.connect(url, row_factory=dict_row, **_opcoes_de_schema(schema))
    except psycopg.Error as erro:
        raise traduzir_erro(erro) from erro


@contextmanager
def transacao(url: str | None = None, schema: str | None = None) -> Iterator[psycopg.Connection]:
    """Abre conexão e transação.

    Ao sair do bloco sem erro, faz commit. Com erro, desfaz tudo e traduz o
    erro do banco em erro de negócio. A conexão é sempre fechada.
    """
    conexao = criar_conexao(url, schema)
    try:
        with conexao:
            yield conexao
    except psycopg.Error as erro:
        raise traduzir_erro(erro) from erro
    finally:
        conexao.close()


def banco_disponivel() -> bool:
    """Checa se o banco responde. Usada pela rota de saúde."""
    if not config.tem_banco:
        return False
    try:
        conexao = criar_conexao()
    except Exception:
        return False
    try:
        with conexao:
            conexao.execute("SELECT 1")
        return True
    except Exception:
        return False
    finally:
        conexao.close()


def obter_conexao() -> Iterator[psycopg.Connection]:
    """Dependência do FastAPI: uma transação por requisição."""
    with transacao() as conexao:
        yield conexao


# Conexão da requisição, para usar nas rotas: `conexao: Conexao`.
#
# O scope="function" (FastAPI 0.121 ou posterior, fixado no requirements.txt)
# faz o commit acontecer logo que a função da rota termina, ANTES de a resposta
# ser montada (D-E10-5). Sem ele, o commit rodaria depois de a resposta ficar
# pronta: um commit que falhasse chegaria ao cliente como sucesso, e o cliente
# poderia fazer a requisição seguinte antes de o dado estar gravado.
#
# Mesmo assim, o commit é depois do corpo da rota. Quem precisa chamar um
# serviço externo depois do commit usa ServicoBase.efetivar() (regra 5).
Conexao = Annotated[psycopg.Connection, Depends(obter_conexao, scope="function")]
