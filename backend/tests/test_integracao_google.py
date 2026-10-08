"""Testes da Etapa 10: integração com o Google Calendar.

Nenhum teste chama o Google de verdade. O Google é simulado com
httpx.MockTransport, injetado no lugar da dependência obter_cliente_http.
"""

from __future__ import annotations

import dataclasses
import json
import pathlib
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import fastapi
import httpx
import jwt
import psycopg
import pytest
from cryptography.fernet import Fernet

from app import config as modulo_config
from app.config import carregar, config
from app.db import criar_conexao, obter_conexao
from app.erros_banco import traduzir_erro
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.integracoes.google import TEMPO_LIMITE_SEGUNDOS, obter_cliente_http
from app.seguranca import cripto
from app.seguranca.token import (
    MENSAGEM_TOKEN_INVALIDO,
    criar_state,
    criar_token,
)
from tests.test_agenda import (  # noqa: F401  (c é fixture)
    SEGUNDA,
    acao,
    agendar,
    agendar_ok,
    c,
    corpo,
    gravar,
    gravar_no_passado,
    local,
)
from tests.test_pacientes import gravar_paciente
from tests.test_usuarios import (  # noqa: F401  (cliente é fixture)
    auditoria,
    cliente,
    token_de,
)

URL_TOKEN = "https://oauth2.googleapis.com/token"


# --------------------------------------------------------------------------
# Google simulado
# --------------------------------------------------------------------------


class GoogleFalso:
    """Imita as rotas do OAuth e do Calendar que o sistema usa.

    Guarda cada requisição recebida, para os testes inspecionarem o que saiu do
    sistema. As chaves fora_do_ar, lento e revogado simulam as falhas.
    """

    def __init__(self) -> None:
        self.requisicoes: list[httpx.Request] = []
        self.agendas: dict[str, dict] = {}
        self.eventos: dict[str, dict[str, dict]] = {}
        self.fora_do_ar = False
        self.lento = False
        self.revogado = False
        self.revogados: list[str] = []
        self.ao_criar_evento = None
        self._sequencia = 0

    def _novo_id(self, prefixo: str) -> str:
        self._sequencia += 1
        return f"{prefixo}-{self._sequencia}"

    def __call__(self, requisicao: httpx.Request) -> httpx.Response:
        self.requisicoes.append(requisicao)
        if self.fora_do_ar:
            raise httpx.ConnectError("Google fora do ar", request=requisicao)
        if self.lento:
            raise httpx.ReadTimeout("Google lento", request=requisicao)

        url = requisicao.url
        if str(url).startswith(URL_TOKEN):
            return self._token(parse_qs(requisicao.content.decode()))
        if url.host == "oauth2.googleapis.com" and url.path == "/revoke":
            self.revogados.append(parse_qs(requisicao.content.decode())["token"][0])
            return httpx.Response(200)

        partes = url.path.removeprefix("/calendar/v3/").split("/")
        if partes == ["calendars"] and requisicao.method == "POST":
            agenda_id = f"{self._novo_id('agenda')}@group.calendar.google.com"
            self.agendas[agenda_id] = json.loads(requisicao.content)
            self.eventos[agenda_id] = {}
            return httpx.Response(200, json={"id": agenda_id})

        agenda_id = partes[1]
        if agenda_id not in self.agendas:
            return httpx.Response(404, json={"error": {"code": 404}})
        eventos = self.eventos[agenda_id]
        if len(partes) == 2 and requisicao.method == "GET":
            return httpx.Response(200, json={"id": agenda_id})
        if len(partes) == 3 and requisicao.method == "POST":
            if self.ao_criar_evento:
                self.ao_criar_evento()
            evento_id = self._novo_id("evento")
            eventos[evento_id] = json.loads(requisicao.content)
            return httpx.Response(200, json={"id": evento_id})

        evento_id = partes[3]
        if evento_id not in eventos:
            return httpx.Response(404, json={"error": {"code": 404}})
        if requisicao.method == "PATCH":
            eventos[evento_id].update(json.loads(requisicao.content))
            return httpx.Response(200, json={"id": evento_id})
        if requisicao.method == "DELETE":
            del eventos[evento_id]
            return httpx.Response(204)
        return httpx.Response(405)

    def _token(self, formulario: dict) -> httpx.Response:
        tipo = formulario["grant_type"][0]
        if tipo == "authorization_code":
            if formulario["code"][0] != "codigo-bom":
                return httpx.Response(400, json={"error": "invalid_grant"})
            return httpx.Response(
                200, json={"access_token": "acesso-inicial", "refresh_token": "refresh-secreto"}
            )
        if self.revogado:
            return httpx.Response(400, json={"error": "invalid_grant"})
        return httpx.Response(200, json={"access_token": self._novo_id("acesso")})

    # Consultas de apoio

    def chamadas(self, metodo: str | None = None, trecho: str = "") -> list[httpx.Request]:
        return [
            r for r in self.requisicoes
            if (metodo is None or r.method == metodo) and trecho in str(r.url)
        ]

    def eventos_da_agenda(self, agenda_id: str) -> dict[str, dict]:
        return self.eventos.get(agenda_id, {})


@pytest.fixture
def google_ligado(monkeypatch):
    """Configuração com o cliente OAuth e uma chave de criptografia gerada no teste."""
    ligada = dataclasses.replace(
        modulo_config.config,
        google_client_id="cliente-teste",
        google_client_secret="segredo-teste",
        google_redirect_uri="http://localhost:8000/api/integracoes/google/callback",
        chaves_criptografia=(Fernet.generate_key().decode(),),
    )
    monkeypatch.setattr(modulo_config, "config", ligada)
    return ligada


@pytest.fixture
def google_desligado(monkeypatch):
    """Sem o cliente OAuth, qualquer que seja o .env de quem roda os testes."""
    desligada = dataclasses.replace(
        modulo_config.config, google_client_id="", google_client_secret=""
    )
    monkeypatch.setattr(modulo_config, "config", desligada)
    return desligada


@pytest.fixture
def google(cliente, google_ligado):
    """Google simulado, no lugar do cliente HTTP de verdade."""
    falso = GoogleFalso()

    def cliente_http():
        with httpx.Client(transport=httpx.MockTransport(falso)) as http:
            yield http

    cliente.app.dependency_overrides[obter_cliente_http] = cliente_http
    return falso


DESTINO_DO_RETORNO = "http://localhost:5173/configuracoes"


def chamar_callback(cliente, parametros: dict):
    """Chama o callback como o navegador vindo do Google, sem seguir o redirecionamento."""
    return cliente.get(
        "/api/integracoes/google/callback", params=parametros, follow_redirects=False
    )


def retorno(resposta) -> dict:
    """Confere o redirecionamento para a tela de configurações e lê o fragmento (F6)."""
    assert resposta.status_code == 303, resposta.text
    destino = urlsplit(resposta.headers["location"])
    assert f"{destino.scheme}://{destino.netloc}{destino.path}" == DESTINO_DO_RETORNO
    assert destino.query == ""
    return {chave: valores[0] for chave, valores in parse_qs(destino.fragment).items()}


def conectar(cliente, psicologo, codigo="codigo-bom"):
    """Faz o fluxo completo: pede a URL, tira o state dela e chama o callback."""
    autorizar = cliente.get("/api/integracoes/google/autorizar", headers=token_de(psicologo))
    assert autorizar.status_code == 200, autorizar.text
    state = parse_qs(urlsplit(autorizar.json()["url"]).query)["state"][0]
    return chamar_callback(cliente, {"code": codigo, "state": state})


def conectar_ok(cliente, psicologo) -> dict:
    resultado = retorno(conectar(cliente, psicologo))
    assert resultado["google"] == "conectado", resultado
    return resultado


def integracao_de(conexao, usuario) -> dict | None:
    linha = conexao.execute(
        "SELECT * FROM integracao_google WHERE usuario_id = %s", (usuario["id"],)
    ).fetchone()
    conexao.commit()
    return linha


def agendamento_no_banco(conexao, agendamento_id) -> dict:
    linha = conexao.execute("SELECT * FROM agendamento WHERE id = %s", (agendamento_id,)).fetchone()
    conexao.commit()
    return linha


def pendentes(conexao, psicologo) -> list[dict]:
    linhas = RepositorioAgendamento(conexao).pendentes_do_psicologo(str(psicologo["id"]))
    conexao.commit()
    return linhas


def estado(cliente, psicologo):
    return cliente.get("/api/integracoes/google", headers=token_de(psicologo))


# --------------------------------------------------------------------------
# 1. Commit antes da resposta (D-E10-5)
# --------------------------------------------------------------------------


def test_fastapi_minimo_esta_fixado_e_instalado():
    """Depends(scope="function") só existe a partir do FastAPI 0.121."""
    requisitos = (pathlib.Path(__file__).parent.parent / "requirements.txt").read_text(
        encoding="utf-8"
    )
    assert "fastapi>=0.121" in requisitos
    versao = tuple(int(parte) for parte in fastapi.__version__.split(".")[:2])
    assert versao >= (0, 121)


def test_commit_que_falha_nunca_responde_sucesso(cliente, conexao, url_banco, schema_de_teste):
    """Regressão: com o commit depois da resposta montada, este teste recebia 201.

    A conexão abaixo imita app.db.transacao, com um commit que falha, como numa
    queda de conexão. O erro traduzido é o BancoIndisponivel, 503.
    """
    from tests.test_usuarios import criar_usuario

    secretaria = criar_usuario(conexao, email="maria@clinica.com")

    def conexao_que_falha_no_commit():
        propria = criar_conexao(url_banco, schema_de_teste)
        try:
            yield propria
            raise traduzir_erro(psycopg.OperationalError("conexão perdida no commit"))
        finally:
            propria.rollback()
            propria.close()

    cliente.app.dependency_overrides[obter_conexao] = conexao_que_falha_no_commit
    resposta = cliente.post(
        "/api/pacientes",
        json={"nome_completo": "Ana Souza", "data_nascimento": "1990-01-01",
              "telefone": "11 98888-0000"},
        headers=token_de(secretaria),
    )

    assert resposta.status_code >= 500
    assert resposta.status_code == 503
    assert resposta.json() == {"detalhe": "Não foi possível falar com o banco de dados."}
    assert conexao.execute("SELECT count(*) AS total FROM paciente").fetchone()["total"] == 0
    conexao.commit()


# --------------------------------------------------------------------------
# 2. Criptografia
# --------------------------------------------------------------------------


def test_cifra_e_decifra():
    chaves = (Fernet.generate_key().decode(),)

    cifrado = cripto.cifrar(b"refresh-secreto", chaves=chaves)

    assert cifrado != b"refresh-secreto"
    assert cripto.decifrar(cifrado, chaves=chaves) == b"refresh-secreto"


def test_dado_cifrado_com_chave_antiga_continua_legivel_com_chave_nova_na_frente():
    antiga, nova = Fernet.generate_key().decode(), Fernet.generate_key().decode()
    cifrado = cripto.cifrar(b"refresh-secreto", chaves=(antiga,))

    assert cripto.decifrar(cifrado, chaves=(nova, antiga)) == b"refresh-secreto"
    # A nova é a que cifra daqui em diante
    assert cripto.decifrar(cripto.cifrar(b"x", chaves=(nova, antiga)), chaves=(nova,)) == b"x"


def test_sem_chave_da_erro_claro(monkeypatch):
    sem_chave = dataclasses.replace(modulo_config.config, chaves_criptografia=())
    monkeypatch.setattr(modulo_config, "config", sem_chave)

    with pytest.raises(cripto.ErroCriptografia, match="CHAVES_CRIPTOGRAFIA não está configurada"):
        cripto.cifrar(b"x")
    with pytest.raises(cripto.ErroCriptografia, match="CHAVES_CRIPTOGRAFIA não está configurada"):
        cripto.decifrar(b"x")


def test_chave_que_nao_serve_da_erro_claro():
    cifrado = cripto.cifrar(b"x", chaves=(Fernet.generate_key().decode(),))

    with pytest.raises(cripto.ErroCriptografia, match="nenhuma das chaves"):
        cripto.decifrar(cifrado, chaves=(Fernet.generate_key().decode(),))


def test_chave_nunca_e_gerada_na_inicializacao():
    assert carregar({}).chaves_criptografia == ()


def test_producao_exige_chave_de_criptografia():
    with pytest.raises(ValueError, match="CHAVES_CRIPTOGRAFIA é obrigatória"):
        carregar({"AMBIENTE": "producao", "DATABASE_URL": "postgresql://exemplo/banco",
                  "JWT_SEGREDO": "exemplo"})


def test_chave_malformada_impede_a_subida():
    with pytest.raises(ValueError, match="a chave 2 não é uma chave Fernet"):
        carregar({"CHAVES_CRIPTOGRAFIA": f"{Fernet.generate_key().decode()},abc"})


def test_token_gravado_no_banco_nunca_esta_em_texto(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)

    gravado = bytes(integracao_de(conexao, c.ana)["refresh_token_cifrado"])

    assert b"refresh-secreto" not in gravado
    assert cripto.decifrar(gravado) == b"refresh-secreto"


# --------------------------------------------------------------------------
# 3. State do OAuth e token de login
# --------------------------------------------------------------------------


def _state_com(conteudo_extra: dict, *, segredo=None, minutos=10) -> str:
    agora = datetime.now(timezone.utc)
    conteudo = {"iat": agora, "exp": agora + timedelta(minutes=minutos), **conteudo_extra}
    return jwt.encode(conteudo, segredo or config.jwt_segredo, algorithm="HS256")


@pytest.mark.parametrize(
    "tipo",
    ["ausente", "adulterado", "outro_segredo", "vencido", "outra_finalidade", "token_de_login"],
)
def test_callback_recusa_state_invalido(cliente, conexao, google, c, tipo):
    ana = str(c.ana["id"])
    valido = criar_state(ana)
    states = {
        "ausente": None,
        "adulterado": valido[:-2] + ("AA" if not valido.endswith("AA") else "BB"),
        "outro_segredo": criar_state(ana, segredo="outro-segredo-com-tamanho-suficiente-hs256"),
        "vencido": criar_state(ana, agora=datetime.now(timezone.utc) - timedelta(minutes=11)),
        "outra_finalidade": _state_com({"sub": ana, "finalidade": "redefinir_senha"}),
        "token_de_login": criar_token(ana)[0],
    }
    parametros = {"code": "codigo-bom"}
    if states[tipo] is not None:
        parametros["state"] = states[tipo]

    resposta = chamar_callback(cliente, parametros)

    assert retorno(resposta) == {"google": "erro", "motivo": "invalido"}
    assert google.requisicoes == []
    assert integracao_de(conexao, c.ana) is None


def test_state_valido_identifica_o_usuario_certo(cliente, conexao, google, c):
    conectar_ok(cliente, c.bruno)

    assert integracao_de(conexao, c.bruno) is not None
    assert integracao_de(conexao, c.ana) is None


def test_state_nao_vale_como_token_de_login(cliente, c):
    state = criar_state(str(c.ana["id"]))

    resposta = cliente.get("/api/agendamentos", headers={"Authorization": f"Bearer {state}"})

    assert resposta.status_code == 401
    assert resposta.json()["detalhe"] == MENSAGEM_TOKEN_INVALIDO


def test_url_de_autorizacao_pede_o_escopo_minimo_e_o_refresh_token(cliente, google, c):
    resposta = cliente.get("/api/integracoes/google/autorizar", headers=token_de(c.ana))

    assert resposta.status_code == 200
    url = urlsplit(resposta.json()["url"])
    parametros = {chave: valor[0] for chave, valor in parse_qs(url.query).items()}
    assert f"{url.scheme}://{url.netloc}{url.path}" == "https://accounts.google.com/o/oauth2/v2/auth"
    assert parametros["scope"] == "https://www.googleapis.com/auth/calendar.app.created"
    assert parametros["access_type"] == "offline"
    assert parametros["prompt"] == "consent"
    assert parametros["client_id"] == "cliente-teste"
    assert parametros["redirect_uri"] == "http://localhost:8000/api/integracoes/google/callback"
    assert google.requisicoes == []


# --------------------------------------------------------------------------
# 4. Conexão
# --------------------------------------------------------------------------


def test_conectar_cria_a_agenda_dedicada_e_grava_a_integracao(cliente, conexao, google, c):
    resposta = conectar(cliente, c.ana)

    assert retorno(resposta) == {"google": "conectado", "enviados": "0", "falhas": "0"}
    assert list(google.agendas.values()) == [
        {"summary": "Clínica - Atendimentos", "timeZone": "America/Sao_Paulo"}
    ]
    integracao = integracao_de(conexao, c.ana)
    assert integracao["ativa"] is True
    assert integracao["google_calendar_id"] in google.agendas
    assert auditoria(conexao)[-1] == {
        "acao": "criar", "entidade": "integracao_google",
        "entidade_id": str(integracao["id"]), "usuario_id": str(c.ana["id"]),
    }
    assert estado(cliente, c.ana).json()["conectada"] is True


def test_reconectar_com_a_agenda_existente_a_reaproveita(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    primeira = integracao_de(conexao, c.ana)

    conectar_ok(cliente, c.ana)

    segunda = integracao_de(conexao, c.ana)
    assert len(google.agendas) == 1
    assert segunda["google_calendar_id"] == primeira["google_calendar_id"]
    assert segunda["id"] == primeira["id"]
    assert auditoria(conexao)[-1]["acao"] == "editar"


def test_reconectar_com_a_agenda_apagada_cria_outra_e_reenvia(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    agenda_antiga = integracao_de(conexao, c.ana)["google_calendar_id"]
    del google.agendas[agenda_antiga]  # o psicólogo apagou a agenda no Google

    resposta = conectar_ok(cliente, c.ana)

    agenda_nova = integracao_de(conexao, c.ana)["google_calendar_id"]
    assert agenda_nova != agenda_antiga
    assert resposta == {"google": "conectado", "enviados": "1", "falhas": "0"}
    linha = agendamento_no_banco(conexao, criado["id"])
    assert linha["google_event_id"] in google.eventos_da_agenda(agenda_nova)
    assert linha["google_event_id"] != criado.get("google_event_id")


def test_conectar_envia_so_os_futuros_em_aberto(cliente, conexao, google, c):
    futuro = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    confirmado = agendar_ok(cliente, c, local(SEGUNDA, "10:00"))
    acao(cliente, confirmado["id"], "confirmar", c.secretaria)
    gravar(conexao, c.paciente, c.ana, local(SEGUNDA, "11:00"), status="cancelado")
    gravar_no_passado(conexao, c)

    resposta = conectar_ok(cliente, c.ana)

    assert resposta == {"google": "conectado", "enviados": "2", "falhas": "0"}
    agenda = integracao_de(conexao, c.ana)["google_calendar_id"]
    assert len(google.eventos_da_agenda(agenda)) == 2
    for enviado in (futuro, confirmado):
        assert agendamento_no_banco(conexao, enviado["id"])["google_event_id"] is not None


def test_codigo_recusado_pelo_google_nao_grava_nada(cliente, conexao, google, c):
    resposta = conectar(cliente, c.ana, codigo="codigo-ruim")

    assert retorno(resposta) == {"google": "erro", "motivo": "indisponivel"}
    assert integracao_de(conexao, c.ana) is None


def test_recusa_no_google_volta_para_a_tela_com_o_motivo(cliente, conexao, google, c):
    """A pessoa cancelou no Google, que volta sem code e com error."""
    state = criar_state(str(c.ana["id"]))

    resposta = chamar_callback(cliente, {"state": state, "error": "access_denied"})

    assert retorno(resposta) == {"google": "erro", "motivo": "recusado"}
    assert "access_denied" not in resposta.headers["location"]
    assert integracao_de(conexao, c.ana) is None
    assert google.requisicoes == []


def test_retorno_nunca_leva_code_state_nem_token(cliente, conexao, google, c):
    autorizar = cliente.get("/api/integracoes/google/autorizar", headers=token_de(c.ana))
    state = parse_qs(urlsplit(autorizar.json()["url"]).query)["state"][0]

    sucesso = chamar_callback(cliente, {"code": "codigo-bom", "state": state})
    falha = chamar_callback(cliente, {"code": "codigo-ruim", "state": state})

    assert retorno(sucesso)["google"] == "conectado"
    assert retorno(falha)["google"] == "erro"
    for resposta in (sucesso, falha):
        destino = resposta.headers["location"]
        assert "codigo-" not in destino
        assert state not in destino
        assert "token" not in destino
    # Nenhum dado do token do Google vai para o endereço.
    for valor in integracao_de(conexao, c.ana).values():
        if isinstance(valor, str) and len(valor) > 8:
            assert valor not in sucesso.headers["location"]


def test_retorno_usa_o_frontend_url_configurado(cliente, google, c, monkeypatch):
    outro = dataclasses.replace(modulo_config.config, frontend_url="https://clinica.exemplo.com")
    monkeypatch.setattr(modulo_config, "config", outro)

    resposta = chamar_callback(cliente, {"code": "codigo-bom"})

    assert resposta.status_code == 303
    assert resposta.headers["location"] == (
        "https://clinica.exemplo.com/configuracoes#google=erro&motivo=invalido"
    )


# --------------------------------------------------------------------------
# 5. Sincronização
# --------------------------------------------------------------------------


def test_criar_agendamento_cria_evento_e_grava_os_dois_campos(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)

    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    assert criado["google"] == {"situacao": "sincronizado", "motivo": None}
    linha = agendamento_no_banco(conexao, criado["id"])
    agenda = integracao_de(conexao, c.ana)["google_calendar_id"]
    evento = google.eventos_da_agenda(agenda)[linha["google_event_id"]]
    assert evento["summary"] == "Atendimento (presencial)"
    assert datetime.fromisoformat(evento["start"]["dateTime"]) == local(SEGUNDA, "09:00")
    assert datetime.fromisoformat(evento["end"]["dateTime"]) == local(SEGUNDA, "10:00")
    assert evento["start"]["timeZone"] == "America/Sao_Paulo"
    assert linha["google_sincronizado_em"] is not None


def test_depois_de_sincronizar_o_agendamento_nao_fica_pendente(cliente, conexao, google, c):
    """D-E10-9: os dois campos recebem o mesmo now() do banco."""
    conectar_ok(cliente, c.ana)

    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    linha = agendamento_no_banco(conexao, criado["id"])
    assert linha["google_sincronizado_em"] == linha["atualizado_em"]
    assert pendentes(conexao, c.ana) == []
    assert estado(cliente, c.ana).json()["pendentes"] == 0


def test_resposta_traz_o_atualizado_em_depois_da_sincronizacao(cliente, conexao, google, c):
    """A edição seguinte, com o atualizado_em da resposta, não dá 409."""
    conectar_ok(cliente, c.ana)
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    no_banco = agendamento_no_banco(conexao, criado["id"])

    resposta = cliente.patch(
        f"/api/agendamentos/{criado['id']}",
        json={"modalidade": "online", "atualizado_em": criado["atualizado_em"]},
        headers=token_de(c.secretaria),
    )

    assert datetime.fromisoformat(criado["atualizado_em"]) == no_banco["atualizado_em"]
    assert resposta.status_code == 200, resposta.text


def test_alterar_horario_altera_o_evento(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = cliente.patch(
        f"/api/agendamentos/{criado['id']}",
        json={"inicio": local(SEGUNDA, "15:00").isoformat(), "modalidade": "online",
              "atualizado_em": criado["atualizado_em"]},
        headers=token_de(c.secretaria),
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["google"]["situacao"] == "sincronizado"
    agenda = integracao_de(conexao, c.ana)["google_calendar_id"]
    eventos = google.eventos_da_agenda(agenda)
    assert len(eventos) == 1
    evento = eventos[agendamento_no_banco(conexao, criado["id"])["google_event_id"]]
    assert datetime.fromisoformat(evento["start"]["dateTime"]) == local(SEGUNDA, "15:00")
    assert evento["summary"] == "Atendimento (online)"
    assert len(google.chamadas("PATCH")) == 1
    assert pendentes(conexao, c.ana) == []


def test_evento_apagado_no_google_e_criado_de_novo_na_alteracao(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    agenda = integracao_de(conexao, c.ana)["google_calendar_id"]
    google.eventos[agenda].clear()

    resposta = cliente.patch(
        f"/api/agendamentos/{criado['id']}",
        json={"modalidade": "online", "atualizado_em": criado["atualizado_em"]},
        headers=token_de(c.secretaria),
    )

    assert resposta.json()["google"]["situacao"] == "sincronizado"
    assert len(google.eventos_da_agenda(agenda)) == 1


def test_cancelar_exclui_o_evento_e_limpa_o_identificador(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = acao(cliente, criado["id"], "cancelar", c.secretaria, origem="profissional")

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["google"]["situacao"] == "sincronizado"
    agenda = integracao_de(conexao, c.ana)["google_calendar_id"]
    assert google.eventos_da_agenda(agenda) == {}
    assert agendamento_no_banco(conexao, criado["id"])["google_event_id"] is None
    assert pendentes(conexao, c.ana) == []


def test_trocar_de_psicologo_move_o_evento(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    conectar_ok(cliente, c.bruno)
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = cliente.patch(
        f"/api/agendamentos/{criado['id']}",
        json={"psicologo_id": str(c.bruno["id"]), "atualizado_em": criado["atualizado_em"]},
        headers=token_de(c.secretaria),
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["google"]["situacao"] == "sincronizado"
    agenda_ana = integracao_de(conexao, c.ana)["google_calendar_id"]
    agenda_bruno = integracao_de(conexao, c.bruno)["google_calendar_id"]
    assert google.eventos_da_agenda(agenda_ana) == {}
    evento_id = agendamento_no_banco(conexao, criado["id"])["google_event_id"]
    assert list(google.eventos_da_agenda(agenda_bruno)) == [evento_id]


def test_trocar_para_psicologo_sem_integracao_tira_o_evento_do_anterior(
    cliente, conexao, google, c
):
    conectar_ok(cliente, c.ana)
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = cliente.patch(
        f"/api/agendamentos/{criado['id']}",
        json={"psicologo_id": str(c.bruno["id"]), "atualizado_em": criado["atualizado_em"]},
        headers=token_de(c.secretaria),
    )

    assert resposta.json()["google"]["situacao"] == "sem_integracao"
    agenda_ana = integracao_de(conexao, c.ana)["google_calendar_id"]
    assert google.eventos_da_agenda(agenda_ana) == {}
    assert agendamento_no_banco(conexao, criado["id"])["google_event_id"] is None


def test_confirmar_realizado_e_falta_nao_chamam_o_google(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    passado_1 = gravar_no_passado(conexao, c)
    passado_2 = gravar_no_passado(conexao, c, horas=5)
    antes = len(google.requisicoes)

    respostas = [
        acao(cliente, criado["id"], "confirmar", c.secretaria),
        acao(cliente, passado_1["id"], "realizado", c.ana),
        acao(cliente, passado_2["id"], "falta", c.ana, cobrar=False),
    ]

    assert [r.status_code for r in respostas] == [200, 200, 200]
    assert [r.json()["google"] for r in respostas] == [None, None, None]
    assert len(google.requisicoes) == antes


def test_cada_ocorrencia_da_serie_vira_um_evento_avulso(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)

    resposta = cliente.post(
        "/api/agendamentos/recorrentes",
        json=corpo(c, local(SEGUNDA, "09:00"), frequencia="semanal",
                   data_final=(SEGUNDA + timedelta(days=14)).isoformat()),
        headers=token_de(c.secretaria),
    )

    assert resposta.status_code == 201, resposta.text
    assert [a["google"]["situacao"] for a in resposta.json()] == ["sincronizado"] * 3
    agenda = integracao_de(conexao, c.ana)["google_calendar_id"]
    eventos = google.eventos_da_agenda(agenda)
    assert len(eventos) == 3
    assert all("recurrence" not in evento for evento in eventos.values())
    # Um único access token para a série inteira
    assert len([r for r in google.chamadas("POST", URL_TOKEN)
                if b"refresh_token" in r.content and b"grant_type=refresh_token" in r.content]) == 1


# --------------------------------------------------------------------------
# 6. Conteúdo do evento: nenhum dado do paciente sai do sistema
# --------------------------------------------------------------------------


def test_nenhum_dado_do_paciente_e_enviado_ao_google(cliente, conexao, google, c):
    """Prova, para o artigo, que o Google nunca recebe a identidade do paciente.

    Olha TODAS as requisições feitas ao Google durante criação, série,
    remarcação, troca de modalidade e cancelamento, e procura cada dado do
    paciente, inteiro e em pedaços.
    """
    paciente = gravar_paciente(
        conexao, nome="Zuleica Paranhos Quintela", cpf="52998224725",
        email="zuleica.quintela@exemplo.com",
        contato_emergencia_nome="Otaviano Quintela", contato_emergencia_telefone="11 91234-5678",
    )
    conexao.execute("UPDATE paciente SET telefone = %s, atualizado_em = now() WHERE id = %s",
                    ("11 97654-3210", paciente["id"]))
    conexao.commit()
    conectar_ok(cliente, c.ana)

    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"), paciente=paciente)
    cliente.patch(
        f"/api/agendamentos/{criado['id']}",
        json={"inicio": local(SEGUNDA, "15:00").isoformat(), "modalidade": "online",
              "atualizado_em": criado["atualizado_em"]},
        headers=token_de(c.secretaria),
    )
    cliente.post(
        "/api/agendamentos/recorrentes",
        json=corpo(c, local(SEGUNDA, "10:00"), paciente=paciente, frequencia="semanal",
                   data_final=(SEGUNDA + timedelta(days=7)).isoformat()),
        headers=token_de(c.secretaria),
    )
    acao(cliente, criado["id"], "cancelar", c.secretaria, origem="profissional")

    proibidos = [
        "Zuleica", "Paranhos", "Quintela", "ZPQ", "Z.P.Q", "52998224725", "529.982.247-25",
        "zuleica.quintela@exemplo.com", "exemplo.com", "97654", "3210", "Otaviano", "91234",
        str(paciente["id"]),
    ]
    enviados = [r.content.decode() + str(r.url) for r in google.requisicoes]
    assert len(enviados) >= 6
    for texto in enviados:
        for proibido in proibidos:
            assert proibido.lower() not in texto.lower(), (proibido, texto)

    corpos_de_evento = [
        json.loads(r.content) for r in google.requisicoes
        if r.method in ("POST", "PATCH") and "/events" in r.url.path
    ]
    assert len(corpos_de_evento) == 4
    for corpo_evento in corpos_de_evento:
        # Só título genérico e horário: sem descrição, local nem convidados
        assert set(corpo_evento) == {"summary", "start", "end"}
        assert corpo_evento["summary"] in ("Atendimento (presencial)", "Atendimento (online)")


# --------------------------------------------------------------------------
# 7. Ordem em relação ao commit (D-E10-3)
# --------------------------------------------------------------------------


def test_google_so_e_chamado_depois_do_commit(cliente, conexao, google, c, url_banco,
                                              schema_de_teste):
    """No momento em que o evento é criado no Google, o agendamento já está
    efetivado: outra conexão o enxerga. E nenhuma conexão do banco está com
    transação aberta esperando o Google."""
    conectar_ok(cliente, c.ana)
    visto = {}

    def conferir_no_banco():
        with criar_conexao(url_banco, schema_de_teste) as outra:
            visto["agendamentos"] = outra.execute(
                "SELECT count(*) AS total FROM agendamento WHERE paciente_id = %s",
                (c.paciente["id"],),
            ).fetchone()["total"]
            visto["transacoes_abertas"] = outra.execute(
                "SELECT count(*) AS total FROM pg_stat_activity "
                "WHERE datname = current_database() AND pid <> pg_backend_pid() "
                "AND state LIKE 'idle in transaction%%'"
            ).fetchone()["total"]

    google.ao_criar_evento = conferir_no_banco

    agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    assert visto == {"agendamentos": 1, "transacoes_abertas": 0}


# --------------------------------------------------------------------------
# 8. Falhas do Google
# --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "falha, motivo",
    [("fora_do_ar", "Não foi possível falar com o Google."),
     ("lento", "O Google não respondeu a tempo.")],
)
def test_google_com_problema_nao_impede_o_agendamento(cliente, conexao, google, c, falha, motivo):
    conectar_ok(cliente, c.ana)
    setattr(google, falha, True)

    resposta = agendar(cliente, c, local(SEGUNDA, "09:00"))

    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["google"] == {"situacao": "falhou", "motivo": motivo}
    linha = agendamento_no_banco(conexao, resposta.json()["id"])
    assert linha["status"] == "agendado"
    assert linha["google_event_id"] is None
    assert [str(p["id"]) for p in pendentes(conexao, c.ana)] == [resposta.json()["id"]]


def test_sincronizar_reenvia_os_pendentes(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    google.fora_do_ar = True
    agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    agendar_ok(cliente, c, local(SEGUNDA, "10:00"))
    assert estado(cliente, c.ana).json()["pendentes"] == 2
    google.fora_do_ar = False

    resposta = cliente.post("/api/integracoes/google/sincronizar", headers=token_de(c.ana))

    assert resposta.status_code == 200, resposta.text
    assert resposta.json() == {"enviados": 2, "falhas": 0}
    assert pendentes(conexao, c.ana) == []
    agenda = integracao_de(conexao, c.ana)["google_calendar_id"]
    assert len(google.eventos_da_agenda(agenda)) == 2


def test_cancelamento_com_google_fora_fica_pendente_de_exclusao(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    google.fora_do_ar = True

    cancelado = acao(cliente, criado["id"], "cancelar", c.secretaria, origem="profissional")

    assert cancelado.json()["status"] == "cancelado"
    assert cancelado.json()["google"]["situacao"] == "falhou"
    assert [str(p["id"]) for p in pendentes(conexao, c.ana)] == [criado["id"]]

    google.fora_do_ar = False
    resposta = cliente.post("/api/integracoes/google/sincronizar", headers=token_de(c.ana))

    assert resposta.json() == {"enviados": 1, "falhas": 0}
    agenda = integracao_de(conexao, c.ana)["google_calendar_id"]
    assert google.eventos_da_agenda(agenda) == {}
    assert agendamento_no_banco(conexao, criado["id"])["google_event_id"] is None


def test_refresh_token_revogado_desativa_a_integracao(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    google.revogado = True

    resposta = agendar(cliente, c, local(SEGUNDA, "09:00"))

    assert resposta.status_code == 201
    assert resposta.json()["google"] == {
        "situacao": "falhou",
        "motivo": "O acesso ao Google foi revogado ou expirou. Conecte o Google de novo.",
    }
    integracao = integracao_de(conexao, c.ana)
    assert integracao["ativa"] is False
    assert auditoria(conexao)[-1] == {
        "acao": "editar", "entidade": "integracao_google",
        "entidade_id": str(integracao["id"]), "usuario_id": str(c.secretaria["id"]),
    }
    # Depois de desativada, a agenda segue sem Google, sem erro
    seguinte = agendar(cliente, c, local(SEGUNDA, "10:00"))
    assert seguinte.json()["google"]["situacao"] == "sem_integracao"


def test_toda_chamada_ao_google_tem_tempo_limite_de_10_segundos(cliente, google, c):
    conectar_ok(cliente, c.ana)
    agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    assert TEMPO_LIMITE_SEGUNDOS == 10
    assert google.requisicoes
    for requisicao in google.requisicoes:
        assert requisicao.extensions["timeout"] == {
            "connect": 10, "read": 10, "write": 10, "pool": 10,
        }


def test_sincronizar_sem_integracao_da_409(cliente, google, c):
    resposta = cliente.post("/api/integracoes/google/sincronizar", headers=token_de(c.ana))

    assert resposta.status_code == 409
    assert resposta.json()["detalhe"] == "Conecte o Google antes de sincronizar."


# --------------------------------------------------------------------------
# 9. Desconectar
# --------------------------------------------------------------------------


def test_desconectar_revoga_desativa_e_mantem_os_eventos(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    agenda = integracao_de(conexao, c.ana)["google_calendar_id"]

    resposta = cliente.post("/api/integracoes/google/desconectar", headers=token_de(c.ana))

    assert resposta.status_code == 200, resposta.text
    assert resposta.json() == {"conectada": False, "revogado_no_google": True, "motivo": None}
    assert google.revogados == ["refresh-secreto"]
    integracao = integracao_de(conexao, c.ana)
    assert integracao["ativa"] is False
    assert len(google.eventos_da_agenda(agenda)) == 1
    assert auditoria(conexao)[-1]["entidade"] == "integracao_google"
    assert estado(cliente, c.ana).json() == {
        "conectada": False, "conectada_em": None, "pendentes": 0,
    }


def test_desconectar_com_google_fora_desativa_mesmo_assim(cliente, conexao, google, c):
    conectar_ok(cliente, c.ana)
    google.fora_do_ar = True

    resposta = cliente.post("/api/integracoes/google/desconectar", headers=token_de(c.ana))

    assert resposta.status_code == 200
    assert resposta.json() == {
        "conectada": False, "revogado_no_google": False,
        "motivo": "Não foi possível falar com o Google.",
    }
    assert integracao_de(conexao, c.ana)["ativa"] is False


def test_desconectar_sem_integracao_da_409(cliente, google, c):
    resposta = cliente.post("/api/integracoes/google/desconectar", headers=token_de(c.ana))

    assert resposta.status_code == 409


def test_estado_nunca_expoe_o_token(cliente, google, c):
    conectar_ok(cliente, c.ana)

    resposta = estado(cliente, c.ana)

    assert set(resposta.json()) == {"conectada", "conectada_em", "pendentes"}
    assert "refresh" not in resposta.text


# --------------------------------------------------------------------------
# 10. Permissões
# --------------------------------------------------------------------------


@pytest.mark.parametrize("quem", ["secretaria", "admin"])
def test_quem_nao_e_psicologo_recebe_403(cliente, google, c, quem):
    cabecalho = token_de(getattr(c, quem))

    respostas = [
        cliente.get("/api/integracoes/google", headers=cabecalho),
        cliente.get("/api/integracoes/google/autorizar", headers=cabecalho),
        cliente.post("/api/integracoes/google/sincronizar", headers=cabecalho),
        cliente.post("/api/integracoes/google/desconectar", headers=cabecalho),
    ]

    assert [r.status_code for r in respostas] == [403] * 4


def test_state_de_quem_nao_e_psicologo_e_recusado(cliente, conexao, google, c):
    state = criar_state(str(c.secretaria["id"]))

    resposta = chamar_callback(cliente, {"code": "codigo-bom", "state": state})

    assert retorno(resposta) == {"google": "erro", "motivo": "sem_permissao"}
    assert google.requisicoes == []


def test_psicologo_com_acesso_administrativo_so_ve_a_propria_conta(cliente, google, c):
    """Outro psicólogo, mesmo com acesso administrativo, não mexe na conta de alguém:
    as rotas agem sempre sobre a conta de quem está logado."""
    conectar_ok(cliente, c.ana)

    carla = estado(cliente, c.carla)
    desconectar = cliente.post("/api/integracoes/google/desconectar", headers=token_de(c.carla))

    assert carla.json()["conectada"] is False
    assert desconectar.status_code == 409
    assert estado(cliente, c.ana).json()["conectada"] is True


def test_sem_login_nao_acessa(cliente, google, c):
    assert cliente.get("/api/integracoes/google").status_code == 401
    assert cliente.get("/api/integracoes/google/autorizar").status_code == 401


def test_psicologo_sem_integracao_agenda_normalmente(cliente, google, c):
    resposta = agendar(cliente, c, local(SEGUNDA, "09:00"))

    assert resposta.status_code == 201
    assert resposta.json()["google"] == {
        "situacao": "sem_integracao", "motivo": "O psicólogo não conectou o Google.",
    }
    assert google.requisicoes == []


# --------------------------------------------------------------------------
# 11. Sem configuração do Google
# --------------------------------------------------------------------------


def test_sem_configuracao_a_agenda_funciona(cliente, c, google_desligado):
    resposta = agendar(cliente, c, local(SEGUNDA, "09:00"))

    assert resposta.status_code == 201
    assert resposta.json()["google"] == {
        "situacao": "sem_integracao",
        "motivo": "A integração com o Google não está configurada neste servidor.",
    }


def test_sem_configuracao_as_rotas_da_integracao_respondem_503(cliente, c, google_desligado):
    cabecalho = token_de(c.ana)

    respostas = [
        cliente.get("/api/integracoes/google", headers=cabecalho),
        cliente.get("/api/integracoes/google/autorizar", headers=cabecalho),
        cliente.post("/api/integracoes/google/sincronizar", headers=cabecalho),
        cliente.post("/api/integracoes/google/desconectar", headers=cabecalho),
    ]
    callback = chamar_callback(cliente, {"code": "x", "state": criar_state(str(c.ana["id"]))})

    assert [r.status_code for r in respostas] == [503] * 4
    # O callback leva o navegador de volta à tela, com o motivo (F6).
    assert retorno(callback) == {"google": "erro", "motivo": "nao_configurado"}
    assert respostas[0].json()["detalhe"] == (
        "A integração com o Google não está configurada neste servidor."
    )


def test_sem_chave_de_criptografia_nao_comeca_a_conexao(cliente, google, c, monkeypatch):
    sem_chave = dataclasses.replace(modulo_config.config, chaves_criptografia=())
    monkeypatch.setattr(modulo_config, "config", sem_chave)

    resposta = cliente.get("/api/integracoes/google/autorizar", headers=token_de(c.ana))

    assert resposta.status_code == 503
    assert "chave de criptografia" in resposta.json()["detalhe"]
