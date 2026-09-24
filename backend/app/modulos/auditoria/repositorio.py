"""Repositório da tabela log_auditoria.

A tabela só aceita inclusão: os triggers do banco recusam alteração e
exclusão, inclusive vindas da aplicação. Por isso aqui só existe o registrar.
"""

from __future__ import annotations

from app.base.repositorio import Linha, RepositorioBase

ACOES = ("login", "login_falho", "visualizar", "criar", "editar", "excluir", "exportar")

ENTIDADES = (
    "usuario",
    "configuracao_atendimento",
    "horario_atendimento",
    "paciente",
    "responsavel_legal",
    "agendamento",
    "prontuario",
    "prontuario_encerramento",
    "sessao",
    "sessao_adendo",
    "cobranca",
    "pagamento",
    "integracao_google",
    "interacao_ia",
    "log_auditoria",
)

ORIGENS = ("interface", "assistente_ia")

SQL_REGISTRAR = """
    INSERT INTO log_auditoria (usuario_id, acao, entidade, entidade_id, origem, ip)
    VALUES (%s, %s, %s, %s, %s, %s)
    RETURNING id, usuario_id, acao, entidade, entidade_id, origem, ocorrido_em, ip
"""


class RepositorioAuditoria(RepositorioBase):
    def registrar(
        self,
        *,
        usuario_id: str | None,
        acao: str,
        entidade: str,
        entidade_id: str | None = None,
        origem: str = "interface",
        ip: str | None = None,
    ) -> Linha:
        """Grava uma linha no log. Nunca guarda conteúdo dos registros."""
        return self._executar_retornando(
            SQL_REGISTRAR,
            (usuario_id, acao, entidade, entidade_id, origem, ip),
        )
