"""Repositório da tabela log_auditoria.

A tabela só aceita inclusão: os triggers do banco recusam alteração e
exclusão, inclusive vindas da aplicação. Por isso aqui só existem o registrar,
usado por todos os serviços, e a consulta da Etapa 9.
"""

from __future__ import annotations

from datetime import datetime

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

# Consulta do log (Etapa 9). Ordem do mais recente para o mais antigo, pelo id,
# com paginação por cursor (id < antes_de), sem OFFSET e sem contagem.
# O LEFT JOIN traz só nome e e-mail de quem fez a ação: login_falho não tem
# usuário. O registro afetado fica só como entidade e entidade_id (D-E9-3).
# host(ip) devolve o endereço como texto, sem a máscara.
SQL_LISTAR = """
    SELECT l.id, l.ocorrido_em, l.acao, l.entidade, l.entidade_id, l.origem,
           host(l.ip) AS ip,
           l.usuario_id, u.nome AS usuario_nome, u.email AS usuario_email
      FROM log_auditoria l
      LEFT JOIN usuario u ON u.id = l.usuario_id
     WHERE (%s::bigint IS NULL OR l.id < %s)
       AND (%s::uuid IS NULL OR l.usuario_id = %s)
       AND (%s::text IS NULL OR l.acao = %s)
       AND (%s::text IS NULL OR l.entidade = %s)
       AND (%s::uuid IS NULL OR l.entidade_id = %s)
       AND (%s::text IS NULL OR l.origem = %s)
       AND (%s::timestamptz IS NULL OR l.ocorrido_em >= %s)
       AND (%s::timestamptz IS NULL OR l.ocorrido_em < %s)
     ORDER BY l.id DESC
     LIMIT %s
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

    def listar(
        self,
        *,
        limite: int,
        antes_de: int | None = None,
        usuario_id: str | None = None,
        acao: str | None = None,
        entidade: str | None = None,
        entidade_id: str | None = None,
        origem: str | None = None,
        de: datetime | None = None,
        ate: datetime | None = None,
    ) -> list[Linha]:
        """Linhas com id menor que antes_de, da mais recente para a mais antiga."""
        return self._buscar_varios(
            SQL_LISTAR,
            (
                antes_de, antes_de,
                usuario_id, usuario_id,
                acao, acao,
                entidade, entidade,
                entidade_id, entidade_id,
                origem, origem,
                de, de,
                ate, ate,
                limite,
            ),
        )
