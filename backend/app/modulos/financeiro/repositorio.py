"""Repositórios das tabelas cobranca e pagamento.

Só SQL, sempre com parâmetros. As regras (quem decide, saldo, bloqueios na
ordem certa) ficam no ServicoFinanceiro e, na criação pela transição, no
ServicoAgenda.

A cobrança não tem coluna de situação. Pendente, parcial, quitada e cancelada
são calculadas aqui, no SQL, num trecho único usado pela listagem e pelo
detalhe. Nenhum outro lugar recalcula a situação.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from app.base.repositorio import Linha, RepositorioBase

COLUNAS_COBRANCA = (
    "id, agendamento_id, valor, data_vencimento, cancelada, motivo_cancelamento, "
    "criado_em, atualizado_em"
)

COLUNAS_PAGAMENTO = (
    "id, cobranca_id, valor, data_pagamento, forma_pagamento, registrado_por, "
    "criado_em, atualizado_em"
)

# Cobrança com o atendimento, o paciente, o psicólogo e a soma dos pagamentos.
# Leitura com JOIN (regra da leitura): nomes e status vêm das outras tabelas.
# O LATERAL soma os pagamentos de cada cobrança pelo ix_pagamento_cobranca e
# sempre devolve uma linha, com zero quando não há pagamento.
# Situação: cancelada; senão quitada (pago >= valor, o que inclui valor zero),
# parcial (pago > 0) ou pendente. O saldo da cancelada é zero: não há nada a
# receber.
SQL_COBRANCA_COMPLETA = """
    SELECT c.id, c.agendamento_id,
           a.inicio AS atendimento_inicio, a.status AS status_agendamento,
           a.paciente_id, pa.nome_completo AS paciente_nome,
           pa.nome_social AS paciente_nome_social,
           a.psicologo_id, u.nome AS psicologo_nome,
           c.valor, p.total_pago,
           CASE WHEN c.cancelada THEN 0::numeric(10,2)
                ELSE c.valor - p.total_pago END AS saldo,
           CASE WHEN c.cancelada THEN 'cancelada'
                WHEN p.total_pago >= c.valor THEN 'quitada'
                WHEN p.total_pago > 0 THEN 'parcial'
                ELSE 'pendente' END AS situacao,
           c.data_vencimento, c.cancelada, c.motivo_cancelamento,
           c.criado_em, c.atualizado_em
      FROM cobranca c
      JOIN agendamento a ON a.id = c.agendamento_id
      JOIN paciente pa ON pa.id = a.paciente_id
      JOIN usuario u ON u.id = a.psicologo_id
     CROSS JOIN LATERAL (
           SELECT coalesce(sum(pg.valor), 0)::numeric(10,2) AS total_pago
             FROM pagamento pg
            WHERE pg.cobranca_id = c.id
     ) p
"""

SQL_DETALHAR = f"{SQL_COBRANCA_COMPLETA} WHERE c.id = %s"

# Filtros sobre o resultado calculado, para usar a mesma situação do detalhe.
# Vencida: vencimento antes de hoje (data da clínica, passada pelo serviço) e
# ainda com saldo. Período do atendimento semiaberto, como na D-E6-8.
SQL_LISTAR = f"""
    SELECT *
      FROM ({SQL_COBRANCA_COMPLETA}) x
     WHERE (%s::uuid IS NULL OR x.paciente_id = %s)
       AND (%s::uuid IS NULL OR x.psicologo_id = %s)
       AND (%s::text IS NULL OR x.situacao = %s)
       AND (%s::date IS NULL
            OR (x.data_vencimento < %s AND x.situacao IN ('pendente', 'parcial')))
       AND (%s::timestamptz IS NULL OR x.atendimento_inicio >= %s)
       AND (%s::timestamptz IS NULL OR x.atendimento_inicio < %s)
     ORDER BY x.atendimento_inicio, x.id
"""

# Assistente de IA (Etapa 11), sobre a mesma situação calculada acima.
# Totais das cobranças ativas de um psicólogo, com atendimento em [de, ate).
SQL_TOTAIS_DO_PSICOLOGO = f"""
    SELECT count(*)::int AS quantidade,
           coalesce(sum(x.valor), 0)::numeric(12,2) AS total_cobrado,
           coalesce(sum(x.total_pago), 0)::numeric(12,2) AS total_recebido,
           coalesce(sum(x.saldo), 0)::numeric(12,2) AS total_em_aberto
      FROM ({SQL_COBRANCA_COMPLETA}) x
     WHERE x.psicologo_id = %s
       AND NOT x.cancelada
       AND x.atendimento_inicio >= %s
       AND x.atendimento_inicio < %s
       AND (%s::uuid IS NULL OR x.paciente_id = %s::uuid)
"""

# Pendentes e parciais do psicólogo, de qualquer data
SQL_COM_SALDO_DO_PSICOLOGO = f"""
    SELECT *
      FROM ({SQL_COBRANCA_COMPLETA}) x
     WHERE x.psicologo_id = %s
       AND x.situacao IN ('pendente', 'parcial')
       AND (%s::uuid IS NULL OR x.paciente_id = %s::uuid)
     ORDER BY x.atendimento_inicio, x.id
"""

# FOR UPDATE OF c: bloqueia só a linha da cobrança, que é o ponto de encontro
# de todos os caminhos que mexem em dinheiro. O psicólogo vem junto para a
# checagem de permissão, sem bloquear o agendamento.
SQL_BUSCAR_PARA_ATUALIZAR = f"""
    SELECT {", ".join("c." + coluna for coluna in COLUNAS_COBRANCA.split(", "))},
           a.psicologo_id
      FROM cobranca c
      JOIN agendamento a ON a.id = c.agendamento_id
     WHERE c.id = %s
       FOR UPDATE OF c
"""

SQL_INSERIR_COBRANCA = f"""
    INSERT INTO cobranca (agendamento_id, valor, data_vencimento)
    VALUES (%s, %s, %s)
    RETURNING {COLUNAS_COBRANCA}
"""

SQL_ALTERAR_COBRANCA = f"""
    UPDATE cobranca
       SET valor = %s, data_vencimento = %s, atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS_COBRANCA}
"""

# Status, flag e motivo mudam juntos, por causa do ck_cobranca_cancelamento
SQL_CANCELAR_COBRANCA = f"""
    UPDATE cobranca
       SET cancelada = true, motivo_cancelamento = %s, atualizado_em = now()
     WHERE id = %s AND NOT cancelada
    RETURNING {COLUNAS_COBRANCA}
"""

SQL_TOTAL_PAGO = """
    SELECT coalesce(sum(valor), 0)::numeric(10,2) AS total
      FROM pagamento
     WHERE cobranca_id = %s
"""

# Com o nome de quem registrou, para o detalhe da cobrança (F5). Leitura com
# JOIN: o nome vem de usuario. LEFT JOIN por segurança, embora o registrado_por
# seja obrigatório.
SQL_PAGAMENTOS_DA_COBRANCA = f"""
    SELECT {", ".join("pg." + coluna for coluna in COLUNAS_PAGAMENTO.split(", "))},
           u.nome AS registrado_por_nome
      FROM pagamento pg
      LEFT JOIN usuario u ON u.id = pg.registrado_por
     WHERE pg.cobranca_id = %s
     ORDER BY pg.data_pagamento, pg.criado_em, pg.id
"""

# O psicólogo do atendimento vem junto, para a checagem de permissão
SQL_BUSCAR_PAGAMENTO = f"""
    SELECT {", ".join("pg." + coluna for coluna in COLUNAS_PAGAMENTO.split(", "))},
           a.psicologo_id
      FROM pagamento pg
      JOIN cobranca c ON c.id = pg.cobranca_id
      JOIN agendamento a ON a.id = c.agendamento_id
     WHERE pg.id = %s
"""

SQL_INSERIR_PAGAMENTO = f"""
    INSERT INTO pagamento (cobranca_id, valor, data_pagamento, forma_pagamento, registrado_por)
    VALUES (%s, %s, %s, %s, %s)
    RETURNING {COLUNAS_PAGAMENTO}
"""

SQL_ALTERAR_PAGAMENTO = f"""
    UPDATE pagamento
       SET data_pagamento = %s, forma_pagamento = %s, atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS_PAGAMENTO}
"""

SQL_EXCLUIR_PAGAMENTO = "DELETE FROM pagamento WHERE id = %s"


class RepositorioCobranca(RepositorioBase):
    def detalhar(self, cobranca_id: str) -> Linha | None:
        """Cobrança com nomes, total pago, saldo e situação calculada."""
        return self._buscar_um(SQL_DETALHAR, (cobranca_id,))

    def listar(
        self,
        *,
        paciente_id: str | None = None,
        psicologo_id: str | None = None,
        situacao: str | None = None,
        vencidas_ate: date | None = None,
        de: datetime | None = None,
        ate: datetime | None = None,
    ) -> list[Linha]:
        """vencidas_ate: só as vencidas antes dessa data. None não filtra."""
        return self._buscar_varios(
            SQL_LISTAR,
            (
                paciente_id, paciente_id,
                psicologo_id, psicologo_id,
                situacao, situacao,
                vencidas_ate, vencidas_ate,
                de, de,
                ate, ate,
            ),
        )

    def buscar_para_atualizar(self, cobranca_id: str) -> Linha | None:
        """Lê a cobrança, com o psicólogo do atendimento, e bloqueia a linha até o fim da transação."""
        return self._buscar_um(SQL_BUSCAR_PARA_ATUALIZAR, (cobranca_id,))

    def inserir(
        self, *, agendamento_id: str, valor: Decimal, data_vencimento: date | None
    ) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR_COBRANCA, (agendamento_id, valor, data_vencimento)
        )

    def alterar(
        self,
        cobranca_id: str,
        atualizado_em: datetime,
        *,
        valor: Decimal,
        data_vencimento: date | None,
    ) -> Linha | None:
        """Devolve None se o atualizado_em não bater (edição simultânea)."""
        return self._executar_retornando(
            SQL_ALTERAR_COBRANCA, (valor, data_vencimento, cobranca_id, atualizado_em)
        )

    def cancelar(self, cobranca_id: str, motivo: str) -> Linha | None:
        """None se a cobrança já estiver cancelada."""
        return self._executar_retornando(SQL_CANCELAR_COBRANCA, (motivo, cobranca_id))


    def totais_do_psicologo(
        self, psicologo_id: str, de: datetime, ate: datetime, paciente_id: str | None = None
    ) -> Linha:
        """Cobrado, recebido e em aberto das cobranças ativas, pela data do atendimento.
        Com paciente_id, só as daquele paciente."""
        return self._buscar_um(
            SQL_TOTAIS_DO_PSICOLOGO, (psicologo_id, de, ate, paciente_id, paciente_id)
        )

    def com_saldo_do_psicologo(self, psicologo_id: str, paciente_id: str | None = None) -> list[Linha]:
        """Cobranças pendentes e parciais do psicólogo, com nome do paciente e saldo.
        Com paciente_id, só as daquele paciente."""
        return self._buscar_varios(
            SQL_COM_SALDO_DO_PSICOLOGO, (psicologo_id, paciente_id, paciente_id)
        )


class RepositorioPagamento(RepositorioBase):
    def total_pago(self, cobranca_id: str) -> Decimal:
        return self._buscar_um(SQL_TOTAL_PAGO, (cobranca_id,))["total"]

    def listar_da_cobranca(self, cobranca_id: str) -> list[Linha]:
        """Pagamentos da cobrança, com o nome de quem registrou (F5)."""
        return self._buscar_varios(SQL_PAGAMENTOS_DA_COBRANCA, (cobranca_id,))

    def buscar_por_id(self, pagamento_id: str) -> Linha | None:
        """Pagamento com o psicólogo do atendimento, sem bloqueio."""
        return self._buscar_um(SQL_BUSCAR_PAGAMENTO, (pagamento_id,))

    def inserir(
        self,
        *,
        cobranca_id: str,
        valor: Decimal,
        data_pagamento: date,
        forma_pagamento: str,
        registrado_por: str,
    ) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR_PAGAMENTO,
            (cobranca_id, valor, data_pagamento, forma_pagamento, registrado_por),
        )

    def alterar(
        self,
        pagamento_id: str,
        atualizado_em: datetime,
        *,
        data_pagamento: date,
        forma_pagamento: str,
    ) -> Linha | None:
        """Devolve None se o atualizado_em não bater (edição simultânea)."""
        return self._executar_retornando(
            SQL_ALTERAR_PAGAMENTO, (data_pagamento, forma_pagamento, pagamento_id, atualizado_em)
        )

    def excluir(self, pagamento_id: str) -> int:
        return self._executar(SQL_EXCLUIR_PAGAMENTO, (pagamento_id,))
