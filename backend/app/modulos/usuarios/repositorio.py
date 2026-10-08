"""Repositório da tabela usuario.

Só SQL, sempre com parâmetros. As regras (quem pode, o que é válido) ficam
no ServicoUsuario.

A coluna senha_hash só sai daqui pelos métodos que precisam dela para
conferir a senha. As demais consultas usam COLUNAS, que não a inclui.
"""

from __future__ import annotations

from datetime import datetime

from app.base.repositorio import Linha, RepositorioBase

COLUNAS = (
    "id, nome, email, perfil, acesso_administrativo, crp, ativo, senha_provisoria, "
    "criado_em, atualizado_em"
)

SQL_BUSCAR_POR_ID = f"SELECT {COLUNAS} FROM usuario WHERE id = %s"

SQL_BUSCAR_POR_ID_PARA_ATUALIZAR = f"SELECT {COLUNAS} FROM usuario WHERE id = %s FOR UPDATE"

SQL_BUSCAR_POR_ID_COMPARTILHADO = f"SELECT {COLUNAS} FROM usuario WHERE id = %s FOR SHARE"

SQL_BUSCAR_COM_HASH_POR_EMAIL = f"SELECT {COLUNAS}, senha_hash FROM usuario WHERE email = %s"

SQL_BUSCAR_COM_HASH_PARA_ATUALIZAR = (
    f"SELECT {COLUNAS}, senha_hash FROM usuario WHERE id = %s FOR UPDATE"
)

SQL_LISTAR = f"""
    SELECT {COLUNAS}
      FROM usuario
     WHERE (%s::boolean IS NULL OR ativo = %s)
       AND (%s::text IS NULL OR perfil = %s)
     ORDER BY nome, id
"""

# Só id e nome: a lista serve a qualquer usuário logado (DF3-7).
SQL_LISTAR_PSICOLOGOS_ATIVOS = """
    SELECT id, nome
      FROM usuario
     WHERE perfil = 'psicologo' AND ativo
     ORDER BY nome, id
"""

SQL_EXISTE_ADMINISTRATIVO = (
    "SELECT EXISTS (SELECT 1 FROM usuario WHERE acesso_administrativo) AS existe"
)

SQL_INSERIR = f"""
    INSERT INTO usuario (
        nome, email, senha_hash, perfil, acesso_administrativo, crp, senha_provisoria
    )
    VALUES (%s, %s, %s, %s, %s, %s, %s)
    RETURNING {COLUNAS}
"""

SQL_ATUALIZAR_DADOS = f"""
    UPDATE usuario
       SET nome = %s, email = %s, perfil = %s, crp = %s, acesso_administrativo = %s,
           atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS}
"""

SQL_ALTERAR_ATIVO = f"""
    UPDATE usuario
       SET ativo = %s, atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS}
"""

SQL_ALTERAR_SENHA = f"""
    UPDATE usuario
       SET senha_hash = %s, senha_provisoria = %s, atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS}
"""


class RepositorioUsuario(RepositorioBase):
    def buscar_por_id(self, usuario_id: str) -> Linha | None:
        return self._buscar_um(SQL_BUSCAR_POR_ID, (usuario_id,))

    def buscar_por_id_para_atualizar(self, usuario_id: str) -> Linha | None:
        """Lê o usuário e bloqueia a linha até o fim da transação."""
        return self._buscar_um(SQL_BUSCAR_POR_ID_PARA_ATUALIZAR, (usuario_id,))

    def buscar_por_id_compartilhado(self, usuario_id: str) -> Linha | None:
        """Lê o usuário com FOR SHARE: impede que outra transação o altere até o fim desta.

        Várias leituras compartilhadas convivem; quem espera é quem usa FOR UPDATE.
        """
        return self._buscar_um(SQL_BUSCAR_POR_ID_COMPARTILHADO, (usuario_id,))

    def buscar_com_hash_por_email(self, email: str) -> Linha | None:
        """Usado só no login: traz também o senha_hash."""
        return self._buscar_um(SQL_BUSCAR_COM_HASH_POR_EMAIL, (email,))

    def buscar_com_hash_para_atualizar(self, usuario_id: str) -> Linha | None:
        """Usado só na troca da própria senha: traz o senha_hash e bloqueia a linha."""
        return self._buscar_um(SQL_BUSCAR_COM_HASH_PARA_ATUALIZAR, (usuario_id,))

    def listar(self, ativo: bool | None = None, perfil: str | None = None) -> list[Linha]:
        return self._buscar_varios(SQL_LISTAR, (ativo, ativo, perfil, perfil))

    def listar_psicologos_ativos(self) -> list[Linha]:
        return self._buscar_varios(SQL_LISTAR_PSICOLOGOS_ATIVOS)

    def existe_administrativo(self) -> bool:
        return self._buscar_um(SQL_EXISTE_ADMINISTRATIVO)["existe"]

    def inserir(
        self,
        *,
        nome: str,
        email: str,
        senha_hash: str,
        perfil: str,
        acesso_administrativo: bool,
        crp: str | None,
        senha_provisoria: bool,
    ) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR,
            (nome, email, senha_hash, perfil, acesso_administrativo, crp, senha_provisoria),
        )

    def atualizar_dados(
        self,
        usuario_id: str,
        atualizado_em: datetime,
        *,
        nome: str,
        email: str,
        perfil: str,
        crp: str | None,
        acesso_administrativo: bool,
    ) -> Linha | None:
        """Devolve None se o atualizado_em não bater (edição simultânea)."""
        return self._executar_retornando(
            SQL_ATUALIZAR_DADOS,
            (nome, email, perfil, crp, acesso_administrativo, usuario_id, atualizado_em),
        )

    def alterar_ativo(self, usuario_id: str, atualizado_em: datetime, ativo: bool) -> Linha | None:
        return self._executar_retornando(SQL_ALTERAR_ATIVO, (ativo, usuario_id, atualizado_em))

    def alterar_senha(
        self,
        usuario_id: str,
        atualizado_em: datetime,
        senha_hash: str,
        *,
        senha_provisoria: bool,
    ) -> Linha | None:
        """Grava o hash novo e diz se a senha é provisória (DF6-3).

        Quem chama decide o valor: o administrador grava senha provisória; a
        própria pessoa, não. O rehash do login repassa o valor que já estava.
        """
        return self._executar_retornando(
            SQL_ALTERAR_SENHA, (senha_hash, senha_provisoria, usuario_id, atualizado_em)
        )
