"""Classe base de todos os repositórios.

Um repositório por tabela. O repositório só fala com o banco: ele não decide
regra de negócio, que é papel do serviço.

Todo SQL usa parâmetros (%s), nunca junção de texto. É isso que impede
injeção de SQL.
"""

from __future__ import annotations

from typing import Any, Sequence

import psycopg

from app.erros_banco import traduzir_erro

Parametros = Sequence[Any] | None
Linha = dict[str, Any]


class RepositorioBase:
    """Guarda a conexão e concentra o acesso ao banco."""

    def __init__(self, conexao: psycopg.Connection) -> None:
        self.conexao = conexao

    def _buscar_um(self, sql: str, parametros: Parametros = None) -> Linha | None:
        """Devolve a primeira linha, ou None se não houver nenhuma."""
        with self._cursor() as cursor:
            cursor.execute(sql, parametros)
            return cursor.fetchone()

    def _buscar_varios(self, sql: str, parametros: Parametros = None) -> list[Linha]:
        """Devolve todas as linhas encontradas."""
        with self._cursor() as cursor:
            cursor.execute(sql, parametros)
            return cursor.fetchall()

    def _executar(self, sql: str, parametros: Parametros = None) -> int:
        """Executa um comando e devolve quantas linhas foram afetadas."""
        with self._cursor() as cursor:
            cursor.execute(sql, parametros)
            return cursor.rowcount

    def _executar_retornando(self, sql: str, parametros: Parametros = None) -> Linha | None:
        """Executa um comando com RETURNING e devolve a linha gerada."""
        with self._cursor() as cursor:
            cursor.execute(sql, parametros)
            return cursor.fetchone()

    def _cursor(self):
        try:
            return _CursorTraduzido(self.conexao.cursor())
        except psycopg.Error as erro:
            raise traduzir_erro(erro) from erro


class _CursorTraduzido:
    """Envolve o cursor do psycopg para traduzir os erros do banco.

    Assim, qualquer repositório levanta erros de negócio, e não erros do
    driver, e a camada de rotas não precisa conhecer o PostgreSQL.
    """

    def __init__(self, cursor: psycopg.Cursor) -> None:
        self._cursor = cursor

    def __enter__(self) -> "_CursorTraduzido":
        self._cursor.__enter__()
        return self

    def __exit__(self, *args) -> None:
        self._cursor.__exit__(*args)

    def execute(self, sql: str, parametros: Parametros = None) -> None:
        try:
            self._cursor.execute(sql, parametros)
        except psycopg.Error as erro:
            raise traduzir_erro(erro) from erro

    def fetchone(self) -> Linha | None:
        return self._cursor.fetchone()

    def fetchall(self) -> list[Linha]:
        return self._cursor.fetchall()

    @property
    def rowcount(self) -> int:
        return self._cursor.rowcount
