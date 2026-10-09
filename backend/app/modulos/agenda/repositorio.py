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

# cobranca_id reflete sempre o banco: null quer dizer que não existe cobrança.
# É uma subconsulta, e não um LEFT JOIN, porque o mesmo trecho serve aos SELECT,
# aos SELECT ... FOR UPDATE (que não aceitam o lado opcional de um LEFT JOIN) e
# aos RETURNING de INSERT e UPDATE (que não aceitam JOIN). Ela não bloqueia a
# cobrança, e o uq_cobranca_agendamento garante no máximo uma linha, achada
# pelo índice dessa restrição.
COLUNAS = (
    "id, paciente_id, psicologo_id, inicio, fim, modalidade, status, cancelado_em, "
    "origem_cancelamento, grupo_recorrencia_id, google_event_id, google_sincronizado_em, "
    "criado_em, atualizado_em, "
    "(SELECT cobranca.id FROM cobranca WHERE cobranca.agendamento_id = agendamento.id) "
    "AS cobranca_id"
)

SQL_BUSCAR_POR_ID = f"SELECT {COLUNAS} FROM agendamento WHERE id = %s"

SQL_BUSCAR_POR_ID_PARA_ATUALIZAR = f"SELECT {COLUNAS} FROM agendamento WHERE id = %s FOR UPDATE"

# Filtros opcionais. O período é semiaberto: inicio >= de e inicio < ate (D-E6-8).
# Os índices ix_agendamento_psicologo_inicio e ix_agendamento_paciente_inicio
# atendem os filtros por psicólogo e por paciente.
# Só a listagem traz o nome do paciente, para a tela da agenda (DF3-6). O
# COLUNAS fica sem ele, porque também serve à IA, que nunca recebe nome de
# paciente pelo repositório. Leitura com subconsulta, como o cobranca_id.
#
# Também só a listagem diz se o atendimento tem sessão (F4), com o mesmo
# cuidado: nada de sessao no COLUNAS, que a IA usa. Minimização no próprio SQL:
# o sessao_id só vem para o psicólogo do agendamento (o primeiro parâmetro é o
# id de quem consulta, ou NULL para quem não é psicólogo); para os outros vem
# NULL. Sai só o id, nunca conteúdo. O filtro sem_sessao vale só para os
# agendamentos do próprio psicólogo logado.
SQL_LISTAR = f"""
    SELECT {COLUNAS},
           (SELECT paciente.nome_completo FROM paciente
             WHERE paciente.id = agendamento.paciente_id) AS paciente_nome_completo,
           (SELECT paciente.nome_social FROM paciente
             WHERE paciente.id = agendamento.paciente_id) AS paciente_nome_social,
           CASE WHEN agendamento.psicologo_id = %s::uuid
                THEN (SELECT sessao.id FROM sessao WHERE sessao.agendamento_id = agendamento.id)
           END AS sessao_id
      FROM agendamento
     WHERE (%s::uuid IS NULL OR psicologo_id = %s)
       AND (%s::uuid IS NULL OR paciente_id = %s)
       AND (%s::text IS NULL OR status = %s)
       AND (%s::timestamptz IS NULL OR inicio >= %s)
       AND (%s::timestamptz IS NULL OR inicio < %s)
       AND (NOT %s::boolean OR (
                agendamento.psicologo_id = %s::uuid
                AND NOT EXISTS (SELECT 1 FROM sessao WHERE sessao.agendamento_id = agendamento.id)
           ))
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
# Leituras do assistente de IA (Etapa 11)
# --------------------------------------------------------------------------
# Só agendamento e, nas faltas, cobranca. Nenhuma tabela clínica. O período é
# semiaberto, como na D-E6-8, sempre de um único psicólogo.

SQL_CONTAR_POR_STATUS = """
    SELECT status, count(*)::int AS total
      FROM agendamento
     WHERE psicologo_id = %s
       AND inicio >= %s
       AND inicio < %s
       AND (%s::uuid IS NULL OR paciente_id = %s::uuid)
     GROUP BY status
"""

# Com cobrança: existe cobrança e ela não foi cancelada. Cobrança cancelada
# conta como sem cobrança.
SQL_FALTAS_E_CANCELAMENTOS_PELO_PACIENTE = """
    SELECT a.status,
           (c.id IS NOT NULL AND NOT c.cancelada) AS com_cobranca,
           count(*)::int AS total
      FROM agendamento a
      LEFT JOIN cobranca c ON c.agendamento_id = a.id
     WHERE a.psicologo_id = %s
       AND a.inicio >= %s
       AND a.inicio < %s
       AND (%s::uuid IS NULL OR a.paciente_id = %s::uuid)
       AND (a.status = 'falta'
            OR (a.status = 'cancelado' AND a.origem_cancelamento = 'paciente'))
     GROUP BY 1, 2
"""

# Atendimentos do paciente por mês (F8, DF8-13): só o status do agendamento,
# nunca dado clínico. O mês é o do início no fuso da clínica. Com psicologo_id,
# só os daquele psicólogo (o psicólogo vê só os dele, como no financeiro).
SQL_ATENDIMENTOS_POR_MES = """
    SELECT to_char(inicio AT TIME ZONE %s, 'YYYY-MM') AS mes, status, count(*)::int AS total
      FROM agendamento
     WHERE paciente_id = %s
       AND (%s::uuid IS NULL OR psicologo_id = %s::uuid)
       AND inicio >= %s
       AND inicio < %s
       AND status IN ('realizado', 'falta', 'cancelado')
     GROUP BY 1, 2
"""

SQL_EM_ABERTO_POR_PACIENTE_E_INICIO = f"""
    SELECT {COLUNAS}
      FROM agendamento
     WHERE psicologo_id = %s
       AND paciente_id = %s
       AND inicio = %s
       AND status IN ('agendado', 'confirmado')
     ORDER BY id
     LIMIT 1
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
        psicologo_logado_id: str | None = None,
        sem_sessao: bool = False,
    ) -> list[Linha]:
        """Com o nome completo e o nome social do paciente (DF3-6) e o sessao_id,
        que só vem para os agendamentos de psicologo_logado_id (F4)."""
        return self._buscar_varios(
            SQL_LISTAR,
            (
                psicologo_logado_id,
                psicologo_id, psicologo_id,
                paciente_id, paciente_id,
                status, status,
                de, de,
                ate, ate,
                sem_sessao, psicologo_logado_id,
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

    # ------------------------------------------------------------------
    # Assistente de IA (Etapa 11)
    # ------------------------------------------------------------------

    def contar_por_status(
        self, psicologo_id: str, de: datetime, ate: datetime, paciente_id: str | None = None
    ) -> list[Linha]:
        """Quantidade de agendamentos do psicólogo por status, com início em [de, ate).
        Com paciente_id, só os daquele paciente."""
        return self._buscar_varios(
            SQL_CONTAR_POR_STATUS, (psicologo_id, de, ate, paciente_id, paciente_id)
        )

    def contar_faltas_e_cancelamentos_pelo_paciente(
        self, psicologo_id: str, de: datetime, ate: datetime, paciente_id: str | None = None
    ) -> list[Linha]:
        """Faltas e cancelamentos pelo paciente, separados entre com e sem cobrança ativa.
        Com paciente_id, só os daquele paciente."""
        return self._buscar_varios(
            SQL_FALTAS_E_CANCELAMENTOS_PELO_PACIENTE,
            (psicologo_id, de, ate, paciente_id, paciente_id),
        )

    def contar_por_mes_do_paciente(
        self,
        paciente_id: str,
        psicologo_id: str | None,
        de: datetime,
        ate: datetime,
        fuso_horario: str,
    ) -> list[Linha]:
        """Realizados, faltas e cancelados do paciente por mês, com início em [de, ate)."""
        return self._buscar_varios(
            SQL_ATENDIMENTOS_POR_MES,
            (fuso_horario, paciente_id, psicologo_id, psicologo_id, de, ate),
        )

    def buscar_em_aberto_por_paciente_e_inicio(
        self, psicologo_id: str, paciente_id: str, inicio: datetime
    ) -> Linha | None:
        """Agendamento agendado ou confirmado do psicólogo com o paciente, naquele início."""
        return self._buscar_um(
            SQL_EM_ABERTO_POR_PACIENTE_E_INICIO, (psicologo_id, paciente_id, inicio)
        )
