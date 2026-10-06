"""Testes da etapa RS: recuperação de senha por e-mail.

O envio é sempre simulado: o ``EnviadorFalso`` substitui a dependência
``obter_enviador_email`` e guarda as mensagens numa lista. O enviador de
verdade é testado com um ``SMTP_SSL`` falso, e o conftest.py bloqueia qualquer
conexão SMTP real.
"""

from __future__ import annotations

import dataclasses
import logging
import re
from datetime import datetime, timedelta, timezone

import pytest

from app import config as modulo_config
from app.modulos.auth import email as modulo_email
from app.modulos.auth.email import (
    ASSUNTO_REDEFINICAO,
    EnviadorEmail,
    enviar_link_de_redefinicao,
    obter_enviador_email,
)
from app.modulos.auth.servico import ServicoAutenticacao
from app.seguranca.token import (
    MENSAGEM_REDEFINICAO_INVALIDA,
    criar_proposta,
    criar_state,
    criar_token,
    criar_token_redefinicao,
    ler_token_redefinicao,
)
from tests.test_usuarios import (  # noqa: F401  (cliente é fixture)
    HASH_SENHA,
    SENHA,
    SENHA_NOVA,
    auditoria,
    cliente,
    criar_usuario,
    entrar,
)

EMAIL = "secretaria@clinica.com"
SMTP_USUARIO = "sistema@teste.invalid"
SMTP_SENHA = "senha-de-app-dos-testes"

MENSAGEM_PEDIDO = "Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha."
INVALIDO = {"detalhe": MENSAGEM_REDEFINICAO_INVALIDA}

ID_QUALQUER = "9b2f3c1e-4d5a-4e6f-8a7b-1c2d3e4f5a6b"
OUTRO_SEGREDO = "outro-segredo-com-tamanho-suficiente-para-hs256"


# --------------------------------------------------------------------------
# Apoio
# --------------------------------------------------------------------------


class EnviadorFalso:
    """Guarda cada envio no lugar de falar com o servidor de e-mail."""

    def __init__(self) -> None:
        self.enviados: list[dict] = []

    def enviar(self, destinatario: str, assunto: str, corpo: str) -> None:
        self.enviados.append({"destinatario": destinatario, "assunto": assunto, "corpo": corpo})

    def token(self, posicao: int = -1) -> str:
        """O token do link de um e-mail enviado."""
        return re.search(r"#token=(\S+)", self.enviados[posicao]["corpo"]).group(1)


class EnviadorQueFalha:
    def enviar(self, destinatario: str, assunto: str, corpo: str) -> None:
        raise ConnectionRefusedError(f"falhou ao enviar para {destinatario}: {corpo}")


@pytest.fixture
def email_ligado(monkeypatch):
    ligado = dataclasses.replace(
        modulo_config.config, smtp_usuario=SMTP_USUARIO, smtp_senha=SMTP_SENHA
    )
    monkeypatch.setattr(modulo_config, "config", ligado)
    return ligado


@pytest.fixture
def enviador(cliente, email_ligado):
    falso = EnviadorFalso()
    cliente.app.dependency_overrides[obter_enviador_email] = lambda: falso
    return falso


def pedir(cliente, email=EMAIL):
    return cliente.post("/api/auth/esqueci-senha", json={"email": email})


def redefinir(cliente, token, senha_nova=SENHA_NOVA):
    return cliente.post(
        "/api/auth/redefinir-senha", json={"token": token, "senha_nova": senha_nova}
    )


def sem_data(resposta) -> tuple:
    """Status, corpo e cabeçalhos, sem o que muda a cada requisição."""
    cabecalhos = {k: v for k, v in resposta.headers.items() if k.lower() != "date"}
    return resposta.status_code, resposta.content, cabecalhos


# --------------------------------------------------------------------------
# Token
# --------------------------------------------------------------------------


def test_token_de_redefinicao_leva_id_e_impressao():
    usuario_id = ID_QUALQUER
    token = criar_token_redefinicao(usuario_id, HASH_SENHA)

    lido_id, impressao = ler_token_redefinicao(token)

    assert lido_id == usuario_id
    assert len(impressao) == 16
    # A impressão é do hash, não a senha nem o hash inteiro
    assert impressao not in HASH_SENHA


def test_impressao_muda_quando_a_senha_muda_mesmo_igual():
    from app.seguranca import senha
    from app.seguranca.token import impressao_do_hash

    # Mesma senha, sal novo: hash e impressão diferentes
    assert impressao_do_hash(senha.gerar_hash(SENHA)) != impressao_do_hash(HASH_SENHA)


def test_token_de_redefinicao_nao_vale_como_login():
    from app.erros import NaoAutenticado
    from app.seguranca.token import ler_token

    token = criar_token_redefinicao(ID_QUALQUER, HASH_SENHA)

    with pytest.raises(NaoAutenticado):
        ler_token(token)


@pytest.mark.parametrize(
    "token",
    [
        criar_token(ID_QUALQUER)[0],
        criar_state(ID_QUALQUER),
        criar_proposta(ID_QUALQUER, "9b2f3c1e-4d5a-4e6f-8a7b-1c2d3e4f5a6c", {})[0],
        criar_token_redefinicao(ID_QUALQUER, HASH_SENHA, segredo=OUTRO_SEGREDO),
        "nao-e-um-jwt",
    ],
    ids=["login", "state_google", "proposta_ia", "outro_segredo", "texto"],
)
def test_ler_token_redefinicao_recusa_outros_tokens(token):
    from app.erros import RegraViolada

    with pytest.raises(RegraViolada, match="inválido ou expirou"):
        ler_token_redefinicao(token)


# --------------------------------------------------------------------------
# Pedido
# --------------------------------------------------------------------------


def test_pedido_sem_smtp_configurado_responde_503(cliente, conexao):
    criar_usuario(conexao, email=EMAIL)

    resposta = pedir(cliente)

    assert resposta.status_code == 503
    assert resposta.json() == {"detalhe": "O envio de e-mail não está configurado neste servidor."}


def test_pedido_responde_igual_para_cadastrado_inexistente_e_inativo(cliente, conexao, enviador):
    criar_usuario(conexao, email=EMAIL)
    criar_usuario(conexao, email="inativo@clinica.com", ativo=False)

    cadastrado = pedir(cliente, EMAIL)
    inexistente = pedir(cliente, "ninguem@clinica.com")
    inativo = pedir(cliente, "inativo@clinica.com")

    assert cadastrado.status_code == 202
    assert cadastrado.json() == {"mensagem": MENSAGEM_PEDIDO}
    assert sem_data(cadastrado) == sem_data(inexistente) == sem_data(inativo)


def test_email_so_vai_para_usuario_cadastrado_e_ativo(cliente, conexao, enviador):
    criar_usuario(conexao, email=EMAIL)
    criar_usuario(conexao, email="inativo@clinica.com", ativo=False)

    pedir(cliente, "ninguem@clinica.com")
    pedir(cliente, "inativo@clinica.com")
    pedir(cliente, EMAIL)

    assert [e["destinatario"] for e in enviador.enviados] == [EMAIL]


def test_pedido_normaliza_o_email_como_no_login(cliente, conexao, enviador):
    criar_usuario(conexao, email=EMAIL)

    resposta = pedir(cliente, "  SECRETARIA@Clinica.COM ")

    assert resposta.status_code == 202
    assert [e["destinatario"] for e in enviador.enviados] == [EMAIL]


def test_pedido_nao_grava_auditoria(cliente, conexao, enviador):
    criar_usuario(conexao, email=EMAIL)

    pedir(cliente, EMAIL)
    pedir(cliente, "ninguem@clinica.com")

    assert auditoria(conexao) == []


def test_pedido_segue_o_mesmo_caminho_sem_usuario(conexao, email_ligado):
    """Com ou sem usuário, o serviço assina um token: só o destinatário muda."""
    usuario = criar_usuario(conexao, email=EMAIL)
    servico = ServicoAutenticacao(conexao)

    destino, token = servico.pedir_redefinicao(EMAIL)
    sem_destino, token_ficticio = servico.pedir_redefinicao("ninguem@clinica.com")

    assert destino == EMAIL
    assert ler_token_redefinicao(token)[0] == str(usuario["id"])
    assert sem_destino is None
    # O token fictício tem o mesmo formato e nunca serve para nenhum usuário
    assert ler_token_redefinicao(token_ficticio)[0] == "00000000-0000-0000-0000-000000000000"


def test_corpo_do_email_tem_so_o_link(cliente, conexao, enviador):
    usuario = criar_usuario(conexao, email=EMAIL)

    pedir(cliente)

    [enviado] = enviador.enviados
    assert enviado["assunto"] == ASSUNTO_REDEFINICAO == "MindCare: redefinição de senha"
    token = enviador.token()
    assert ler_token_redefinicao(token)[0] == str(usuario["id"])
    assert enviado["corpo"] == (
        "Você pediu para redefinir sua senha no MindCare. Use o link abaixo em até 30 minutos:\n"
        "\n"
        f"http://localhost:5173/redefinir-senha#token={token}\n"
        "\n"
        "Se não foi você, ignore esta mensagem; sua senha continua a mesma.\n"
    )
    for dado in (usuario["nome"], usuario["perfil"], EMAIL):
        assert dado not in enviado["corpo"]


def test_link_usa_o_frontend_url_configurado(cliente, conexao, enviador, monkeypatch):
    monkeypatch.setattr(
        modulo_config,
        "config",
        dataclasses.replace(modulo_config.config, frontend_url="https://clinica.exemplo.com"),
    )
    criar_usuario(conexao, email=EMAIL)

    pedir(cliente)

    assert "https://clinica.exemplo.com/redefinir-senha#token=" in enviador.enviados[0]["corpo"]


def test_falha_no_envio_nao_muda_a_resposta_e_loga_so_o_tipo(
    cliente, conexao, email_ligado, caplog
):
    criar_usuario(conexao, email=EMAIL)
    cliente.app.dependency_overrides[obter_enviador_email] = lambda: EnviadorQueFalha()

    with caplog.at_level(logging.DEBUG):
        resposta = pedir(cliente)

    assert resposta.status_code == 202
    assert resposta.json() == {"mensagem": MENSAGEM_PEDIDO}
    assert "Falha ao enviar o e-mail de redefinição de senha (ConnectionRefusedError)." in caplog.text
    assert EMAIL not in caplog.text
    assert "token" not in caplog.text
    assert SMTP_SENHA not in caplog.text


def test_tarefa_sem_destinatario_nao_envia():
    falso = EnviadorFalso()

    enviar_link_de_redefinicao(falso, None, "qualquer")

    assert falso.enviados == []


# --------------------------------------------------------------------------
# Enviador de verdade, com o SMTP_SSL simulado
# --------------------------------------------------------------------------


class SmtpSslFalso:
    instancias: list["SmtpSslFalso"] = []

    def __init__(self, servidor, porta, *, timeout, context):
        self.servidor, self.porta, self.timeout, self.context = servidor, porta, timeout, context
        self.login_com = None
        self.mensagens = []
        SmtpSslFalso.instancias.append(self)

    def __enter__(self):
        return self

    def __exit__(self, *erro):
        return False

    def login(self, usuario, senha_de_app):
        self.login_com = (usuario, senha_de_app)

    def send_message(self, mensagem):
        self.mensagens.append(mensagem)


def test_enviador_real_usa_ssl_e_a_conta_do_sistema(email_ligado, monkeypatch):
    SmtpSslFalso.instancias = []
    monkeypatch.setattr(modulo_email.smtplib, "SMTP_SSL", SmtpSslFalso)

    EnviadorEmail().enviar(EMAIL, "Assunto", "Corpo do e-mail")

    [smtp] = SmtpSslFalso.instancias
    assert (smtp.servidor, smtp.porta, smtp.timeout) == ("smtp.teste.invalid", 465, 20)
    assert smtp.context is not None
    assert smtp.login_com == (SMTP_USUARIO, SMTP_SENHA)
    [mensagem] = smtp.mensagens
    assert mensagem["From"] == f"MindCare <{SMTP_USUARIO}>"
    assert mensagem["To"] == EMAIL
    assert mensagem["Subject"] == "Assunto"
    assert mensagem.get_content().strip() == "Corpo do e-mail"


def test_conexao_smtp_real_e_bloqueada_nos_testes(email_ligado):
    from tests.conftest import RedeBloqueada

    with pytest.raises(RedeBloqueada):
        EnviadorEmail().enviar(EMAIL, "Assunto", "Corpo")


# --------------------------------------------------------------------------
# Redefinição
# --------------------------------------------------------------------------


def test_redefinir_troca_a_senha_e_grava_auditoria(cliente, conexao, enviador):
    usuario = criar_usuario(conexao, email=EMAIL)
    usuario_id = str(usuario["id"])
    pedir(cliente)

    resposta = redefinir(cliente, enviador.token())

    assert resposta.status_code == 204
    assert resposta.content == b""
    assert auditoria(conexao) == [
        {"acao": "editar", "entidade": "usuario", "entidade_id": usuario_id, "usuario_id": usuario_id}
    ]
    assert entrar(cliente, EMAIL, SENHA_NOVA).status_code == 200
    assert entrar(cliente, EMAIL, SENHA).status_code == 401


def test_mesmo_link_usado_duas_vezes_e_recusado(cliente, conexao, enviador):
    criar_usuario(conexao, email=EMAIL)
    pedir(cliente)
    token = enviador.token()

    assert redefinir(cliente, token).status_code == 204
    segunda = redefinir(cliente, token, "Terceira#Senha3")

    assert segunda.status_code == 422
    assert segunda.json() == INVALIDO
    assert entrar(cliente, EMAIL, SENHA_NOVA).status_code == 200


def test_dois_links_usar_um_invalida_o_outro(cliente, conexao, enviador):
    criar_usuario(conexao, email=EMAIL)
    pedir(cliente)
    pedir(cliente)
    primeiro, segundo = enviador.token(0), enviador.token(1)

    assert redefinir(cliente, segundo).status_code == 204
    assert redefinir(cliente, primeiro, "Terceira#Senha3").json() == INVALIDO


def test_link_deixa_de_valer_se_a_senha_mudar_por_outro_caminho(cliente, conexao, enviador):
    criar_usuario(conexao, email=EMAIL)
    pedir(cliente)
    token = enviador.token()
    login = entrar(cliente, EMAIL).json()["token"]

    trocada = cliente.post(
        "/api/usuarios/eu/senha",
        json={"senha_atual": SENHA, "senha_nova": "Terceira#Senha3"},
        headers={"Authorization": f"Bearer {login}"},
    )
    assert trocada.status_code == 204

    assert redefinir(cliente, token).json() == INVALIDO


def test_redefinir_recusa_token_vencido(cliente, conexao, enviador):
    usuario = criar_usuario(conexao, email=EMAIL)
    antes = datetime.now(timezone.utc) - timedelta(minutes=31)
    token = criar_token_redefinicao(str(usuario["id"]), HASH_SENHA, agora=antes)

    resposta = redefinir(cliente, token)

    assert resposta.status_code == 422
    assert resposta.json() == INVALIDO


def test_redefinir_aceita_token_ainda_dentro_dos_30_minutos(cliente, conexao, enviador):
    usuario = criar_usuario(conexao, email=EMAIL)
    antes = datetime.now(timezone.utc) - timedelta(minutes=29)
    token = criar_token_redefinicao(str(usuario["id"]), HASH_SENHA, agora=antes)

    assert redefinir(cliente, token).status_code == 204


def test_redefinir_recusa_token_adulterado(cliente, conexao, enviador):
    criar_usuario(conexao, email=EMAIL)
    pedir(cliente)
    token = enviador.token()
    cabecalho, conteudo, assinatura = token.split(".")
    trocado = "AA" if assinatura[-2:] != "AA" else "BB"
    adulterado = ".".join([cabecalho, conteudo, assinatura[:-2] + trocado])

    assert redefinir(cliente, adulterado).json() == INVALIDO


@pytest.mark.parametrize("tipo", ["login", "state_google"])
def test_redefinir_recusa_token_de_outra_finalidade(cliente, conexao, enviador, tipo):
    usuario = criar_usuario(conexao, email=EMAIL)
    usuario_id = str(usuario["id"])
    token = criar_token(usuario_id)[0] if tipo == "login" else criar_state(usuario_id)

    resposta = redefinir(cliente, token)

    assert resposta.status_code == 422
    assert resposta.json() == INVALIDO
    assert entrar(cliente, EMAIL, SENHA).status_code == 200


def test_token_de_redefinicao_usado_como_login_da_401(cliente, conexao, enviador):
    criar_usuario(conexao, email=EMAIL)
    pedir(cliente)

    resposta = cliente.get(
        "/api/usuarios/eu", headers={"Authorization": f"Bearer {enviador.token()}"}
    )

    assert resposta.status_code == 401


def test_redefinir_recusa_usuario_desativado_depois_do_pedido(cliente, conexao, enviador):
    from app.modulos.usuarios.repositorio import RepositorioUsuario

    usuario = criar_usuario(conexao, email=EMAIL)
    pedir(cliente)
    RepositorioUsuario(conexao).alterar_ativo(str(usuario["id"]), usuario["atualizado_em"], False)
    conexao.commit()

    assert redefinir(cliente, enviador.token()).json() == INVALIDO


def test_redefinir_recusa_senha_fora_da_regra(cliente, conexao, enviador):
    criar_usuario(conexao, email=EMAIL)
    pedir(cliente)

    resposta = redefinir(cliente, enviador.token(), "curta")

    assert resposta.status_code == 422
    corpo = resposta.json()
    assert [erro["campo"] for erro in corpo["erros"]] == ["senha_nova"]
    assert "A senha precisa ter" in corpo["detalhe"]
    # A senha não mudou, e o link continua valendo
    assert redefinir(cliente, enviador.token()).status_code == 204


def test_redefinir_nao_precisa_de_smtp(cliente, conexao):
    """A redefinição só confere o token: funciona mesmo sem o e-mail configurado."""
    usuario = criar_usuario(conexao, email=EMAIL)
    token = criar_token_redefinicao(str(usuario["id"]), HASH_SENHA)

    assert redefinir(cliente, token).status_code == 204


# --------------------------------------------------------------------------
# Logs
# --------------------------------------------------------------------------


def test_nenhum_log_tem_token_endereco_ou_senha_de_app(cliente, conexao, enviador, caplog):
    criar_usuario(conexao, email=EMAIL)

    with caplog.at_level(logging.DEBUG):
        pedir(cliente)
        pedir(cliente, "ninguem@clinica.com")
        token = enviador.token()
        redefinir(cliente, token)
        redefinir(cliente, token)

    texto = caplog.text
    for segredo in (token, EMAIL, "ninguem@clinica.com", SMTP_SENHA, SMTP_USUARIO, SENHA_NOVA):
        assert segredo not in texto
