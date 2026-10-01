"""Repositório da tabela agendamento.

Só SQL, sempre com parâmetros. As regras (grade, tempo, permissões, séries)
ficam no ServicoAgenda.

A sobreposição de horários é garantida pelo banco, com o EXCLUDE
ex_agendamento_sobreposicao. A consulta de sobreposição daqui só é usada pela
série recorrente, que precisa listar todas as datas com problema (D-E6-2).
"""

from __future__ import annotations

from datetime import datetime

from app.base.repositorio import Linha, RepositorioBase

COLUNAS = (
    "id, paciente_id, psicologo_id, inicio, fim, modalidade, status, cancelado_em, "
    "origem_cancelamento, grupo_recorrencia_id, google_event_id, google_sincronizado_em, "
    "criado_em, atualizado_em"
)

SQL_BUSCAR_POR_ID = f"SELECT {COLUNAS} FROM agendamento WHERE id = %s"

SQL_BUSCAR_POR_ID_PARA_ATUALIZAR = f"SELECT {COLUNAS} FROM agendamento WHERE id = %s FOR UPDATE"

# Filtros opcionais. O período é semiaberto: inicio >= de e inicio < ate (D-E6-8).
# Os índices ix_agendamento_psicologo_inicio e ix_agendamento_paciente_inicio
# atendem os filtros por psicólogo e por paciente.
SQL_LISTAR = f"""
    SELECT {COLUNAS}
      FROM agendamento
     WHERE (%s::uuid IS NULL OR psicologo_id = %s)
       AND (%s::uuid IS NULL OR paciente_id = %s)
       AND (%s::text IS NULL OR status = %s)
       AND (%s::timestamptz IS NULL OR inicio >= %s)
       AND (%s::timestamptz IS NULL OR inicio < %s)
     ORDER BY inicio, id
"""

SQL_INSERIR = f"""
    INSERT INTO agendamento (
        paciente_id, psicologo_id, inicio, fim, modalidade, grupo_recorrencia_id
    )
    VALUES (%s, %s, %s, %s, %s, %s)
    RETURNING {COLUNAS}
"""

SQL_ATUALIZAR = f"""
    UPDATE agendamento
       SET paciente_id = %s, psicologo_id = %s, inicio = %s, fim = %s, modalidade = %s,
           atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS}
"""

# As transições partem de uma linha já lida com FOR UPDATE, por isso não usam
# atualizado_em no WHERE. O filtro de status é uma segunda barreira.
SQL_ALTERAR_STATUS = f"""
    UPDATE agendamento
       SET status = %s, atualizado_em = now()
     WHERE id = %s AND status IN ('agendado', 'confirmado')
    RETURNING {COLUNAS}
"""

# Status, data e origem mudam juntos, por causa do ck_agendamento_cancelamento
SQL_CANCELAR = f"""
    UPDATE agendamento
       SET status = 'cancelado', cancelado_em = now(), origem_cancelamento = %s,
           atualizado_em = now()
     WHERE id = %s AND status IN ('agendado', 'confirmado')
    RETURNING {COLUNAS}
"""

# Mesma regra do EXCLUDE: intervalo [) e cancelados não ocupam horário
SQL_OCUPADOS_NO_PERIODO = f"""
    SELECT {COLUNAS}
      FROM agendamento
     WHERE psicologo_id = %s
       AND status <> 'cancelado'
       AND tstzrange(inicio, fim, '[)') && tstzrange(%s, %s, '[)')
     ORDER BY inicio
"""

SQL_CONTAR_FUTUROS_EM_ABERTO = """
    SELECT count(*) AS total
      FROM agendamento
     WHERE paciente_id = %s
       AND inicio > now()
       AND status IN ('agendado', 'confirmado')
"""

# --------------------------------------------------------------------------
# Sincronização com o Google (Etapa 10)
# --------------------------------------------------------------------------

# Os dois campos recebem o MESMO now() do banco, no mesmo comando (D-E10-9). Se
# um viesse do relógio do Python e o outro do banco, sobraria uma diferença de
# microssegundos, e o agendamento ficaria pendente para sempre. O WHERE com
# atualizado_em impede de marcar como enviado um agendamento que mudou durante
# o envio: nesse caso nada é gravado, e ele continua pendente.
SQL_MARCAR_SINCRONIZADO = f"""
    UPDATE agendamento
       SET google_event_id = %s, google_sincronizado_em = now(), atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS}
"""

# Pendente: futuro, em aberto e alterado depois do último envio (ou nunca
# enviado); ou cancelado com evento ainda no Google, pendente de exclusão.
SQL_PENDENTES_DO_PSICOLOGO = f"""
    SELECT {COLUNAS}
      FROM agendamento
     WHERE psicologo_id = %s
       AND (
             (inicio > now()
              AND status IN ('agendado', 'confirmado')
              AND (google_sincronizado_em IS NULL OR google_sincronizado_em < atualizado_em))
          OR (status = 'cancelado' AND google_event_id IS NOT NULL)
           )
     ORDER BY inicio
"""

SQL_FUTUROS_EM_ABERTO_DO_PSICOLOGO = f"""
    SELECT {COLUNAS}
      FROM agendamento
     WHERE psicologo_id = %s
       AND inicio > now()
       AND status IN ('agendado', 'confirmado')
     ORDER BY inicio
"""

# Usado quando a agenda dedicada foi apagada no Google e outra foi criada: os
# eventos antigos não existem mais, e tudo precisa ser enviado de novo.
SQL_LIMPAR_SINCRONIZACAO_DO_PSICOLOGO = """
    UPDATE agendamento
       SET google_event_id = NULL, google_sincronizado_em = NULL, atualizado_em = now()
     WHERE psicologo_id = %s
       AND (google_event_id IS NOT NULL OR google_sincronizado_em IS NOT NULL)
"""

SQL_PRONTUARIO_ENCERRADO = """
    SELECT EXISTS (
        SELECT 1 FROM prontuario WHERE paciente_id = %s AND situacao = 'encerrado'
    ) AS encerrado
"""


class RepositorioAgendamento(RepositorioBase):
    def buscar_por_id(self, agendamento_id: str) -> Linha | None:
        return self._buscar_um(SQL_BUSCAR_POR_ID, (agendamento_id,))

    def buscar_por_id_para_atualizar(self, agendamento_id: str) -> Linha | None:
        """Lê o agendamento e bloqueia a linha até o fim da transação."""
        return self._buscar_um(SQL_BUSCAR_POR_ID_PARA_ATUALIZAR, (agendamento_id,))

    def listar(
        self,
        *,
        psicologo_id: str | None = None,
        paciente_id: str | None = None,
        status: str | None = None,
        de: datetime | None = None,
        ate: datetime | None = None,
    ) -> list[Linha]:
        return self._buscar_varios(
            SQL_LISTAR,
            (
                psicologo_id, psicologo_id,
                paciente_id, paciente_id,
                status, status,
                de, de,
                ate, ate,
            ),
        )

    def inserir(
        self,
        *,
        paciente_id: str,
        psicologo_id: str,
        inicio: datetime,
        fim: datetime,
        modalidade: str,
        grupo_recorrencia_id: str | None = None,
    ) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR,
            (paciente_id, psicologo_id, inicio, fim, modalidade, grupo_recorrencia_id),
        )

    def atualizar(
        self,
        agendamento_id: str,
        atualizado_em: datetime,
        *,
        paciente_id: str,
        psicologo_id: str,
        inicio: datetime,
        fim: datetime,
        modalidade: str,
    ) -> Linha | None:
        """Devolve None se o atualizado_em não bater (edição simultânea)."""
        return self._executar_retornando(
            SQL_ATUALIZAR,
            (paciente_id, psicologo_id, inicio, fim, modalidade, agendamento_id, atualizado_em),
        )

    def alterar_status(self, agendamento_id: str, status: str) -> Linha | None:
        """Para confirmado, realizado ou falta. None se o agendamento já estiver em estado final."""
        return self._executar_retornando(SQL_ALTERAR_STATUS, (status, agendamento_id))

    def cancelar(self, agendamento_id: str, origem: str) -> Linha | None:
        """None se o agendamento já estiver em estado final."""
        return self._executar_retornando(SQL_CANCELAR, (origem, agendamento_id))

    def ocupados_no_periodo(
        self, psicologo_id: str, inicio: datetime, fim: datetime
    ) -> list[Linha]:
        """Agendamentos não cancelados do psicólogo que tocam o período [inicio, fim)."""
        return self._buscar_varios(SQL_OCUPADOS_NO_PERIODO, (psicologo_id, inicio, fim))

    def marcar_sincronizado(
        self, agendamento_id: str, atualizado_em: datetime, google_event_id: str | None
    ) -> Linha | None:
        """Grava o envio ao Google. None se o agendamento mudou durante o envio."""
        return self._executar_retornando(
            SQL_MARCAR_SINCRONIZADO, (google_event_id, agendamento_id, atualizado_em)
        )

    def pendentes_do_psicologo(self, psicologo_id: str) -> list[Linha]:
        return self._buscar_varios(SQL_PENDENTES_DO_PSICOLOGO, (psicologo_id,))

    def futuros_em_aberto_do_psicologo(self, psicologo_id: str) -> list[Linha]:
        return self._buscar_varios(SQL_FUTUROS_EM_ABERTO_DO_PSICOLOGO, (psicologo_id,))

    def limpar_sincronizacao_do_psicologo(self, psicologo_id: str) -> int:
        return self._executar(SQL_LIMPAR_SINCRONIZACAO_DO_PSICOLOGO, (psicologo_id,))

    def contar_agendamentos_futuros_em_aberto(self, paciente_id: str) -> int:
        """Agendamentos com início no futuro e status agendado ou confirmado (D-E5-3)."""
        return self._buscar_um(SQL_CONTAR_FUTUROS_EM_ABERTO, (paciente_id,))["total"]

    def prontuario_encerrado(self, paciente_id: str) -> bool:
        """Se o paciente tem prontuário encerrado (V4). Sem prontuário, False.

        Provisório: consulta a tabela prontuario, cujo módulo só nasce na
        Etapa 7. Na Etapa 7, este método se muda para o RepositorioProntuario.
        """
        return self._buscar_um(SQL_PRONTUARIO_ENCERRADO, (paciente_id,))["encerrado"]
