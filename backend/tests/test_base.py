"""Testes da Etapa 1: configuração, erros, rota de saúde, CORS e cópia do SQL."""

from __future__ import annotations

from pathlib import Path

import pytest
from pydantic import BaseModel
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.config import carregar
from app.erros import AcessoNegado, Conflito, ErroNegocio, NaoAutenticado, NaoEncontrado, RegraViolada
from app.main import criar_app, registrar_tratadores

RAIZ = Path(__file__).resolve().parent.parent
ARQUIVO_SQL = RAIZ / "sql" / "001_criacao_banco.sql"

TABELAS_ESPERADAS = [
    "usuario",
    "paciente",
    "configuracao_atendimento",
    "horario_atendimento",
    "integracao_google",
    "responsavel_legal",
    "agendamento",
    "prontuario",
    "prontuario_encerramento",
    "sessao",
    "sessao_adendo",
    "interacao_ia",
    "cobranca",
    "pagamento",
    "log_auditoria",
]


# --------------------------------------------------------------------------
# 1. Rota de saúde
# --------------------------------------------------------------------------


def test_saude_responde_ok():
    # Configuração sem banco: esta rota não deve depender do PostgreSQL para dizer que a API subiu.
    cliente = TestClient(criar_app(carregar({})))

    resposta = cliente.get("/api/saude")

    assert resposta.status_code == 200
    corpo = resposta.json()
    assert corpo["status"] == "ok"
    assert corpo["ambiente"] == "desenvolvimento"
    assert corpo["banco"] == "nao_configurado"


def test_documentacao_no_ar():
    cliente = TestClient(criar_app(carregar({})))

    assert cliente.get("/openapi.json").status_code == 200


# --------------------------------------------------------------------------
# 2. Erros de negócio viram JSON com o código certo
# --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "erro, status",
    [
        (NaoAutenticado, 401),
        (AcessoNegado, 403),
        (NaoEncontrado, 404),
        (Conflito, 409),
        (RegraViolada, 422),
        (ErroNegocio, 400),
    ],
)
def test_erro_de_negocio_vira_resposta_json(erro, status):
    app = FastAPI()
    registrar_tratadores(app)

    @app.get("/teste")
    def rota_de_teste():
        raise erro("mensagem de teste")

    resposta = TestClient(app, raise_server_exceptions=False).get("/teste")

    assert resposta.status_code == status
    assert resposta.json() == {"detalhe": "mensagem de teste"}


# --------------------------------------------------------------------------
# 2a. Erros HTTP do Starlette também saem no formato da regra 11
# --------------------------------------------------------------------------


def test_rota_inexistente_da_404_no_formato_padrao():
    resposta = TestClient(criar_app(carregar({}))).get("/api/nao-existe")

    assert resposta.status_code == 404
    assert resposta.json() == {"detalhe": "Endereço não encontrado."}


def test_metodo_nao_permitido_da_405_no_formato_padrao():
    resposta = TestClient(criar_app(carregar({}))).delete("/api/saude")

    assert resposta.status_code == 405
    assert resposta.json() == {"detalhe": "Esta operação não é permitida neste endereço."}
    assert resposta.headers["allow"] == "GET"


def test_outro_erro_http_usa_mensagem_generica_sem_texto_original():
    app = FastAPI()
    registrar_tratadores(app)

    @app.get("/teste")
    def rota_de_teste():
        raise HTTPException(status_code=418, detail="I'm a teapot")

    resposta = TestClient(app).get("/teste")

    assert resposta.status_code == 418
    assert resposta.json() == {"detalhe": "Não foi possível atender a requisição."}


# --------------------------------------------------------------------------
# 2b. Corpo que não é JSON válido
# --------------------------------------------------------------------------


class _DadosDeTeste(BaseModel):
    email: str


def test_json_invalido_aponta_o_corpo_e_nao_a_posicao_do_erro():
    """O Pydantic põe no caminho a posição do erro no texto (por exemplo, 10). O campo
    sai como "corpo", porque o problema é o corpo inteiro."""
    app = FastAPI()
    registrar_tratadores(app)

    @app.post("/teste")
    def rota_de_teste(dados: _DadosDeTeste):
        return {}

    resposta = TestClient(app).post(
        "/teste", content=b'{"email": ', headers={"Content-Type": "application/json"}
    )

    assert resposta.status_code == 422
    assert resposta.json() == {
        "detalhe": "O corpo da requisição não é um JSON válido.",
        "erros": [{"campo": "corpo", "mensagem": "O corpo da requisição não é um JSON válido."}],
    }


# --------------------------------------------------------------------------
# 3. CORS
# --------------------------------------------------------------------------


def test_cors_libera_a_origem_configurada():
    app = criar_app(carregar({"CORS_ORIGENS": "http://localhost:5173"}))
    cliente = TestClient(app)

    resposta = cliente.get("/api/saude", headers={"Origin": "http://localhost:5173"})

    assert resposta.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_cors_nao_libera_outra_origem():
    app = criar_app(carregar({"CORS_ORIGENS": "http://localhost:5173"}))
    cliente = TestClient(app)

    resposta = cliente.get("/api/saude", headers={"Origin": "http://site-estranho.com"})

    assert "access-control-allow-origin" not in resposta.headers


# --------------------------------------------------------------------------
# 4. Configuração
# --------------------------------------------------------------------------


def test_configuracao_padrao():
    cfg = carregar({})

    assert cfg.tem_banco is False
    assert cfg.ambiente == "desenvolvimento"
    assert cfg.fuso_horario == "America/Sao_Paulo"
    assert cfg.cors_origens == ("http://localhost:5173",)
    assert cfg.em_desenvolvimento is True
    assert str(cfg.fuso) == "America/Sao_Paulo"


def test_configuracao_le_varias_origens():
    cfg = carregar({"CORS_ORIGENS": "http://localhost:5173, https://clinica.exemplo.com "})

    assert cfg.cors_origens == ("http://localhost:5173", "https://clinica.exemplo.com")


def test_configuracao_recusa_fuso_invalido():
    with pytest.raises(ValueError, match="FUSO_HORARIO"):
        carregar({"FUSO_HORARIO": "Marte/Olympus"})


def test_configuracao_recusa_ambiente_invalido():
    with pytest.raises(ValueError, match="AMBIENTE"):
        carregar({"AMBIENTE": "homologacao"})


def test_configuracao_aceita_producao():
    cfg = carregar(
        {
            "AMBIENTE": "producao",
            "DATABASE_URL": "postgresql://exemplo/banco",
            "JWT_SEGREDO": "exemplo",
            # Obrigatória em produção desde a Etapa 10: 32 bytes em base64
            "CHAVES_CRIPTOGRAFIA": "A" * 43 + "=",
        }
    )

    assert cfg.em_desenvolvimento is False
    assert cfg.tem_banco is True


def test_producao_exige_banco_configurado():
    with pytest.raises(ValueError, match="DATABASE_URL"):
        carregar({"AMBIENTE": "producao"})


def test_producao_exige_jwt_segredo():
    with pytest.raises(ValueError, match="JWT_SEGREDO"):
        carregar({"AMBIENTE": "producao", "DATABASE_URL": "postgresql://exemplo/banco"})


# --------------------------------------------------------------------------
# 5. Cópia do script do banco
# --------------------------------------------------------------------------


def test_script_do_banco_esta_no_repositorio():
    assert ARQUIVO_SQL.is_file(), "O script 001_criacao_banco.sql precisa estar em backend/sql/."

    conteudo = ARQUIVO_SQL.read_text(encoding="utf-8")

    assert conteudo.rstrip().endswith("COMMIT;")
    for tabela in TABELAS_ESPERADAS:
        assert f"CREATE TABLE {tabela} (" in conteudo, f"Tabela ausente no script: {tabela}"
    assert conteudo.count("CREATE TABLE ") == 15
    assert "CREATE EXTENSION IF NOT EXISTS btree_gist;" in conteudo


def test_migracao_002_esta_no_repositorio_sem_criar_tabela():
    """A 002 (DF6-3) só acrescenta a coluna senha_provisoria, numa transação."""
    arquivo = RAIZ / "sql" / "002_senha_provisoria.sql"
    assert arquivo.is_file(), "O script 002_senha_provisoria.sql precisa estar em backend/sql/."

    conteudo = arquivo.read_text(encoding="utf-8")

    assert "BEGIN;" in conteudo
    assert conteudo.rstrip().endswith("COMMIT;")
    assert "ADD COLUMN senha_provisoria boolean NOT NULL DEFAULT false" in conteudo
    assert "CREATE TABLE" not in conteudo


def test_migracao_003_esta_no_repositorio_sem_criar_tabela():
    """A 003 (F6) dá acesso administrativo aos psicólogos e cria a restrição."""
    arquivo = RAIZ / "sql" / "003_psicologo_administrativo.sql"
    assert arquivo.is_file(), "O script 003_psicologo_administrativo.sql precisa estar em backend/sql/."

    conteudo = arquivo.read_text(encoding="utf-8")

    assert "BEGIN;" in conteudo
    assert conteudo.rstrip().endswith("COMMIT;")
    assert "CHECK (perfil <> 'psicologo' OR acesso_administrativo)" in conteudo
    assert "atualizado_em = now()" in conteudo
    assert "CREATE TABLE" not in conteudo


# --------------------------------------------------------------------------
# Configuração dos testes, independente do .env (regra do CLAUDE.md)
# --------------------------------------------------------------------------


def test_configuracao_dos_testes_cobre_todas_as_variaveis():
    """Uma variável nova no config.py precisa de um valor próprio dos testes.
    A única que vem do .env é a DATABASE_URL do banco de teste."""
    from app.config import PADROES
    from tests.conftest import CONFIGURACAO_DOS_TESTES

    assert set(CONFIGURACAO_DOS_TESTES) == set(PADROES) - {"DATABASE_URL"}


def test_configuracao_em_uso_e_a_dos_testes_e_nao_a_do_env():
    from app.config import config
    from tests.conftest import CONFIGURACAO_DOS_TESTES

    assert config.ambiente == "desenvolvimento"
    assert config.db_schema == ""
    assert config.jwt_segredo == CONFIGURACAO_DOS_TESTES["JWT_SEGREDO"]
    assert config.jwt_expiracao_minutos == 30
    assert config.jwt_limite_sessao_horas == 12
    assert config.validar_digito_cpf is False
    assert config.google_configurado is False
    assert config.chaves_criptografia == ()
    assert config.ia_configurada is False


def test_nenhum_teste_acessa_a_rede():
    import httpx

    from tests.conftest import RedeBloqueada

    with pytest.raises(RedeBloqueada, match="oauth2.googleapis.com"):
        httpx.post("https://oauth2.googleapis.com/token", data={"code": "x"})
