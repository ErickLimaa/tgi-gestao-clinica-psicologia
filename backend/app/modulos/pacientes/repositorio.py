"""Repositórios das tabelas paciente e responsavel_legal.

Um repositório por tabela, só com SQL e sempre com parâmetros. As regras
(menor de idade, desativação) ficam no ServicoPaciente.
"""

from __future__ import annotations

from datetime import datetime

from app.base.repositorio import Linha, RepositorioBase

# --------------------------------------------------------------------------
# paciente
# --------------------------------------------------------------------------

# Campos que o usuário informa, na ordem usada no INSERT e no UPDATE
CAMPOS_PACIENTE = (
    "nome_completo",
    "nome_social",
    "data_nascimento",
    "cpf",
    "telefone",
    "email",
    "contato_emergencia_nome",
    "contato_emergencia_telefone",
    "valor_sessao_acordado",
)

COLUNAS_PACIENTE = (
    f"id, {', '.join(CAMPOS_PACIENTE)}, ativo, inativado_em, criado_em, atualizado_em"
)

SQL_PACIENTE_POR_ID = f"SELECT {COLUNAS_PACIENTE} FROM paciente WHERE id = %s"

SQL_PACIENTE_POR_ID_PARA_ATUALIZAR = f"SELECT {COLUNAS_PACIENTE} FROM paciente WHERE id = %s FOR UPDATE"

SQL_PACIENTE_POR_ID_COMPARTILHADO = f"SELECT {COLUNAS_PACIENTE} FROM paciente WHERE id = %s FOR SHARE"

# Busca por início do texto, no nome completo, no nome social ou no CPF. O nome
# social entrou na 0.25.0: a paciente "Juliana Pereira Campos", com nome social
# "Caio Campos", é achada por "Juliana" e por "Caio".
#
# O índice ix_paciente_nome_completo, em lower(nome_completo), NÃO atende o
# LIKE com prefixo: o banco usa a collation en_US.UTF-8, e um índice comum só
# serve ao LIKE com collation C ou com o operador text_pattern_ops. Conferido
# com EXPLAIN na Etapa 5. Com o volume de uma clínica, a leitura da tabela
# inteira leva milissegundos, e o script do banco não é alterado por isso.
#
# O índice continua útil e NÃO deve ser removido: ele atende a ordenação por
# lower(nome_completo), que é exatamente a desta listagem.

# Só os nomes, de todos os pacientes, ativos e inativos: para o assistente recusar
# a pergunta com nome digitado sem @ (F8, DF8-9). Nada mais sai daqui.
SQL_LISTAR_NOMES = "SELECT nome_completo, nome_social FROM paciente"

SQL_LISTAR_PACIENTES = f"""
    SELECT {COLUNAS_PACIENTE}
      FROM paciente
     WHERE (%s::boolean IS NULL OR ativo = %s)
       AND (%s::text IS NULL
            OR lower(nome_completo) LIKE lower(%s) || '%%'
            OR lower(nome_social) LIKE lower(%s) || '%%')
       AND (%s::text IS NULL OR cpf LIKE %s || '%%')
     ORDER BY lower(nome_completo), id
"""

SQL_INSERIR_PACIENTE = f"""
    INSERT INTO paciente ({', '.join(CAMPOS_PACIENTE)})
    VALUES ({', '.join(['%s'] * len(CAMPOS_PACIENTE))})
    RETURNING {COLUNAS_PACIENTE}
"""

SQL_ATUALIZAR_PACIENTE = f"""
    UPDATE paciente
       SET {', '.join(f'{campo} = %s' for campo in CAMPOS_PACIENTE)},
           atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS_PACIENTE}
"""

# ativo e inativado_em mudam juntos, por causa do ck_paciente_inativacao
SQL_DESATIVAR_PACIENTE = f"""
    UPDATE paciente
       SET ativo = false, inativado_em = now(), atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS_PACIENTE}
"""

SQL_REATIVAR_PACIENTE = f"""
    UPDATE paciente
       SET ativo = true, inativado_em = NULL, atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS_PACIENTE}
"""


def escapar_like(texto: str) -> str:
    """Faz %, _ e a barra invertida valerem como texto comum no LIKE."""
    return texto.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class RepositorioPaciente(RepositorioBase):
    def buscar_por_id(self, paciente_id: str) -> Linha | None:
        return self._buscar_um(SQL_PACIENTE_POR_ID, (paciente_id,))

    def buscar_por_id_para_atualizar(self, paciente_id: str) -> Linha | None:
        """Lê o paciente e bloqueia a linha até o fim da transação."""
        return self._buscar_um(SQL_PACIENTE_POR_ID_PARA_ATUALIZAR, (paciente_id,))

    def buscar_por_id_compartilhado(self, paciente_id: str) -> Linha | None:
        """Lê o paciente com FOR SHARE: impede que outra transação o altere até o fim desta.

        Várias leituras compartilhadas convivem; quem espera é quem usa FOR UPDATE.
        """
        return self._buscar_um(SQL_PACIENTE_POR_ID_COMPARTILHADO, (paciente_id,))

    def listar_nomes(self) -> list[Linha]:
        """Nome completo e nome social de todos os pacientes, ativos e inativos."""
        return self._buscar_varios(SQL_LISTAR_NOMES)

    def listar(
        self, *, ativo: bool | None = None, nome: str | None = None, cpf: str | None = None
    ) -> list[Linha]:
        """nome e cpf são inícios de texto. O nome vale para o nome completo e para o
        social, e é escapado aqui."""
        nome = escapar_like(nome) if nome is not None else None
        return self._buscar_varios(SQL_LISTAR_PACIENTES, (ativo, ativo, nome, nome, nome, cpf, cpf))

    def inserir(self, dados: dict) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR_PACIENTE, tuple(dados[campo] for campo in CAMPOS_PACIENTE)
        )

    def atualizar(self, paciente_id: str, atualizado_em: datetime, dados: dict) -> Linha | None:
        """Devolve None se o atualizado_em não bater (edição simultânea)."""
        return self._executar_retornando(
            SQL_ATUALIZAR_PACIENTE,
            (*(dados[campo] for campo in CAMPOS_PACIENTE), paciente_id, atualizado_em),
        )

    def desativar(self, paciente_id: str, atualizado_em: datetime) -> Linha | None:
        return self._executar_retornando(SQL_DESATIVAR_PACIENTE, (paciente_id, atualizado_em))

    def reativar(self, paciente_id: str, atualizado_em: datetime) -> Linha | None:
        return self._executar_retornando(SQL_REATIVAR_PACIENTE, (paciente_id, atualizado_em))


# --------------------------------------------------------------------------
# responsavel_legal
# --------------------------------------------------------------------------

CAMPOS_RESPONSAVEL = ("nome", "cpf", "telefone", "vinculo", "autorizacao_atendimento_em")

COLUNAS_RESPONSAVEL = f"id, paciente_id, {', '.join(CAMPOS_RESPONSAVEL)}, criado_em, atualizado_em"

SQL_RESPONSAVEL_POR_ID = f"SELECT {COLUNAS_RESPONSAVEL} FROM responsavel_legal WHERE id = %s"

SQL_LISTAR_RESPONSAVEIS = f"""
    SELECT {COLUNAS_RESPONSAVEL}
      FROM responsavel_legal
     WHERE paciente_id = %s
     ORDER BY criado_em, id
"""

SQL_CONTAR_RESPONSAVEIS = "SELECT count(*) AS total FROM responsavel_legal WHERE paciente_id = %s"

SQL_INSERIR_RESPONSAVEL = f"""
    INSERT INTO responsavel_legal (paciente_id, {', '.join(CAMPOS_RESPONSAVEL)})
    VALUES (%s, {', '.join(['%s'] * len(CAMPOS_RESPONSAVEL))})
    RETURNING {COLUNAS_RESPONSAVEL}
"""

SQL_ATUALIZAR_RESPONSAVEL = f"""
    UPDATE responsavel_legal
       SET {', '.join(f'{campo} = %s' for campo in CAMPOS_RESPONSAVEL)},
           atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS_RESPONSAVEL}
"""

SQL_EXCLUIR_RESPONSAVEL = "DELETE FROM responsavel_legal WHERE id = %s"


class RepositorioResponsavelLegal(RepositorioBase):
    def buscar_por_id(self, responsavel_id: str) -> Linha | None:
        return self._buscar_um(SQL_RESPONSAVEL_POR_ID, (responsavel_id,))

    def listar_por_paciente(self, paciente_id: str) -> list[Linha]:
        return self._buscar_varios(SQL_LISTAR_RESPONSAVEIS, (paciente_id,))

    def contar_por_paciente(self, paciente_id: str) -> int:
        return self._buscar_um(SQL_CONTAR_RESPONSAVEIS, (paciente_id,))["total"]

    def inserir(self, paciente_id: str, dados: dict) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR_RESPONSAVEL,
            (paciente_id, *(dados[campo] for campo in CAMPOS_RESPONSAVEL)),
        )

    def atualizar(self, responsavel_id: str, atualizado_em: datetime, dados: dict) -> Linha | None:
        """Devolve None se o atualizado_em não bater (edição simultânea)."""
        return self._executar_retornando(
            SQL_ATUALIZAR_RESPONSAVEL,
            (*(dados[campo] for campo in CAMPOS_RESPONSAVEL), responsavel_id, atualizado_em),
        )

    def excluir(self, responsavel_id: str) -> int:
        """Exclusão física. Devolve quantas linhas foram apagadas."""
        return self._executar(SQL_EXCLUIR_RESPONSAVEL, (responsavel_id,))
