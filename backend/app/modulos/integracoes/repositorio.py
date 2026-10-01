"""Repositório da tabela integracao_google.

Só SQL, sempre com parâmetros. O refresh token chega aqui já cifrado: este
repositório nunca vê o token em texto.
"""

from __future__ import annotations

from datetime import datetime

from app.base.repositorio import Linha, RepositorioBase

COLUNAS = (
    "id, usuario_id, google_calendar_id, refresh_token_cifrado, ativa, conectada_em, "
    "criado_em, atualizado_em"
)

SQL_BUSCAR_POR_USUARIO = f"SELECT {COLUNAS} FROM integracao_google WHERE usuario_id = %s"

SQL_INSERIR = f"""
    INSERT INTO integracao_google (usuario_id, google_calendar_id, refresh_token_cifrado)
    VALUES (%s, %s, %s)
    RETURNING {COLUNAS}
"""

SQL_RECONECTAR = f"""
    UPDATE integracao_google
       SET google_calendar_id = %s, refresh_token_cifrado = %s, ativa = true,
           conectada_em = now(), atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS}
"""

SQL_DESATIVAR = f"""
    UPDATE integracao_google
       SET ativa = false, atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS}
"""


class RepositorioIntegracaoGoogle(RepositorioBase):
    def buscar_por_usuario(self, usuario_id: str) -> Linha | None:
        return self._buscar_um(SQL_BUSCAR_POR_USUARIO, (usuario_id,))

    def inserir(self, usuario_id: str, google_calendar_id: str, token_cifrado: bytes) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR, (usuario_id, google_calendar_id, token_cifrado)
        )

    def reconectar(
        self, integracao_id: str, atualizado_em: datetime, google_calendar_id: str,
        token_cifrado: bytes,
    ) -> Linha | None:
        """Devolve None se o atualizado_em não bater (alteração simultânea)."""
        return self._executar_retornando(
            SQL_RECONECTAR, (google_calendar_id, token_cifrado, integracao_id, atualizado_em)
        )

    def desativar(self, integracao_id: str, atualizado_em: datetime) -> Linha | None:
        """Devolve None se o atualizado_em não bater (alteração simultânea)."""
        return self._executar_retornando(SQL_DESATIVAR, (integracao_id, atualizado_em))
