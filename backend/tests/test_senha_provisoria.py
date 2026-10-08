"""Testes da senha provisória com troca obrigatória (etapa F6, DF6-3).

A senha definida pelo administrador, na criação ou na redefinição, é
provisória. Enquanto for, toda rota autenticada responde 403, exceto as três
que a pessoa precisa para sair dela: ``GET /api/usuarios/eu``,
``POST /api/usuarios/eu/senha`` e ``POST /api/auth/renovar``.
"""

from __future__ import annotations

import uuid

import psycopg
import pytest
from argon2 import PasswordHasher

from app.modulos.usuarios.schemas import UsuarioCriar
from app.modulos.usuarios.servico import ServicoUsuario
from app.seguranca import senha
from tests.conftest import ARQUIVOS_SQL
from tests.test_recuperacao_senha import (  # noqa: F401  (fixtures)
    email_ligado,
    enviador,
    pedir,
    redefinir,
)
from tests.test_usuarios import (  # noqa: F401  (cliente é fixture)
    SENHA,
    SENHA_NOVA,
    auditoria,
    cliente,
    criar_admin,
    criar_usuario,
    entrar,
    token_de,
)

EMAIL = "secretaria@clinica.com"
BLOQUEIO = {
    "detalhe": "Troque a senha provisória para continuar.",
    "codigo": "senha_provisoria",
}


# --------------------------------------------------------------------------
# Apoio
# --------------------------------------------------------------------------


def provisoria_no_banco(conexao, usuario_id) -> bool:
    with conexao.cursor() as cursor:
        cursor.execute("SELECT senha_provisoria FROM usuario WHERE id = %s", (usuario_id,))
        valor = cursor.fetchone()["senha_provisoria"]
    conexao.commit()
    return valor


def criar_provisoria(conexao, **extras):
    """Secretária com senha provisória, gravada direto no banco."""
    return criar_usuario(conexao, email=EMAIL, senha_provisoria=True, **extras)


def trocar(cliente, usuario, senha_atual=SENHA, senha_nova=SENHA_NOVA):
    return cliente.post(
        "/api/usuarios/eu/senha",
        json={"senha_atual": senha_atual, "senha_nova": senha_nova},
        headers=token_de(usuario),
    )


def dados_novo_usuario(**extras) -> dict:
    dados = {
        "nome": "Nova Secretária",
        "email": "nova@clinica.com",
        "senha": SENHA,
        "perfil": "secretaria",
    }
    dados.update(extras)
    return dados


# --------------------------------------------------------------------------
# 1. Quando vira verdadeira
# --------------------------------------------------------------------------


def test_usuario_criado_pelo_administrador_nasce_com_senha_provisoria(cliente, conexao):
    admin = criar_admin(conexao)

    resposta = cliente.post("/api/usuarios", json=dados_novo_usuario(), headers=token_de(admin))

    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["senha_provisoria"] is True
    assert provisoria_no_banco(conexao, resposta.json()["id"]) is True


def test_primeiro_administrador_nasce_sem_senha_provisoria(conexao):
    dados = UsuarioCriar(**dados_novo_usuario(perfil="administrador"))

    criado = ServicoUsuario(conexao).criar_primeiro_administrador(dados)
    conexao.commit()

    assert criado["senha_provisoria"] is False
    assert provisoria_no_banco(conexao, criado["id"]) is False


def test_redefinicao_pelo_administrador_torna_a_senha_provisoria(cliente, conexao):
    admin = criar_admin(conexao)
    secretaria = criar_usuario(conexao, email=EMAIL)

    resposta = cliente.post(
        f"/api/usuarios/{secretaria['id']}/senha",
        json={"senha_nova": SENHA_NOVA},
        headers=token_de(admin),
    )

    assert resposta.status_code == 204, resposta.text
    assert provisoria_no_banco(conexao, secretaria["id"]) is True
    assert auditoria(conexao)[-1] == {
        "acao": "editar", "entidade": "usuario",
        "entidade_id": str(secretaria["id"]), "usuario_id": str(admin["id"]),
    }


def test_administrador_nao_redefine_a_propria_senha_por_esse_caminho(cliente, conexao):
    admin = criar_admin(conexao)

    resposta = cliente.post(
        f"/api/usuarios/{admin['id']}/senha",
        json={"senha_nova": SENHA_NOVA},
        headers=token_de(admin),
    )

    assert resposta.status_code == 409
    assert resposta.json() == {"detalhe": "Para trocar a própria senha, use Minha conta."}
    assert provisoria_no_banco(conexao, admin["id"]) is False
    assert entrar(cliente, admin["email"]).status_code == 200


# --------------------------------------------------------------------------
# 2. Quando vira falsa
# --------------------------------------------------------------------------


def test_troca_da_propria_senha_deixa_de_ser_provisoria(cliente, conexao):
    secretaria = criar_provisoria(conexao)

    resposta = trocar(cliente, secretaria)

    assert resposta.status_code == 204, resposta.text
    assert provisoria_no_banco(conexao, secretaria["id"]) is False
    assert entrar(cliente, EMAIL, SENHA_NOVA).status_code == 200


def test_senha_nova_igual_a_provisoria_e_recusada(cliente, conexao):
    secretaria = criar_provisoria(conexao)

    resposta = trocar(cliente, secretaria, senha_nova=SENHA)

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == (
        "A nova senha precisa ser diferente da senha provisória."
    )
    assert provisoria_no_banco(conexao, secretaria["id"]) is True


def test_senha_nova_igual_a_atual_e_aceita_quando_nao_e_provisoria(cliente, conexao):
    """A regra da senha diferente vale só para quem sai da senha provisória."""
    secretaria = criar_usuario(conexao, email=EMAIL)

    resposta = trocar(cliente, secretaria, senha_nova=SENHA)

    assert resposta.status_code == 204, resposta.text


def test_primeiro_acesso_nao_pede_a_senha_atual(cliente, conexao):
    """O login recém-feito já comprovou a senha provisória (DF6-3)."""
    secretaria = criar_provisoria(conexao)

    resposta = cliente.post(
        "/api/usuarios/eu/senha", json={"senha_nova": SENHA_NOVA}, headers=token_de(secretaria)
    )

    assert resposta.status_code == 204, resposta.text
    assert provisoria_no_banco(conexao, secretaria["id"]) is False
    assert entrar(cliente, EMAIL, SENHA_NOVA).status_code == 200


def test_primeiro_acesso_ignora_a_senha_atual_enviada(cliente, conexao):
    secretaria = criar_provisoria(conexao)

    resposta = trocar(cliente, secretaria, senha_atual="Qualquer#Texto9")

    assert resposta.status_code == 204, resposta.text
    assert provisoria_no_banco(conexao, secretaria["id"]) is False


def test_primeiro_acesso_sem_senha_atual_ainda_recusa_a_mesma_senha(cliente, conexao):
    secretaria = criar_provisoria(conexao)

    resposta = cliente.post(
        "/api/usuarios/eu/senha", json={"senha_nova": SENHA}, headers=token_de(secretaria)
    )

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "A nova senha precisa ser diferente da senha provisória."
    assert provisoria_no_banco(conexao, secretaria["id"]) is True


def test_fora_do_primeiro_acesso_a_senha_atual_e_obrigatoria(cliente, conexao):
    secretaria = criar_usuario(conexao, email=EMAIL)

    sem_atual = cliente.post(
        "/api/usuarios/eu/senha", json={"senha_nova": SENHA_NOVA}, headers=token_de(secretaria)
    )
    errada = trocar(cliente, secretaria, senha_atual="Errada#Senha9")

    assert sem_atual.status_code == 422
    assert sem_atual.json() == {
        "detalhe": "Informe a senha atual.",
        "erros": [{"campo": "senha_atual", "mensagem": "Informe a senha atual."}],
    }
    assert errada.status_code == 401
    assert entrar(cliente, EMAIL, SENHA).status_code == 200


def test_redefinicao_pelo_link_do_email_deixa_de_ser_provisoria(cliente, conexao, enviador):
    secretaria = criar_provisoria(conexao)
    pedir(cliente, EMAIL)

    resposta = redefinir(cliente, enviador.token())

    assert resposta.status_code == 204, resposta.text
    assert provisoria_no_banco(conexao, secretaria["id"]) is False


def test_rehash_do_login_mantem_a_senha_provisoria(cliente, conexao):
    fraco = PasswordHasher(time_cost=1, memory_cost=8, parallelism=1)
    antigo = fraco.hash(SENHA)
    secretaria = criar_provisoria(conexao, senha_hash=antigo)

    resposta = entrar(cliente, EMAIL)

    assert resposta.status_code == 200
    with conexao.cursor() as cursor:
        cursor.execute("SELECT senha_hash FROM usuario WHERE id = %s", (secretaria["id"],))
        novo = cursor.fetchone()["senha_hash"]
    conexao.commit()
    assert novo != antigo  # o hash foi refeito
    assert provisoria_no_banco(conexao, secretaria["id"]) is True


# --------------------------------------------------------------------------
# 3. O campo nas respostas
# --------------------------------------------------------------------------


def test_login_renovacao_e_eu_devolvem_a_senha_provisoria(cliente, conexao):
    criar_provisoria(conexao)

    login = entrar(cliente, EMAIL)
    cabecalho = {"Authorization": f"Bearer {login.json()['token']}"}
    renovacao = cliente.post("/api/auth/renovar", headers=cabecalho)
    eu = cliente.get("/api/usuarios/eu", headers=cabecalho)

    assert login.status_code == 200
    assert login.json()["usuario"]["senha_provisoria"] is True
    assert renovacao.status_code == 200, renovacao.text
    assert renovacao.json()["usuario"]["senha_provisoria"] is True
    assert eu.status_code == 200, eu.text
    assert eu.json()["senha_provisoria"] is True


def test_lista_de_usuarios_mostra_quem_tem_senha_provisoria(cliente, conexao):
    admin = criar_admin(conexao)
    criar_provisoria(conexao)

    resposta = cliente.get("/api/usuarios", headers=token_de(admin))

    marcas = {u["email"]: u["senha_provisoria"] for u in resposta.json()}
    assert marcas == {admin["email"]: False, EMAIL: True}


# --------------------------------------------------------------------------
# 4. O bloqueio
# --------------------------------------------------------------------------


def test_rota_comum_responde_403_com_senha_provisoria_e_funciona_depois(cliente, conexao):
    secretaria = criar_provisoria(conexao)

    antes = cliente.get("/api/pacientes", headers=token_de(secretaria))
    assert trocar(cliente, secretaria).status_code == 204
    depois = cliente.get("/api/pacientes", headers=token_de(secretaria))

    assert antes.status_code == 403
    assert antes.json() == BLOQUEIO
    assert depois.status_code == 200, depois.text


@pytest.mark.parametrize(
    ("metodo", "endereco"),
    [
        ("get", "/api/usuarios"),
        ("get", "/api/usuarios/psicologos"),
        ("get", "/api/auditoria"),
        ("get", "/api/agendamentos"),
        ("get", "/api/cobrancas"),
        ("post", "/api/usuarios"),
    ],
)
def test_bloqueio_vale_tambem_para_o_administrador(cliente, conexao, metodo, endereco):
    """O 403 da senha provisória vem antes da checagem de acesso administrativo."""
    admin = criar_usuario(
        conexao, perfil="administrador", acesso_administrativo=True, senha_provisoria=True
    )

    resposta = getattr(cliente, metodo)(endereco, headers=token_de(admin))

    assert resposta.status_code == 403
    assert resposta.json() == BLOQUEIO


def test_as_tres_excecoes_funcionam_com_senha_provisoria(cliente, conexao):
    secretaria = criar_provisoria(conexao)
    cabecalho = token_de(secretaria)

    eu = cliente.get("/api/usuarios/eu", headers=cabecalho)
    renovar = cliente.post("/api/auth/renovar", headers=cabecalho)
    troca = trocar(cliente, secretaria)

    assert eu.status_code == 200, eu.text
    assert renovar.status_code == 200, renovar.text
    assert troca.status_code == 204, troca.text


def test_usuario_inativo_com_senha_provisoria_recebe_401(cliente, conexao):
    secretaria = criar_provisoria(conexao, ativo=False)

    resposta = cliente.get("/api/pacientes", headers=token_de(secretaria))
    eu = cliente.get("/api/usuarios/eu", headers=token_de(secretaria))

    assert resposta.status_code == 401
    assert eu.status_code == 401


def test_sem_token_continua_401(cliente, conexao):
    assert cliente.get("/api/pacientes").status_code == 401
    assert cliente.get("/api/usuarios/eu").status_code == 401


# --------------------------------------------------------------------------
# 5. Migração 002 sobre um banco que já tem usuários
# --------------------------------------------------------------------------


def test_migracao_002_sobre_banco_com_usuarios_existentes(url_banco):
    """Roda o 001, grava usuários como antes da F6, roda o 002 e confere."""
    criacao, migracao = (arquivo.read_text(encoding="utf-8") for arquivo in ARQUIVOS_SQL[:2])
    nome = f"teste_migracao_{uuid.uuid4().hex[:8]}"
    hash_qualquer = senha.gerar_hash(SENHA)

    with psycopg.connect(url_banco, autocommit=True) as conexao:
        conexao.execute(f'CREATE SCHEMA "{nome}"')
    try:
        with psycopg.connect(
            url_banco, autocommit=True, options=f"-c search_path={nome}"
        ) as conexao:
            conexao.execute(criacao)
            for email, perfil, crp in (
                ("admin@clinica.com", "administrador", None),
                ("ana@clinica.com", "psicologo", "06/12345"),
            ):
                conexao.execute(
                    "INSERT INTO usuario (nome, email, senha_hash, perfil, "
                    "acesso_administrativo, crp) VALUES (%s, %s, %s, %s, %s, %s)",
                    (email, email, hash_qualquer, perfil, perfil == "administrador", crp),
                )

            conexao.execute(migracao)

            linhas = conexao.execute(
                "SELECT email, senha_provisoria FROM usuario ORDER BY email"
            ).fetchall()
            assert linhas == [("admin@clinica.com", False), ("ana@clinica.com", False)]

            coluna = conexao.execute(
                "SELECT is_nullable, column_default FROM information_schema.columns "
                "WHERE table_schema = %s AND table_name = 'usuario' "
                "AND column_name = 'senha_provisoria'",
                (nome,),
            ).fetchone()
            assert coluna == ("NO", "false")

            # Aplicada duas vezes, falha sem mudar nada.
            with pytest.raises(psycopg.errors.DuplicateColumn):
                conexao.execute(migracao)
            conexao.execute("ROLLBACK")
    finally:
        with psycopg.connect(url_banco, autocommit=True) as conexao:
            conexao.execute(f'DROP SCHEMA IF EXISTS "{nome}" CASCADE')
