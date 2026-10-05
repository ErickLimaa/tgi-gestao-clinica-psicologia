"""Repositório da tabela interacao_ia.

Só metadados: tipo de uso, função chamada, modelo, resultado, datas e tokens.
A tabela não tem coluna para a pergunta nem para a resposta, de propósito, e
nada da conversa passa por aqui.

A tabela não tem atualizado_em. A decisão de uma sugestão parte de uma linha
lida com FOR UPDATE, e o filtro de resultado pendente no UPDATE é uma segunda
barreira, como nas transições da agenda.
"""

from __future__ import annotations

from datetime import datetime

from app.base.repositorio import Linha, RepositorioBase

COLUNAS = (
    "id, usuario_id, tipo_uso, funcao_chamada, modelo, solicitado_em, resultado, "
    "decidido_em, tokens_entrada, tokens_saida"
)

# Relógio do banco: o solicitado_em vem daqui, e o decidido_em, do now() da
# decisão. Os dois do mesmo relógio, o ck_interacao_ia_ordem nunca falha por
# diferença entre o relógio do servidor da API e o do banco.
SQL_AGORA = "SELECT now() AS agora"

# O resultado vai sempre explícito: o DEFAULT 'pendente' não passa no CHECK
# para consulta_gestao.
SQL_INSERIR = f"""
    INSERT INTO interacao_ia (
        usuario_id, tipo_uso, funcao_chamada, modelo, solicitado_em, resultado,
        tokens_entrada, tokens_saida
    )
    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
    RETURNING {COLUNAS}
"""

SQL_BUSCAR_PARA_ATUALIZAR = f"SELECT {COLUNAS} FROM interacao_ia WHERE id = %s FOR UPDATE"

SQL_REGISTRAR_DECISAO = f"""
    UPDATE interacao_ia
       SET resultado = %s, decidido_em = now()
     WHERE id = %s AND resultado = 'pendente'
    RETURNING {COLUNAS}
"""


class RepositorioInteracaoIa(RepositorioBase):
    def agora(self) -> datetime:
        return self._buscar_um(SQL_AGORA)["agora"]

    def inserir(
        self,
        *,
        usuario_id: str,
        tipo_uso: str,
        funcao_chamada: str | None,
        modelo: str,
        solicitado_em: datetime,
        resultado: str,
        tokens_entrada: int | None,
        tokens_saida: int | None,
    ) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR,
            (
                usuario_id, tipo_uso, funcao_chamada, modelo, solicitado_em, resultado,
                tokens_entrada, tokens_saida,
            ),
        )

    def buscar_para_atualizar(self, interacao_id: str) -> Linha | None:
        """Lê a interação e bloqueia a linha até o fim da transação."""
        return self._buscar_um(SQL_BUSCAR_PARA_ATUALIZAR, (interacao_id,))

    def registrar_decisao(self, interacao_id: str, resultado: str) -> Linha | None:
        """Aprovado, aprovado com edição ou descartado. None se já não estava pendente."""
        return self._executar_retornando(SQL_REGISTRAR_DECISAO, (resultado, interacao_id))
