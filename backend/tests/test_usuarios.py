"""Testes da Etapa 3: senha, token, login, acesso e gestão de usuários."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import psycopg
import pytest
from argon2 import PasswordHasher
from fastapi.testclient import TestClient

from app.config import carregar
from app.db import criar_conexao, obter_conexao
from app.erros import Conflito, NaoAutenticado
from app.erros_banco import traduzir_erro
from app.main import criar_app
from app.modulos.usuarios.repositorio import RepositorioUsuario
from app.modulos.usuarios.schemas import UsuarioCriar
from app.modulos.usuarios.servico import ServicoUsuario
from app.seguranca import senha
from app.seguranca.token import criar_token, ler_token

SENHA = "Senha@Forte1"
SENHA_NOVA = "Outra#Senha2"
SEGREDO = "segredo-de-teste-com-tamanho-suficiente-para-hs256"

# Hash de SENHA calculado uma vez, para os usuários gravados direto no banco.
# Cada hash Argon2id custa cerca de 80 ms. Os testes de senha e as requisições
# à API continuam gerando hash de verdade.
HASH_SENHA = senha.gerar_hash(SENHA)


# --------------------------------------------------------------------------
# Apoio
# --------------------------------------------------------------------------


@pytest.fixture
def cliente(conexao, url_banco, schema_de_teste):
    """Cliente HTTP da API, usando o schema temporário dos testes.

    Abrir uma conexão com o banco remoto leva mais de um segundo. Para não
    pagar esse custo a cada requisição, a API usa uma única conexão durante
    o teste, separada da conexão do próprio teste. Cada requisição continua
    sendo uma transação, com commit no sucesso e rollback no erro, como em
    app.db.transacao. A abertura de conexão de verdade é testada em
    test_banco.py.
    """
    app = criar_app()
    conexao_api = criar_conexao(url_banco, schema_de_teste)

    def conexao_de_teste():
        try:
            yield conexao_api
        except psycopg.Error as erro:
            conexao_api.rollback()
            raise traduzir_erro(erro) from erro
        except BaseException:
            conexao_api.rollback()
            raise
        try:
            conexao_api.commit()
        except psycopg.Error as erro:
            conexao_api.rollback()
            raise traduzir_erro(erro) from erro

    app.dependency_overrides[obter_conexao] = conexao_de_teste
    try:
        yield TestClient(app)
    finally:
        conexao_api.rollback()
        conexao_api.close()


def criar_usuario(
    conexao,
    *,
    email="admin@clinica.com",
    perfil="secretaria",
    acesso_administrativo=False,
    crp=None,
    ativo=True,
    senha_hash=None,
):
    """Grava um usuário direto no banco e faz commit, para a API enxergar."""
    repositorio = RepositorioUsuario(conexao)
    usuario = repositorio.inserir(
        nome=f"Usuário {email}",
        email=email,
        senha_hash=senha_hash or HASH_SENHA,
        perfil=perfil,
        acesso_administrativo=acesso_administrativo,
        crp=crp,
    )
    if not ativo:
        usuario = repositorio.alterar_ativo(str(usuario["id"]), usuario["atualizado_em"], False)
    conexao.commit()
    return usuario


def criar_admin(conexao, email="admin@clinica.com"):
    return criar_usuario(
        conexao, email=email, perfil="administrador", acesso_administrativo=True
    )


def entrar(cliente, email, senha_informada=SENHA):
    return cliente.post("/api/auth/login", json={"email": email, "senha": senha_informada})


def cabecalho(cliente, email, senha_informada=SENHA) -> dict:
    """Token obtido pelo login de verdade. Só para os testes que dependem do login."""
    resposta = entrar(cliente, email, senha_informada)
    assert resposta.status_code == 200, resposta.text
    return {"Authorization": f"Bearer {resposta.json()['token']}"}


def token_de(usuario) -> dict:
    """Token gerado direto, sem passar pelo login.

    Evita uma requisição a mais nos testes que não verificam o login. O token
    é o mesmo que o login emitiria, com o segredo da configuração da API.
    """
    token, _ = criar_token(str(usuario["id"]))
    return {"Authorization": f"Bearer {token}"}


def auditoria(conexao) -> list[dict]:
    with conexao.cursor() as cursor:
        cursor.execute(
            "SELECT acao, entidade, entidade_id::text, usuario_id::text "
            "FROM log_auditoria ORDER BY id"
        )
        linhas = cursor.fetchall()
    conexao.commit()
    return linhas


def dados_novo_usuario(**extra) -> dict:
    dados = {
        "nome": "Maria Secretária",
        "email": "maria@clinica.com",
        "senha": SENHA,
        "perfil": "secretaria",
    }
    dados.update(extra)
    return dados


# --------------------------------------------------------------------------
# 1. Senha
# --------------------------------------------------------------------------


def test_senha_valida_e_aceita():
    assert senha.validar_forca(SENHA) == SENHA
    assert senha.problemas_da_senha(SENHA) == []


@pytest.mark.parametrize(
    "senha_fraca, falta",
    [
        ("Ab1@abcde", "pelo menos 10 caracteres"),
        ("senha@forte1", "uma letra maiúscula"),
        ("SENHA@FORTE1", "uma letra minúscula"),
        ("Senha@Forte", "um número"),
        ("SenhaForte12", "um caractere especial"),
    ],
)
def test_senha_fraca_e_recusada_dizendo_o_que_falta(senha_fraca, falta):
    assert senha.problemas_da_senha(senha_fraca) == [falta]
    with pytest.raises(ValueError, match=falta):
        senha.validar_forca(senha_fraca)


def test_hash_e_diferente_da_senha_e_confere():
    senha_hash = senha.gerar_hash(SENHA)

    assert senha_hash != SENHA
    assert senha_hash.startswith("$argon2id$")
    assert senha.conferir(senha_hash, SENHA) == (True, False)
    assert senha.conferir(senha_hash, "Senha@Errada1")[0] is False


# --------------------------------------------------------------------------
# 2. Token
# --------------------------------------------------------------------------

USUARIO_ID = "6f1c2b1e-8a4d-4c7e-9b3a-2d5e7f9a1c3b"


def test_token_e_lido_de_volta_com_o_mesmo_usuario():
    token, expira_em = criar_token(USUARIO_ID, segredo=SEGREDO, minutos=60)

    assert ler_token(token, segredo=SEGREDO) == USUARIO_ID
    assert expira_em > datetime.now(timezone.utc)


def test_token_vencido_e_recusado():
    duas_horas_atras = datetime.now(timezone.utc) - timedelta(hours=2)
    token, _ = criar_token(USUARIO_ID, segredo=SEGREDO, minutos=60, agora=duas_horas_atras)

    with pytest.raises(NaoAutenticado):
        ler_token(token, segredo=SEGREDO)


def test_token_adulterado_e_recusado():
    token, _ = criar_token(USUARIO_ID, segredo=SEGREDO, minutos=60)
    cabeca, conteudo, assinatura = token.split(".")
    troca = "A" if conteudo[5] != "A" else "B"
    adulterado = ".".join([cabeca, conteudo[:5] + troca + conteudo[6:], assinatura])

    with pytest.raises(NaoAutenticado):
        ler_token(adulterado, segredo=SEGREDO)


def test_token_assinado_com_outro_segredo_e_recusado():
    token, _ = criar_token(USUARIO_ID, segredo="outro-segredo-qualquer-com-tamanho-bom-32", minutos=60)

    with pytest.raises(NaoAutenticado):
        ler_token(token, segredo=SEGREDO)


def test_token_leva_so_identificador_e_datas():
    import jwt

    token, _ = criar_token(USUARIO_ID, segredo=SEGREDO, minutos=60)
    conteudo = jwt.decode(token, SEGREDO, algorithms=["HS256"])

    assert set(conteudo) == {"sub", "iat", "exp"}


def test_config_gera_segredo_em_desenvolvimento():
    assert len(carregar({}).jwt_segredo) >= 32


@pytest.mark.parametrize("valor", ["0", "-5", "abc"])
def test_config_recusa_expiracao_invalida(valor):
    with pytest.raises(ValueError, match="JWT_EXPIRACAO_MINUTOS"):
        carregar({"JWT_EXPIRACAO_MINUTOS": valor})


# --------------------------------------------------------------------------
# 3. Login
# --------------------------------------------------------------------------


def test_login_com_credencial_certa(cliente, conexao):
    admin = criar_admin(conexao)

    resposta = entrar(cliente, "ADMIN@Clinica.com")

    assert resposta.status_code == 200
    corpo = resposta.json()
    assert corpo["tipo"] == "Bearer"
    assert corpo["token"]
    assert corpo["expira_em"]
    assert corpo["usuario"]["id"] == str(admin["id"])
    assert "senha_hash" not in corpo["usuario"]


@pytest.mark.parametrize("caso", ["senha_errada", "email_inexistente", "usuario_inativo"])
def test_login_recusado_sempre_com_a_mesma_mensagem(cliente, conexao, caso):
    criar_usuario(conexao, email="ativo@clinica.com")
    criar_usuario(conexao, email="inativo@clinica.com", ativo=False)
    email, senha_informada = {
        "senha_errada": ("ativo@clinica.com", "Senha@Errada1"),
        "email_inexistente": ("ninguem@clinica.com", SENHA),
        "usuario_inativo": ("inativo@clinica.com", SENHA),
    }[caso]

    resposta = entrar(cliente, email, senha_informada)

    assert resposta.status_code == 401
    assert resposta.json() == {"detalhe": "E-mail ou senha inválidos."}


def test_login_grava_auditoria_no_sucesso(cliente, conexao):
    admin = criar_admin(conexao)
    admin_id = str(admin["id"])

    entrar(cliente, "admin@clinica.com")

    assert auditoria(conexao) == [
        {"acao": "login", "entidade": "usuario", "entidade_id": admin_id, "usuario_id": admin_id}
    ]


def test_login_falho_grava_auditoria_com_e_sem_usuario(cliente, conexao):
    admin = criar_admin(conexao)
    admin_id = str(admin["id"])

    entrar(cliente, "admin@clinica.com", "Senha@Errada1")
    entrar(cliente, "ninguem@clinica.com")

    assert auditoria(conexao) == [
        {
            "acao": "login_falho",
            "entidade": "usuario",
            "entidade_id": admin_id,
            "usuario_id": admin_id,
        },
        {"acao": "login_falho", "entidade": "usuario", "entidade_id": None, "usuario_id": None},
    ]


def test_login_refaz_hash_desatualizado(cliente, conexao):
    fraco = PasswordHasher(time_cost=1, memory_cost=8, parallelism=1)
    antigo = fraco.hash(SENHA)
    admin = criar_usuario(
        conexao, perfil="administrador", acesso_administrativo=True, senha_hash=antigo
    )

    assert entrar(cliente, "admin@clinica.com").status_code == 200

    with conexao.cursor() as cursor:
        cursor.execute("SELECT senha_hash FROM usuario WHERE id = %s", (admin["id"],))
        novo = cursor.fetchone()["senha_hash"]
    conexao.commit()
    assert novo != antigo
    assert senha.conferir(novo, SENHA) == (True, False)


# --------------------------------------------------------------------------
# 4. Acesso
# --------------------------------------------------------------------------


def test_sem_token_da_401(cliente, conexao):
    resposta = cliente.get("/api/usuarios/eu")

    assert resposta.status_code == 401
    assert "detalhe" in resposta.json()


def test_token_invalido_da_401(cliente, conexao):
    resposta = cliente.get("/api/usuarios/eu", headers={"Authorization": "Bearer abc.def.ghi"})

    assert resposta.status_code == 401


def test_usuario_desativado_depois_do_token_da_401(cliente, conexao):
    admin = criar_admin(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")
    # Aqui o token vem do login de verdade: é o cenário que o teste verifica.
    token_maria = cabecalho(cliente, "maria@clinica.com")
    assert cliente.get("/api/usuarios/eu", headers=token_maria).status_code == 200

    desativado = cliente.post(f"/api/usuarios/{maria['id']}/desativar", headers=token_de(admin))

    assert desativado.status_code == 200
    assert cliente.get("/api/usuarios/eu", headers=token_maria).status_code == 401


@pytest.mark.parametrize(
    "metodo, caminho, corpo",
    [
        ("get", "/api/usuarios", None),
        ("post", "/api/usuarios", dados_novo_usuario()),
        ("get", "/api/usuarios/{id}", None),
        ("patch", "/api/usuarios/{id}", {"nome": "X", "atualizado_em": "2026-01-01T00:00:00Z"}),
        ("post", "/api/usuarios/{id}/desativar", None),
        ("post", "/api/usuarios/{id}/reativar", None),
        ("post", "/api/usuarios/{id}/senha", {"senha_nova": SENHA_NOVA}),
    ],
)
def test_sem_acesso_administrativo_da_403(cliente, conexao, metodo, caminho, corpo):
    alvo = criar_admin(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")
    token = token_de(maria)

    resposta = cliente.request(
        metodo.upper(), caminho.format(id=alvo["id"]), json=corpo, headers=token
    )

    assert resposta.status_code == 403
    assert resposta.json() == {"detalhe": "Esta operação exige acesso administrativo."}


# --------------------------------------------------------------------------
# 5. Usuários
# --------------------------------------------------------------------------


def test_cria_usuario_com_email_em_minusculas(cliente, conexao):
    admin = criar_admin(conexao)
    token = token_de(admin)

    resposta = cliente.post(
        "/api/usuarios",
        json=dados_novo_usuario(email="  Maria@Clinica.COM ", crp=""),
        headers=token,
    )

    assert resposta.status_code == 201, resposta.text
    corpo = resposta.json()
    assert corpo["email"] == "maria@clinica.com"
    assert corpo["crp"] is None
    assert corpo["ativo"] is True
    assert corpo["acesso_administrativo"] is False
    assert "senha_hash" not in corpo and "senha" not in corpo

    registros = auditoria(conexao)
    assert registros[-1] == {
        "acao": "criar",
        "entidade": "usuario",
        "entidade_id": corpo["id"],
        "usuario_id": str(admin["id"]),
    }


def test_cria_psicologo_com_crp(cliente, conexao):
    admin = criar_admin(conexao)
    token = token_de(admin)

    resposta = cliente.post(
        "/api/usuarios",
        json=dados_novo_usuario(email="ana@clinica.com", perfil="psicologo", crp="06/123456"),
        headers=token,
    )

    assert resposta.status_code == 201
    assert resposta.json()["crp"] == "06/123456"


def test_recusa_email_repetido(cliente, conexao):
    admin = criar_admin(conexao)
    token = token_de(admin)
    cliente.post("/api/usuarios", json=dados_novo_usuario(), headers=token)

    resposta = cliente.post(
        "/api/usuarios", json=dados_novo_usuario(email="MARIA@clinica.com"), headers=token
    )

    assert resposta.status_code == 409
    assert resposta.json() == {"detalhe": "Este e-mail já está cadastrado."}


@pytest.mark.parametrize(
    "extra, mensagem",
    [
        ({"perfil": "psicologo"}, "O CRP é obrigatório para o perfil psicólogo."),
        ({"crp": "06/123456"}, "O CRP só pode ser informado para o perfil psicólogo."),
        (
            {"perfil": "administrador"},
            "O perfil administrador exige acesso administrativo.",
        ),
    ],
)
def test_recusa_combinacao_invalida_de_perfil(cliente, conexao, extra, mensagem):
    admin = criar_admin(conexao)
    token = token_de(admin)

    resposta = cliente.post("/api/usuarios", json=dados_novo_usuario(**extra), headers=token)

    assert resposta.status_code == 422
    assert resposta.json() == {"detalhe": mensagem}


@pytest.mark.parametrize(
    "email",
    ["sem-arroba.com", "dois@@clinica.com", "a@b@c.com", "@clinica.com", "maria@", "ma ria@c.com",
     "a" * 250 + "@c.com"],
)
def test_recusa_email_invalido(cliente, conexao, email):
    admin = criar_admin(conexao)
    token = token_de(admin)

    resposta = cliente.post("/api/usuarios", json=dados_novo_usuario(email=email), headers=token)

    assert resposta.status_code == 422
    assert resposta.json()["erros"][0]["campo"] == "email"


def test_senha_fraca_devolve_422_no_formato_padrao(cliente, conexao):
    admin = criar_admin(conexao)
    token = token_de(admin)

    resposta = cliente.post(
        "/api/usuarios", json=dados_novo_usuario(senha="fraca"), headers=token
    )

    assert resposta.status_code == 422
    mensagem = (
        "A senha precisa ter pelo menos 10 caracteres, uma letra maiúscula, "
        "um número e um caractere especial."
    )
    assert resposta.json() == {
        "detalhe": mensagem,
        "erros": [{"campo": "senha", "mensagem": mensagem}],
    }
    assert "fraca" not in resposta.text


def test_campo_obrigatorio_faltando_devolve_422_no_formato_padrao(cliente, conexao):
    admin = criar_admin(conexao)
    token = token_de(admin)

    resposta = cliente.post(
        "/api/usuarios", json={"email": "x@clinica.com", "senha": SENHA, "perfil": "secretaria"},
        headers=token,
    )

    assert resposta.status_code == 422
    assert resposta.json() == {
        "detalhe": "Preencha o campo nome.",
        "erros": [{"campo": "nome", "mensagem": "Preencha o campo nome."}],
    }


def test_lista_e_filtra(cliente, conexao):
    admin = criar_admin(conexao)
    criar_usuario(conexao, email="maria@clinica.com")
    criar_usuario(conexao, email="ana@clinica.com", perfil="psicologo", crp="06/1")
    criar_usuario(conexao, email="velho@clinica.com", ativo=False)
    token = token_de(admin)

    def emails(parametros=None):
        resposta = cliente.get("/api/usuarios", params=parametros, headers=token)
        assert resposta.status_code == 200
        assert all("senha_hash" not in u for u in resposta.json())
        return sorted(u["email"] for u in resposta.json())

    assert len(emails()) == 4
    assert emails({"perfil": "psicologo"}) == ["ana@clinica.com"]
    assert emails({"ativo": "false"}) == ["velho@clinica.com"]
    assert emails({"ativo": "true", "perfil": "secretaria"}) == ["maria@clinica.com"]


def test_detalhe_e_404(cliente, conexao):
    admin = criar_admin(conexao)
    token = token_de(admin)

    assert cliente.get(f"/api/usuarios/{admin['id']}", headers=token).status_code == 200
    resposta = cliente.get(f"/api/usuarios/{USUARIO_ID}", headers=token)
    assert resposta.status_code == 404
    assert resposta.json() == {"detalhe": "Usuário não encontrado."}


def test_altera_com_controle_otimista(cliente, conexao):
    admin = criar_admin(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")
    token = token_de(admin)
    versao_lida = maria["atualizado_em"].isoformat()

    resposta = cliente.patch(
        f"/api/usuarios/{maria['id']}",
        json={"nome": "Maria Souza", "email": "Maria.Souza@Clinica.com", "atualizado_em": versao_lida},
        headers=token,
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["nome"] == "Maria Souza"
    assert corpo["email"] == "maria.souza@clinica.com"
    assert corpo["perfil"] == "secretaria"
    assert corpo["atualizado_em"] != versao_lida
    assert auditoria(conexao)[-1] == {
        "acao": "editar",
        "entidade": "usuario",
        "entidade_id": str(maria["id"]),
        "usuario_id": str(admin["id"]),
    }

    # Uma segunda alteração com a versão antiga é recusada
    resposta = cliente.patch(
        f"/api/usuarios/{maria['id']}",
        json={"nome": "Outro Nome", "atualizado_em": versao_lida},
        headers=token,
    )
    assert resposta.status_code == 409
    assert "alterado por outra pessoa" in resposta.json()["detalhe"]


def test_altera_perfil_para_psicologo_exige_crp(cliente, conexao):
    admin = criar_admin(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")
    token = token_de(admin)
    versao = maria["atualizado_em"].isoformat()

    sem_crp = cliente.patch(
        f"/api/usuarios/{maria['id']}",
        json={"perfil": "psicologo", "atualizado_em": versao},
        headers=token,
    )
    com_crp = cliente.patch(
        f"/api/usuarios/{maria['id']}",
        json={"perfil": "psicologo", "crp": "06/999", "atualizado_em": versao},
        headers=token,
    )

    assert sem_crp.status_code == 422
    assert com_crp.status_code == 200
    assert com_crp.json()["crp"] == "06/999"


def test_desativa_e_reativa(cliente, conexao):
    admin = criar_admin(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")
    token = token_de(admin)
    base = f"/api/usuarios/{maria['id']}"

    desativado = cliente.post(f"{base}/desativar", headers=token)
    de_novo = cliente.post(f"{base}/desativar", headers=token)
    reativado = cliente.post(f"{base}/reativar", headers=token)
    outra_vez = cliente.post(f"{base}/reativar", headers=token)

    assert desativado.status_code == 200 and desativado.json()["ativo"] is False
    assert de_novo.status_code == 409
    assert de_novo.json() == {"detalhe": "Este usuário já está inativo."}
    assert reativado.status_code == 200 and reativado.json()["ativo"] is True
    assert outra_vez.status_code == 409
    assert outra_vez.json() == {"detalhe": "Este usuário já está ativo."}

    edicoes = [r for r in auditoria(conexao) if r["acao"] == "editar"]
    assert len(edicoes) == 2


def test_nao_desativa_a_si_mesmo(cliente, conexao):
    admin = criar_admin(conexao)
    token = token_de(admin)

    resposta = cliente.post(f"/api/usuarios/{admin['id']}/desativar", headers=token)

    assert resposta.status_code == 409
    assert resposta.json() == {"detalhe": "Você não pode desativar o próprio usuário."}


def test_nao_remove_o_proprio_acesso_administrativo(cliente, conexao):
    ana = criar_usuario(
        conexao, email="ana@clinica.com", perfil="psicologo", crp="06/1",
        acesso_administrativo=True,
    )
    token = token_de(ana)
    eu = cliente.get("/api/usuarios/eu", headers=token).json()

    resposta = cliente.patch(
        f"/api/usuarios/{eu['id']}",
        json={"acesso_administrativo": False, "atualizado_em": eu["atualizado_em"]},
        headers=token,
    )

    assert resposta.status_code == 409
    assert resposta.json() == {"detalhe": "Você não pode remover o próprio acesso administrativo."}


def test_eu_devolve_o_proprio_usuario_sem_acesso_administrativo(cliente, conexao):
    maria = criar_usuario(conexao, email="maria@clinica.com")
    token = token_de(maria)

    resposta = cliente.get("/api/usuarios/eu", headers=token)

    assert resposta.status_code == 200
    assert resposta.json()["id"] == str(maria["id"])
    assert "senha_hash" not in resposta.json()


def test_troca_a_propria_senha(cliente, conexao):
    maria = criar_usuario(conexao, email="maria@clinica.com")
    token = token_de(maria)

    errada = cliente.post(
        "/api/usuarios/eu/senha",
        json={"senha_atual": "Senha@Errada1", "senha_nova": SENHA_NOVA},
        headers=token,
    )
    certa = cliente.post(
        "/api/usuarios/eu/senha",
        json={"senha_atual": SENHA, "senha_nova": SENHA_NOVA},
        headers=token,
    )

    assert errada.status_code == 401
    assert errada.json() == {"detalhe": "A senha atual está incorreta."}
    assert certa.status_code == 204
    assert entrar(cliente, "maria@clinica.com").status_code == 401
    assert entrar(cliente, "maria@clinica.com", SENHA_NOVA).status_code == 200
    assert {
        "acao": "editar",
        "entidade": "usuario",
        "entidade_id": str(maria["id"]),
        "usuario_id": str(maria["id"]),
    } in auditoria(conexao)


def test_admin_redefine_senha_de_outro(cliente, conexao):
    admin = criar_admin(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")
    token = token_de(admin)

    resposta = cliente.post(
        f"/api/usuarios/{maria['id']}/senha", json={"senha_nova": SENHA_NOVA}, headers=token
    )

    assert resposta.status_code == 204
    assert entrar(cliente, "maria@clinica.com", SENHA_NOVA).status_code == 200


def test_senha_hash_nunca_aparece_nas_respostas(cliente, conexao):
    admin = criar_admin(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")
    token = token_de(admin)
    base = f"/api/usuarios/{maria['id']}"

    respostas = [
        entrar(cliente, "admin@clinica.com"),
        cliente.get("/api/usuarios/eu", headers=token),
        cliente.get("/api/usuarios", headers=token),
        cliente.get(base, headers=token),
        cliente.post("/api/usuarios", json=dados_novo_usuario(email="n@c.com"), headers=token),
        cliente.patch(
            base,
            json={"nome": "M", "atualizado_em": maria["atualizado_em"].isoformat()},
            headers=token,
        ),
        cliente.post(f"{base}/desativar", headers=token),
        cliente.post(f"{base}/reativar", headers=token),
    ]

    for resposta in respostas:
        assert resposta.status_code < 300, resposta.text
        assert "senha_hash" not in resposta.text
        assert "$argon2" not in resposta.text


# --------------------------------------------------------------------------
# 6. Primeiro administrador (comando de terminal)
# --------------------------------------------------------------------------


def test_cria_primeiro_administrador_uma_vez_so(conexao):
    dados = UsuarioCriar(
        nome="Erick", email="Erick@Clinica.com", senha=SENHA, perfil="administrador",
        acesso_administrativo=True,
    )

    criado = ServicoUsuario(conexao).criar_primeiro_administrador(dados)
    conexao.commit()

    assert criado["acesso_administrativo"] is True
    assert criado["email"] == "erick@clinica.com"
    assert auditoria(conexao) == [
        {
            "acao": "criar",
            "entidade": "usuario",
            "entidade_id": str(criado["id"]),
            "usuario_id": str(criado["id"]),
        }
    ]

    segundo = dados.model_copy(update={"email": "outro@clinica.com"})
    with pytest.raises(Conflito, match="Já existe um usuário com acesso administrativo"):
        ServicoUsuario(conexao).criar_primeiro_administrador(segundo)


# --------------------------------------------------------------------------
# 7. Lista de psicólogos para a agenda (DF3-7)
# --------------------------------------------------------------------------


def test_lista_de_psicologos_traz_so_os_ativos_com_id_e_nome(cliente, conexao):
    zeca = criar_usuario(conexao, email="zeca@clinica.com", perfil="psicologo", crp="06/111")
    ana = criar_usuario(conexao, email="ana@clinica.com", perfil="psicologo", crp="06/222")
    criar_usuario(conexao, email="ines@clinica.com", perfil="psicologo", crp="06/333", ativo=False)
    criar_admin(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")

    resposta = cliente.get("/api/usuarios/psicologos", headers=token_de(maria))

    assert resposta.status_code == 200, resposta.text
    # Em ordem de nome, sem inativos, secretária ou administrador, e sem e-mail nem CRP
    assert resposta.json() == [
        {"id": str(ana["id"]), "nome": ana["nome"]},
        {"id": str(zeca["id"]), "nome": zeca["nome"]},
    ]


@pytest.mark.parametrize("perfil, crp, administrativo", [
    ("secretaria", None, False),
    ("psicologo", "06/444", False),
    ("administrador", None, True),
])
def test_lista_de_psicologos_serve_a_qualquer_perfil(cliente, conexao, perfil, crp, administrativo):
    psicologa = criar_usuario(conexao, email="ana@clinica.com", perfil="psicologo", crp="06/222")
    quem = criar_usuario(
        conexao, email="quem@clinica.com", perfil=perfil, crp=crp,
        acesso_administrativo=administrativo,
    )

    resposta = cliente.get("/api/usuarios/psicologos", headers=token_de(quem))

    assert resposta.status_code == 200, resposta.text
    assert str(psicologa["id"]) in [item["id"] for item in resposta.json()]


def test_lista_de_psicologos_exige_login_e_nao_grava_auditoria(cliente, conexao):
    criar_usuario(conexao, email="ana@clinica.com", perfil="psicologo", crp="06/222")

    assert cliente.get("/api/usuarios/psicologos").status_code == 401

    maria = criar_usuario(conexao, email="maria@clinica.com")
    assert cliente.get("/api/usuarios/psicologos", headers=token_de(maria)).status_code == 200
    assert auditoria(conexao) == []


def test_rota_de_psicologos_nao_atrapalha_a_leitura_por_id(cliente, conexao):
    admin = criar_admin(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")

    resposta = cliente.get(f"/api/usuarios/{maria['id']}", headers=token_de(admin))

    assert resposta.status_code == 200
    assert resposta.json()["email"] == "maria@clinica.com"
