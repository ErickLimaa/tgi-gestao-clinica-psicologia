"""Testes da Etapa 2: conexão, transação, tradução dos erros e auditoria.

Todos rodam contra um PostgreSQL de verdade, em um schema temporário.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app import db
from app.base.repositorio import RepositorioBase
from app.base.servico import ServicoBase, UsuarioLogado
from app.config import carregar
from app.db import transacao
from app.erros import AcessoNegado, Conflito, NaoAutenticado, RegraViolada
from app.main import criar_app
from app.modulos.auditoria.repositorio import RepositorioAuditoria

# ---------------------------------------------------------------------------
# Auxiliares
#
# Toda escrita passa pelo RepositorioDeApoio, para os erros do banco chegarem
# traduzidos como na aplicação. Só as leituras de conferência usam o cursor
# direto.
# ---------------------------------------------------------------------------


class RepositorioDeApoio(RepositorioBase):
    """Executa SQL pelo mesmo caminho da aplicação, com tradução de erros."""

    def executar(self, sql, parametros=None):
        return self._executar(sql, parametros)

    def inserir(self, sql, parametros=None):
        return self._executar_retornando(sql, parametros)


def inserir_psicologo(conexao, email: str = "psi@exemplo.com", crp: str = "CRP-06/000001") -> str:
    linha = RepositorioDeApoio(conexao).inserir(
        """
        INSERT INTO usuario (nome, email, senha_hash, perfil, acesso_administrativo, crp)
        VALUES (%s, %s, %s, 'psicologo', true, %s)
        RETURNING id
        """,
        ("Psicóloga Teste", email, "hash-ficticio", crp),
    )
    return str(linha["id"])


def inserir_paciente(conexao, nome: str = "Paciente Teste") -> str:
    linha = RepositorioDeApoio(conexao).inserir(
        """
        INSERT INTO paciente (nome_completo, data_nascimento, telefone)
        VALUES (%s, '1990-05-10', '11999990001')
        RETURNING id
        """,
        (nome,),
    )
    return str(linha["id"])


def inserir_agendamento(conexao, paciente_id, psicologo_id, inicio, fim, status="agendado") -> str:
    linha = RepositorioDeApoio(conexao).inserir(
        """
        INSERT INTO agendamento (paciente_id, psicologo_id, inicio, fim, modalidade, status)
        VALUES (%s, %s, %s, %s, 'presencial', %s)
        RETURNING id
        """,
        (paciente_id, psicologo_id, inicio, fim, status),
    )
    return str(linha["id"])


# ---------------------------------------------------------------------------
# 1. Conexão e transação
# ---------------------------------------------------------------------------


def test_conexao_responde(conexao):
    with conexao.cursor() as cursor:
        cursor.execute("SELECT 1 AS um")
        assert cursor.fetchone()["um"] == 1


def test_schema_de_teste_tem_as_15_tabelas(conexao, schema_de_teste):
    with conexao.cursor() as cursor:
        cursor.execute(
            """
            SELECT count(*) AS total
              FROM information_schema.tables
             WHERE table_schema = %s AND table_type = 'BASE TABLE'
            """,
            (schema_de_teste,),
        )
        assert cursor.fetchone()["total"] == 15


def test_transacao_confirma_no_fim(url_banco, schema_de_teste, conexao):
    with transacao(url_banco, schema_de_teste) as conexao_da_transacao:
        inserir_psicologo(conexao_da_transacao, email="commit@exemplo.com")

    with conexao.cursor() as cursor:
        cursor.execute("SELECT count(*) AS total FROM usuario WHERE email = 'commit@exemplo.com'")
        assert cursor.fetchone()["total"] == 1


def test_transacao_desfaz_quando_da_erro(url_banco, schema_de_teste, conexao):
    with pytest.raises(RegraViolada):
        with transacao(url_banco, schema_de_teste) as conexao_da_transacao:
            inserir_psicologo(conexao_da_transacao, email="rollback@exemplo.com")
            raise RegraViolada("erro proposital no meio da operação")

    with conexao.cursor() as cursor:
        cursor.execute(
            "SELECT count(*) AS total FROM usuario WHERE email = 'rollback@exemplo.com'"
        )
        assert cursor.fetchone()["total"] == 0


# ---------------------------------------------------------------------------
# 2. Tradução dos erros do PostgreSQL
# ---------------------------------------------------------------------------


def test_email_repetido_vira_conflito(conexao):
    inserir_psicologo(conexao)

    with pytest.raises(Conflito) as erro:
        inserir_psicologo(conexao, crp="CRP-06/000002")

    assert "e-mail" in erro.value.mensagem.lower()
    assert erro.value.status_http == 409


def test_email_com_maiuscula_vira_regra_violada(conexao):
    with pytest.raises(RegraViolada) as erro:
        RepositorioDeApoio(conexao).executar(
            """
            INSERT INTO usuario (nome, email, senha_hash, perfil, crp)
            VALUES ('Teste', 'Maiuscula@Exemplo.com', 'h', 'psicologo', 'CRP-06/000003')
            """
        )

    assert erro.value.status_http == 422
    assert "minúsculas" in erro.value.mensagem


def test_horario_sobreposto_vira_conflito(conexao):
    psicologo = inserir_psicologo(conexao)
    paciente = inserir_paciente(conexao)
    inserir_agendamento(conexao, paciente, psicologo, "2026-10-05 14:00-03", "2026-10-05 15:00-03")

    with pytest.raises(Conflito) as erro:
        inserir_agendamento(
            conexao, paciente, psicologo, "2026-10-05 14:30-03", "2026-10-05 15:30-03"
        )

    assert "ocupado" in erro.value.mensagem.lower()


def test_agendamento_encostado_e_aceito(conexao):
    psicologo = inserir_psicologo(conexao)
    paciente = inserir_paciente(conexao)
    inserir_agendamento(conexao, paciente, psicologo, "2026-10-05 14:00-03", "2026-10-05 15:00-03")

    segundo = inserir_agendamento(
        conexao, paciente, psicologo, "2026-10-05 15:00-03", "2026-10-05 16:00-03"
    )

    assert segundo


def test_chave_estrangeira_inexistente_vira_conflito(conexao):
    psicologo = inserir_psicologo(conexao)

    with pytest.raises(Conflito):
        inserir_agendamento(
            conexao,
            "00000000-0000-0000-0000-000000000000",
            psicologo,
            "2026-10-06 14:00-03",
            "2026-10-06 15:00-03",
        )


def test_sessao_finalizada_nao_pode_ser_alterada(conexao):
    psicologo = inserir_psicologo(conexao)
    paciente = inserir_paciente(conexao)
    agendamento = inserir_agendamento(
        conexao, paciente, psicologo, "2026-09-28 10:00-03", "2026-09-28 11:00-03", "realizado"
    )

    repositorio = RepositorioDeApoio(conexao)
    sessao = repositorio.inserir(
        """
        INSERT INTO sessao (agendamento_id, registro_evolucao, situacao_registro,
                            finalizado_por, finalizado_em)
        VALUES (%s, %s, 'finalizado', %s, now())
        RETURNING id
        """,
        (agendamento, b"evolucao cifrada", psicologo),
    )["id"]

    with pytest.raises(Conflito) as erro:
        repositorio.executar(
            "UPDATE sessao SET registro_evolucao = %s WHERE id = %s",
            (b"tentativa de alteracao", sessao),
        )

    assert "adendo" in erro.value.mensagem.lower()


def test_sessao_so_nasce_de_agendamento_realizado(conexao):
    psicologo = inserir_psicologo(conexao)
    paciente = inserir_paciente(conexao)
    agendamento = inserir_agendamento(
        conexao, paciente, psicologo, "2026-10-09 10:00-03", "2026-10-09 11:00-03"
    )

    with pytest.raises(RegraViolada) as erro:
        RepositorioDeApoio(conexao).executar(
            "INSERT INTO sessao (agendamento_id) VALUES (%s)", (agendamento,)
        )

    assert "realizado" in erro.value.mensagem.lower()


# ---------------------------------------------------------------------------
# 3. Repositório base
# ---------------------------------------------------------------------------


class RepositorioDeTeste(RepositorioBase):
    def contar_usuarios(self) -> int:
        return self._buscar_um("SELECT count(*) AS total FROM usuario")["total"]

    def listar_emails(self) -> list[str]:
        linhas = self._buscar_varios("SELECT email FROM usuario ORDER BY email")
        return [linha["email"] for linha in linhas]

    def desativar(self, usuario_id: str) -> int:
        return self._executar(
            "UPDATE usuario SET ativo = false, atualizado_em = now() WHERE id = %s",
            (usuario_id,),
        )


def test_repositorio_base_busca_e_executa(conexao):
    repositorio = RepositorioDeTeste(conexao)
    usuario = inserir_psicologo(conexao, email="a@exemplo.com")
    inserir_psicologo(conexao, email="b@exemplo.com", crp="CRP-06/000004")

    assert repositorio.contar_usuarios() == 2
    assert repositorio.listar_emails() == ["a@exemplo.com", "b@exemplo.com"]
    assert repositorio.desativar(usuario) == 1


def test_repositorio_base_devolve_none_quando_nao_acha(conexao):
    repositorio = RepositorioDeTeste(conexao)

    linha = repositorio._buscar_um(
        "SELECT id FROM usuario WHERE email = %s", ("ninguem@exemplo.com",)
    )

    assert linha is None


def test_repositorio_base_usa_parametros_e_nao_sofre_injecao(conexao):
    inserir_psicologo(conexao, email="alvo@exemplo.com")
    repositorio = RepositorioDeTeste(conexao)

    # O texto malicioso é tratado como valor, nunca como comando
    linha = repositorio._buscar_um(
        "SELECT id FROM usuario WHERE email = %s",
        ("alvo@exemplo.com' OR '1'='1",),
    )

    assert linha is None
    assert repositorio.contar_usuarios() == 1


# ---------------------------------------------------------------------------
# 4. Auditoria
# ---------------------------------------------------------------------------


def test_auditoria_registra_a_acao(conexao):
    usuario = inserir_psicologo(conexao)
    repositorio = RepositorioAuditoria(conexao)

    linha = repositorio.registrar(
        usuario_id=usuario,
        acao="criar",
        entidade="paciente",
        entidade_id="11111111-1111-1111-1111-111111111111",
        origem="interface",
        ip="192.168.0.10",
    )

    assert linha["acao"] == "criar"
    assert linha["entidade"] == "paciente"
    assert linha["ocorrido_em"] is not None


def test_auditoria_aceita_login_falho_sem_usuario(conexao):
    repositorio = RepositorioAuditoria(conexao)

    linha = repositorio.registrar(usuario_id=None, acao="login_falho", entidade="usuario")

    assert linha["usuario_id"] is None


def test_auditoria_recusa_acao_sem_usuario(conexao):
    repositorio = RepositorioAuditoria(conexao)

    with pytest.raises(RegraViolada):
        repositorio.registrar(usuario_id=None, acao="criar", entidade="paciente")


def test_auditoria_nao_pode_ser_alterada(conexao):
    usuario = inserir_psicologo(conexao)
    RepositorioAuditoria(conexao).registrar(usuario_id=usuario, acao="login", entidade="usuario")

    with pytest.raises(Conflito):
        RepositorioDeApoio(conexao).executar("UPDATE log_auditoria SET acao = 'editar'")


# ---------------------------------------------------------------------------
# 5. Serviço base
# ---------------------------------------------------------------------------


def test_servico_registra_auditoria_com_o_usuario_logado(conexao):
    usuario_id = inserir_psicologo(conexao)
    usuario = UsuarioLogado(id=usuario_id, perfil="psicologo", acesso_administrativo=True)
    servico = ServicoBase(conexao, usuario, ip="10.0.0.1", origem="assistente_ia")

    servico.registrar_auditoria("criar", "agendamento")

    with conexao.cursor() as cursor:
        cursor.execute("SELECT usuario_id, origem, ip FROM log_auditoria")
        linha = cursor.fetchone()

    assert str(linha["usuario_id"]) == usuario_id
    assert linha["origem"] == "assistente_ia"
    assert str(linha["ip"]) == "10.0.0.1"


def test_servico_sem_usuario_exige_autenticacao(conexao):
    servico = ServicoBase(conexao)

    with pytest.raises(NaoAutenticado):
        servico.exigir_autenticacao()


def test_servico_exige_acesso_administrativo(conexao):
    usuario = UsuarioLogado(id="1", perfil="secretaria", acesso_administrativo=False)
    servico = ServicoBase(conexao, usuario)

    with pytest.raises(AcessoNegado):
        servico.exigir_acesso_administrativo()


def test_servico_exige_perfil(conexao):
    usuario = UsuarioLogado(id="1", perfil="secretaria")
    servico = ServicoBase(conexao, usuario)

    assert servico.exigir_perfil("secretaria", "administrador") is usuario
    with pytest.raises(AcessoNegado):
        servico.exigir_perfil("psicologo")


def test_auditoria_some_junto_quando_a_transacao_e_desfeita(url_banco, schema_de_teste, conexao):
    usuario_id = inserir_psicologo(conexao)
    conexao.commit()

    with pytest.raises(RegraViolada):
        with transacao(url_banco, schema_de_teste) as conexao_da_transacao:
            usuario = UsuarioLogado(id=usuario_id, perfil="psicologo")
            ServicoBase(conexao_da_transacao, usuario).registrar_auditoria("criar", "paciente")
            raise RegraViolada("erro depois de registrar a auditoria")

    with conexao.cursor() as cursor:
        cursor.execute("SELECT count(*) AS total FROM log_auditoria")
        assert cursor.fetchone()["total"] == 0


# ---------------------------------------------------------------------------
# 6. Rota de saúde
# ---------------------------------------------------------------------------


def test_saude_diz_que_o_banco_esta_ok(monkeypatch):
    monkeypatch.setattr(db, "banco_disponivel", lambda: True)
    cliente = TestClient(criar_app(carregar({"DATABASE_URL": "postgresql://exemplo/banco"})))

    resposta = cliente.get("/api/saude")

    assert resposta.status_code == 200
    assert resposta.json()["banco"] == "ok"


def test_saude_responde_503_quando_o_banco_esta_fora(monkeypatch):
    monkeypatch.setattr(db, "banco_disponivel", lambda: False)
    cliente = TestClient(criar_app(carregar({"DATABASE_URL": "postgresql://exemplo/banco"})))

    resposta = cliente.get("/api/saude")

    assert resposta.status_code == 503
    corpo = resposta.json()
    assert corpo["status"] == "degradado"
    assert corpo["banco"] == "indisponivel"
