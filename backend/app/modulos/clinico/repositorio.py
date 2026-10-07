"""Repositórios das tabelas prontuario, prontuario_encerramento, sessao e sessao_adendo.

Só SQL, sempre com parâmetros. As colunas clínicas chegam e saem como bytes já
cifrados: estes repositórios nunca veem o texto em claro. Quem cifra e decifra
é o ServicoClinico.

Cada repositório só escreve na própria tabela. As leituras de listagem fazem
JOIN com agendamento e paciente para montar a resposta, e nunca trazem as
colunas cifradas.

A sessão não tem coluna que aponte para o prontuário: ela pertence ao
agendamento, que pertence ao paciente, que tem um único prontuário. Por isso
as consultas de sessões de um prontuário passam pelo agendamento.
"""

from __future__ import annotations

from datetime import date, datetime

from app.base.repositorio import Linha, RepositorioBase

# --------------------------------------------------------------------------
# prontuario
# --------------------------------------------------------------------------

COLUNAS_PRONTUARIO = (
    "id, paciente_id, psicologo_responsavel_id, data_abertura, demanda_inicial, "
    "objetivos_trabalho, situacao, criado_em, atualizado_em"
)

# D-E7-1: duas primeiras sessões simultâneas do mesmo paciente não brigam. Se a
# outra transação já inseriu e ainda não fez commit, este INSERT espera por ela
# e depois não faz nada; a leitura seguinte encontra o prontuário criado lá. O
# RETURNING só devolve linha quando ESTA transação criou o prontuário.
SQL_CRIAR_SE_NAO_EXISTE = f"""
    INSERT INTO prontuario (paciente_id, psicologo_responsavel_id, data_abertura)
    VALUES (%s, %s, %s)
    ON CONFLICT (paciente_id) DO NOTHING
    RETURNING {COLUNAS_PRONTUARIO}
"""

SQL_PRONTUARIO_POR_ID = f"SELECT {COLUNAS_PRONTUARIO} FROM prontuario WHERE id = %s"

SQL_PRONTUARIO_POR_ID_PARA_ATUALIZAR = (
    f"SELECT {COLUNAS_PRONTUARIO} FROM prontuario WHERE id = %s FOR UPDATE"
)

SQL_PRONTUARIO_POR_PACIENTE = (
    f"SELECT {COLUNAS_PRONTUARIO} FROM prontuario WHERE paciente_id = %s"
)

SQL_PRONTUARIO_POR_PACIENTE_COMPARTILHADO = (
    f"SELECT {COLUNAS_PRONTUARIO} FROM prontuario WHERE paciente_id = %s FOR SHARE"
)

# Sem conteúdo clínico: o nome do paciente é dado cadastral
# O nome social vem para a lista mostrar o nome em destaque, como na DF2-4 (F4).
SQL_LISTAR_DO_PSICOLOGO = """
    SELECT p.id, p.paciente_id, pa.nome_completo AS paciente_nome,
           pa.nome_social AS paciente_nome_social, p.situacao, p.data_abertura
      FROM prontuario p
      JOIN paciente pa ON pa.id = p.paciente_id
     WHERE p.psicologo_responsavel_id = %s
     ORDER BY lower(pa.nome_completo), p.id
"""

SQL_ATUALIZAR_TEXTOS = f"""
    UPDATE prontuario
       SET demanda_inicial = %s, objetivos_trabalho = %s, atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s
    RETURNING {COLUNAS_PRONTUARIO}
"""

# Encerrar e reabrir partem de uma linha lida com FOR UPDATE, como as
# transições da agenda: o filtro de situação é uma segunda barreira.
SQL_MUDAR_SITUACAO = f"""
    UPDATE prontuario
       SET situacao = %s, atualizado_em = now()
     WHERE id = %s AND situacao = %s
    RETURNING {COLUNAS_PRONTUARIO}
"""


class RepositorioProntuario(RepositorioBase):
    def criar_se_nao_existe(
        self, paciente_id: str, psicologo_id: str, data_abertura: date
    ) -> Linha | None:
        """Cria o prontuário. None se ele já existia (D-E7-1)."""
        return self._executar_retornando(
            SQL_CRIAR_SE_NAO_EXISTE, (paciente_id, psicologo_id, data_abertura)
        )

    def buscar_por_id(self, prontuario_id: str) -> Linha | None:
        return self._buscar_um(SQL_PRONTUARIO_POR_ID, (prontuario_id,))

    def buscar_por_id_para_atualizar(self, prontuario_id: str) -> Linha | None:
        """Lê o prontuário e bloqueia a linha até o fim da transação."""
        return self._buscar_um(SQL_PRONTUARIO_POR_ID_PARA_ATUALIZAR, (prontuario_id,))

    def buscar_por_paciente(self, paciente_id: str) -> Linha | None:
        return self._buscar_um(SQL_PRONTUARIO_POR_PACIENTE, (paciente_id,))

    def buscar_por_paciente_compartilhado(self, paciente_id: str) -> Linha | None:
        """Lê o prontuário com FOR SHARE: conflita com o FOR UPDATE do encerramento.

        Usado ao criar sessão e ao marcar realizado (V4). Se o encerramento
        chegou antes, esta leitura espera e depois vê o prontuário encerrado;
        se chegou depois, é o encerramento que espera.
        """
        return self._buscar_um(SQL_PRONTUARIO_POR_PACIENTE_COMPARTILHADO, (paciente_id,))

    def listar_do_psicologo(self, psicologo_id: str) -> list[Linha]:
        """Usa o índice ix_prontuario_psicologo_responsavel. Sem conteúdo clínico."""
        return self._buscar_varios(SQL_LISTAR_DO_PSICOLOGO, (psicologo_id,))

    def atualizar_textos(
        self, prontuario_id: str, atualizado_em: datetime, *,
        demanda_inicial: bytes | None, objetivos_trabalho: bytes | None,
    ) -> Linha | None:
        """Devolve None se o atualizado_em não bater (edição simultânea)."""
        return self._executar_retornando(
            SQL_ATUALIZAR_TEXTOS,
            (demanda_inicial, objetivos_trabalho, prontuario_id, atualizado_em),
        )

    def mudar_situacao(self, prontuario_id: str, de: str, para: str) -> Linha | None:
        """None se o prontuário não estava na situação esperada."""
        return self._executar_retornando(SQL_MUDAR_SITUACAO, (para, prontuario_id, de))


# --------------------------------------------------------------------------
# prontuario_encerramento (somente inclusão)
# --------------------------------------------------------------------------

COLUNAS_ENCERRAMENTO = (
    "id, prontuario_id, data_encerramento, motivo, observacoes, registrado_por, criado_em"
)

SQL_INSERIR_ENCERRAMENTO = f"""
    INSERT INTO prontuario_encerramento (
        prontuario_id, data_encerramento, motivo, observacoes, registrado_por
    )
    VALUES (%s, %s, %s, %s, %s)
    RETURNING {COLUNAS_ENCERRAMENTO}
"""

SQL_LISTAR_ENCERRAMENTOS = f"""
    SELECT {COLUNAS_ENCERRAMENTO}
      FROM prontuario_encerramento
     WHERE prontuario_id = %s
     ORDER BY criado_em, id
"""


class RepositorioProntuarioEncerramento(RepositorioBase):
    def inserir(
        self, prontuario_id: str, *, data_encerramento: date, motivo: str,
        observacoes: bytes | None, registrado_por: str,
    ) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR_ENCERRAMENTO,
            (prontuario_id, data_encerramento, motivo, observacoes, registrado_por),
        )

    def listar_por_prontuario(self, prontuario_id: str) -> list[Linha]:
        """Usa o índice ix_prontuario_encerramento_prontuario."""
        return self._buscar_varios(SQL_LISTAR_ENCERRAMENTOS, (prontuario_id,))


# --------------------------------------------------------------------------
# sessao
# --------------------------------------------------------------------------

COLUNAS_SESSAO = (
    "id, agendamento_id, anotacoes_topicos, registro_evolucao, situacao_registro, "
    "finalizado_por, finalizado_em, criado_em, atualizado_em"
)

SQL_INSERIR_SESSAO = f"""
    INSERT INTO sessao (agendamento_id, anotacoes_topicos, registro_evolucao)
    VALUES (%s, %s, %s)
    RETURNING {COLUNAS_SESSAO}
"""

SQL_SESSAO_POR_ID = f"SELECT {COLUNAS_SESSAO} FROM sessao WHERE id = %s"

SQL_SESSAO_POR_AGENDAMENTO = f"SELECT {COLUNAS_SESSAO} FROM sessao WHERE agendamento_id = %s"

SQL_ATUALIZAR_SESSAO = f"""
    UPDATE sessao
       SET anotacoes_topicos = %s, registro_evolucao = %s, atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s AND situacao_registro = 'rascunho'
    RETURNING {COLUNAS_SESSAO}
"""

# As anotações em tópicos são apagadas ao finalizar, como exigem o
# ck_sessao_finalizacao e o comentário da coluna.
SQL_FINALIZAR_SESSAO = f"""
    UPDATE sessao
       SET situacao_registro = 'finalizado', finalizado_por = %s, finalizado_em = now(),
           anotacoes_topicos = NULL, atualizado_em = now()
     WHERE id = %s AND atualizado_em = %s AND situacao_registro = 'rascunho'
    RETURNING {COLUNAS_SESSAO}
"""

SQL_EXCLUIR_SESSAO = "DELETE FROM sessao WHERE id = %s AND situacao_registro = 'rascunho'"

# Sem conteúdo clínico: a data do atendimento vem do agendamento
SQL_LISTAR_DO_PACIENTE = """
    SELECT s.id, s.agendamento_id, a.inicio AS data_atendimento, s.situacao_registro,
           s.finalizado_em
      FROM sessao s
      JOIN agendamento a ON a.id = s.agendamento_id
     WHERE a.paciente_id = %s
     ORDER BY a.inicio, s.id
"""

SQL_CONTAR_RASCUNHOS_DO_PACIENTE = """
    SELECT count(*) AS total
      FROM sessao s
      JOIN agendamento a ON a.id = s.agendamento_id
     WHERE a.paciente_id = %s AND s.situacao_registro = 'rascunho'
"""


class RepositorioSessao(RepositorioBase):
    def inserir(
        self, agendamento_id: str, *, anotacoes_topicos: bytes | None,
        registro_evolucao: bytes | None,
    ) -> Linha:
        return self._executar_retornando(
            SQL_INSERIR_SESSAO, (agendamento_id, anotacoes_topicos, registro_evolucao)
        )

    def buscar_por_id(self, sessao_id: str) -> Linha | None:
        return self._buscar_um(SQL_SESSAO_POR_ID, (sessao_id,))

    def buscar_por_agendamento(self, agendamento_id: str) -> Linha | None:
        return self._buscar_um(SQL_SESSAO_POR_AGENDAMENTO, (agendamento_id,))

    def atualizar_textos(
        self, sessao_id: str, atualizado_em: datetime, *,
        anotacoes_topicos: bytes | None, registro_evolucao: bytes | None,
    ) -> Linha | None:
        """None se o atualizado_em não bater ou se a sessão já foi finalizada."""
        return self._executar_retornando(
            SQL_ATUALIZAR_SESSAO,
            (anotacoes_topicos, registro_evolucao, sessao_id, atualizado_em),
        )

    def finalizar(self, sessao_id: str, atualizado_em: datetime, usuario_id: str) -> Linha | None:
        """None se o atualizado_em não bater ou se a sessão já foi finalizada."""
        return self._executar_retornando(
            SQL_FINALIZAR_SESSAO, (usuario_id, sessao_id, atualizado_em)
        )

    def excluir(self, sessao_id: str) -> int:
        """Exclusão física, só de rascunho. Devolve quantas linhas foram apagadas."""
        return self._executar(SQL_EXCLUIR_SESSAO, (sessao_id,))

    def listar_do_paciente(self, paciente_id: str) -> list[Linha]:
        return self._buscar_varios(SQL_LISTAR_DO_PACIENTE, (paciente_id,))

    def contar_rascunhos_do_paciente(self, paciente_id: str) -> int:
        return self._buscar_um(SQL_CONTAR_RASCUNHOS_DO_PACIENTE, (paciente_id,))["total"]


# --------------------------------------------------------------------------
# sessao_adendo (somente inclusão)
# --------------------------------------------------------------------------

COLUNAS_ADENDO = "id, sessao_id, texto, autor_id, criado_em"

SQL_INSERIR_ADENDO = f"""
    INSERT INTO sessao_adendo (sessao_id, texto, autor_id)
    VALUES (%s, %s, %s)
    RETURNING {COLUNAS_ADENDO}
"""

SQL_LISTAR_ADENDOS = f"""
    SELECT {COLUNAS_ADENDO}
      FROM sessao_adendo
     WHERE sessao_id = %s
     ORDER BY criado_em, id
"""


class RepositorioSessaoAdendo(RepositorioBase):
    def inserir(self, sessao_id: str, texto: bytes, autor_id: str) -> Linha:
        return self._executar_retornando(SQL_INSERIR_ADENDO, (sessao_id, texto, autor_id))

    def listar_por_sessao(self, sessao_id: str) -> list[Linha]:
        """Usa o índice ix_sessao_adendo_sessao."""
        return self._buscar_varios(SQL_LISTAR_ADENDOS, (sessao_id,))
