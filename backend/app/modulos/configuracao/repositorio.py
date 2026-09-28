"""Repositórios das tabelas configuracao_atendimento e horario_atendimento.

Um repositório por tabela, só com SQL e sempre com parâmetros. As regras
(quem pode, sobreposição de blocos) ficam no ServicoConfiguracao.
"""

from __future__ import annotations

from datetime import datetime, time

from app.base.repositorio import Linha, RepositorioBase

# --------------------------------------------------------------------------
# configuracao_atendimento
# --------------------------------------------------------------------------

COLUNAS_CONFIGURACAO = (
    "id, psicologo_id, duracao_sessao_minutos, antecedencia_cancelamento_horas, "
    "cobra_cancelamento_tardio, cobra_falta, criado_em, atualizado_em"
)

SQL_CONFIGURACAO_POR_PSICOLOGO = (
    f"SELECT {COLUNAS_CONFIGURACAO} FROM configuracao_atendimento WHERE psicologo_id = %s"
)

SQL_INSERIR_CONFIGURACAO = f"""
    INSERT INTO configuracao_atendimento (
        psicologo_id, duracao_sessao_minutos, antecedencia_cancelamento_horas,
        cobra_cancelamento_tardio, cobra_falta
    )
    VALUES (%s, %s, %s, %s, %s)
    RETURNING {COLUNAS_CONFIGURACAO}
"""

SQL_SUBSTITUIR_CONFIGURACAO = f"""
    UPDATE configuracao_atendimento
       SET duracao_sessao_minutos = %s, antecedencia_cancelamento_horas = %s,
           cobra_cancelamento_tardio = %s, cobra_falta = %s,
           atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS_CONFIGURACAO}
"""


class RepositorioConfiguracaoAtendimento(RepositorioBase):
    def buscar_por_psicologo(self, psicologo_id: str) -> Linha | None:
        return self._buscar_um(SQL_CONFIGURACAO_POR_PSICOLOGO, (psicologo_id,))

    def inserir(
        self,
        psicologo_id: str,
        *,
        duracao_sessao_minutos: int,
        antecedencia_cancelamento_horas: int,
        cobra_cancelamento_tardio: bool,
        cobra_falta: bool,
    ) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR_CONFIGURACAO,
            (
                psicologo_id,
                duracao_sessao_minutos,
                antecedencia_cancelamento_horas,
                cobra_cancelamento_tardio,
                cobra_falta,
            ),
        )

    def substituir(
        self,
        configuracao_id: str,
        atualizado_em: datetime,
        *,
        duracao_sessao_minutos: int,
        antecedencia_cancelamento_horas: int,
        cobra_cancelamento_tardio: bool,
        cobra_falta: bool,
    ) -> Linha | None:
        """Devolve None se o atualizado_em não bater (edição simultânea)."""
        return self._executar_retornando(
            SQL_SUBSTITUIR_CONFIGURACAO,
            (
                duracao_sessao_minutos,
                antecedencia_cancelamento_horas,
                cobra_cancelamento_tardio,
                cobra_falta,
                configuracao_id,
                atualizado_em,
            ),
        )


# --------------------------------------------------------------------------
# horario_atendimento
# --------------------------------------------------------------------------

COLUNAS_HORARIO = "id, psicologo_id, dia_semana, hora_inicio, hora_fim, criado_em, atualizado_em"

SQL_HORARIO_POR_ID = f"SELECT {COLUNAS_HORARIO} FROM horario_atendimento WHERE id = %s"

SQL_LISTAR_HORARIOS = f"""
    SELECT {COLUNAS_HORARIO}
      FROM horario_atendimento
     WHERE psicologo_id = %s
     ORDER BY dia_semana, hora_inicio
"""

SQL_BLOCOS_DO_DIA_PARA_ATUALIZAR = f"""
    SELECT {COLUNAS_HORARIO}
      FROM horario_atendimento
     WHERE psicologo_id = %s AND dia_semana = %s
     ORDER BY hora_inicio
       FOR UPDATE
"""

SQL_INSERIR_HORARIO = f"""
    INSERT INTO horario_atendimento (psicologo_id, dia_semana, hora_inicio, hora_fim)
    VALUES (%s, %s, %s, %s)
    RETURNING {COLUNAS_HORARIO}
"""

SQL_ATUALIZAR_HORARIO = f"""
    UPDATE horario_atendimento
       SET dia_semana = %s, hora_inicio = %s, hora_fim = %s, atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS_HORARIO}
"""

SQL_EXCLUIR_HORARIO = "DELETE FROM horario_atendimento WHERE id = %s"


class RepositorioHorarioAtendimento(RepositorioBase):
    def buscar_por_id(self, horario_id: str) -> Linha | None:
        return self._buscar_um(SQL_HORARIO_POR_ID, (horario_id,))

    def listar_por_psicologo(self, psicologo_id: str) -> list[Linha]:
        return self._buscar_varios(SQL_LISTAR_HORARIOS, (psicologo_id,))

    def blocos_do_dia_para_atualizar(self, psicologo_id: str, dia_semana: int) -> list[Linha]:
        """Lê os blocos do dia e bloqueia as linhas até o fim da transação."""
        return self._buscar_varios(SQL_BLOCOS_DO_DIA_PARA_ATUALIZAR, (psicologo_id, dia_semana))

    def inserir(
        self, psicologo_id: str, *, dia_semana: int, hora_inicio: time, hora_fim: time
    ) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR_HORARIO, (psicologo_id, dia_semana, hora_inicio, hora_fim)
        )

    def atualizar(
        self,
        horario_id: str,
        atualizado_em: datetime,
        *,
        dia_semana: int,
        hora_inicio: time,
        hora_fim: time,
    ) -> Linha | None:
        """Devolve None se o atualizado_em não bater (edição simultânea)."""
        return self._executar_retornando(
            SQL_ATUALIZAR_HORARIO, (dia_semana, hora_inicio, hora_fim, horario_id, atualizado_em)
        )

    def excluir(self, horario_id: str) -> int:
        """Exclusão física (D-E4-3). Devolve quantas linhas foram apagadas."""
        return self._executar(SQL_EXCLUIR_HORARIO, (horario_id,))
