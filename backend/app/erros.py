"""Erros de negócio do backend.

Cada erro carrega o código HTTP que o cliente deve receber. O tratador
registrado em ``app.main`` converte qualquer um deles na resposta JSON
``{"detalhe": "..."}``.

A conversão dos erros do PostgreSQL (SQLSTATE) está em ``app.erros_banco``.
"""

from __future__ import annotations


class ErroNegocio(Exception):
    """Base de todos os erros previstos pelas regras do sistema.

    Os extras são campos estruturados que vão no corpo da resposta ao lado do
    ``detalhe``, como a lista de ocorrências recusadas de uma série (D-E6-6).
    """

    status_http = 400

    def __init__(self, mensagem: str, extras: dict | None = None) -> None:
        super().__init__(mensagem)
        self.mensagem = mensagem
        self.extras = extras or {}


class NaoAutenticado(ErroNegocio):
    """Falta credencial válida (401)."""

    status_http = 401


class AcessoNegado(ErroNegocio):
    """O usuário está autenticado, mas não pode fazer isso (403)."""

    status_http = 403


class NaoEncontrado(ErroNegocio):
    """O registro pedido não existe (404)."""

    status_http = 404


class Conflito(ErroNegocio):
    """Conflito com o estado atual dos dados (409).

    Exemplos: horário já ocupado, registro imutável, edição simultânea.
    """

    status_http = 409


class RegraViolada(ErroNegocio):
    """Os dados são válidos em forma, mas ferem uma regra de negócio (422)."""

    status_http = 422


class BancoIndisponivel(ErroNegocio):
    """Não foi possível falar com o banco de dados (503)."""

    status_http = 503


class ServicoIndisponivel(ErroNegocio):
    """Um serviço externo, como o Google, não está configurado ou não respondeu (503)."""

    status_http = 503
