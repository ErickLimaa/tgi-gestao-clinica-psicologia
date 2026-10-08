"""Testes dos ajustes de permissão da F6.

- Todo psicólogo tem acesso administrativo (migração 003): o backend grava
  true ao criar ou mudar alguém para psicólogo, e o banco recusa o contrário.
- Só o perfil administrador cria usuários desse perfil, dá esse perfil a
  alguém e edita, desativa ou redefine a senha de um administrador.
- A auditoria é só do perfil administrador.
"""

from __future__ import annotations

import uuid

import psycopg
import pytest

from app.erros import RegraViolada
from app.erros_banco import traduzir_erro
from app.seguranca import senha
from tests.conftest import ARQUIVOS_SQL
from tests.test_usuarios import (  # noqa: F401  (cliente é fixture)
    SENHA,
    SENHA_NOVA,
    cliente,
    criar_admin,
    criar_usuario,
    token_de,
)

SO_ADMINISTRADOR_ALTERA = {"detalhe": "Só o perfil administrador pode alterar um usuário administrador."}


def acesso_no_banco(conexao, usuario_id) -> bool:
    with conexao.cursor() as cursor:
        cursor.execute("SELECT acesso_administrativo FROM usuario WHERE id = %s", (usuario_id,))
        valor = cursor.fetchone()["acesso_administrativo"]
    conexao.commit()
    return valor


def novo(**extras) -> dict:
    dados = {
        "nome": "Pessoa Nova",
        "email": "nova@clinica.com",
        "senha": SENHA,
        "perfil": "secretaria",
    }
    dados.update(extras)
    return dados


@pytest.fixture
def gestora(conexao):
    """Psicóloga, que agora tem sempre acesso administrativo, mas não é administradora."""
    return criar_usuario(conexao, email="gestora@clinica.com", perfil="psicologo", crp="06/777")


# --------------------------------------------------------------------------
# 1. Todo psicólogo tem acesso administrativo
# --------------------------------------------------------------------------


def test_psicologo_criado_sem_acesso_ganha_acesso(cliente, conexao):
    admin = criar_admin(conexao)

    resposta = cliente.post(
        "/api/usuarios",
        json=novo(perfil="psicologo", crp="06/123", acesso_administrativo=False),
        headers=token_de(admin),
    )

    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["acesso_administrativo"] is True


def test_mudar_para_psicologo_grava_o_acesso(cliente, conexao):
    admin = criar_admin(conexao)
    secretaria = criar_usuario(conexao, email="sara@clinica.com")

    resposta = cliente.patch(
        f"/api/usuarios/{secretaria['id']}",
        json={
            "perfil": "psicologo",
            "crp": "06/321",
            "acesso_administrativo": False,
            "atualizado_em": secretaria["atualizado_em"].isoformat(),
        },
        headers=token_de(admin),
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["acesso_administrativo"] is True
    assert acesso_no_banco(conexao, secretaria["id"]) is True


def test_psicologo_nao_perde_o_acesso_na_edicao(cliente, conexao, gestora):
    admin = criar_admin(conexao)

    resposta = cliente.patch(
        f"/api/usuarios/{gestora['id']}",
        json={"acesso_administrativo": False, "atualizado_em": gestora["atualizado_em"].isoformat()},
        headers=token_de(admin),
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["acesso_administrativo"] is True


def test_banco_recusa_psicologo_sem_acesso(conexao, gestora):
    with pytest.raises(psycopg.Error) as erro:
        conexao.execute(
            "UPDATE usuario SET acesso_administrativo = false WHERE id = %s", (gestora["id"],)
        )
    conexao.rollback()

    traduzido = traduzir_erro(erro.value)
    assert isinstance(traduzido, RegraViolada)
    assert traduzido.mensagem == "O perfil psicólogo exige acesso administrativo."


# --------------------------------------------------------------------------
# 2. Usuários do perfil administrador
# --------------------------------------------------------------------------


def test_so_o_administrador_cria_administrador(cliente, conexao, gestora):
    admin = criar_admin(conexao)
    dados = novo(perfil="administrador", acesso_administrativo=True)

    pela_gestora = cliente.post("/api/usuarios", json=dados, headers=token_de(gestora))
    pelo_admin = cliente.post("/api/usuarios", json=dados, headers=token_de(admin))

    assert pela_gestora.status_code == 403
    assert pela_gestora.json() == {
        "detalhe": "Só o perfil administrador pode criar um usuário administrador."
    }
    assert pelo_admin.status_code == 201, pelo_admin.text


def test_quem_nao_e_administrador_nao_promove_a_administrador(cliente, conexao, gestora):
    secretaria = criar_usuario(conexao, email="sara@clinica.com")

    resposta = cliente.patch(
        f"/api/usuarios/{secretaria['id']}",
        json={
            "perfil": "administrador",
            "acesso_administrativo": True,
            "atualizado_em": secretaria["atualizado_em"].isoformat(),
        },
        headers=token_de(gestora),
    )

    assert resposta.status_code == 403
    assert resposta.json() == {
        "detalhe": "Só o perfil administrador pode dar o perfil administrador a alguém."
    }


def test_quem_nao_e_administrador_nao_mexe_em_administrador(cliente, conexao, gestora):
    admin = criar_admin(conexao)
    cabecalho = token_de(gestora)

    editar = cliente.patch(
        f"/api/usuarios/{admin['id']}",
        json={"nome": "Outro nome", "atualizado_em": admin["atualizado_em"].isoformat()},
        headers=cabecalho,
    )
    desativar = cliente.post(f"/api/usuarios/{admin['id']}/desativar", headers=cabecalho)
    senha_nova = cliente.post(
        f"/api/usuarios/{admin['id']}/senha", json={"senha_nova": SENHA_NOVA}, headers=cabecalho
    )

    for resposta in (editar, desativar, senha_nova):
        assert resposta.status_code == 403
        assert resposta.json() == SO_ADMINISTRADOR_ALTERA
    assert cliente.post("/api/auth/login", json={"email": admin["email"], "senha": SENHA}).status_code == 200


def test_quem_nao_e_administrador_nao_reativa_administrador(cliente, conexao, gestora):
    criar_admin(conexao)
    inativo = criar_admin(conexao, email="inativo@clinica.com")
    conexao.execute(
        "UPDATE usuario SET ativo = false, atualizado_em = now() WHERE id = %s", (inativo["id"],)
    )
    conexao.commit()

    resposta = cliente.post(f"/api/usuarios/{inativo['id']}/reativar", headers=token_de(gestora))

    assert resposta.status_code == 403
    assert resposta.json() == SO_ADMINISTRADOR_ALTERA
    with conexao.cursor() as cursor:
        cursor.execute("SELECT ativo FROM usuario WHERE id = %s", (inativo["id"],))
        assert cursor.fetchone()["ativo"] is False
    conexao.commit()


def test_administrador_reativa_administrador(cliente, conexao):
    admin = criar_admin(conexao)
    inativo = criar_admin(conexao, email="inativo@clinica.com")
    conexao.execute(
        "UPDATE usuario SET ativo = false, atualizado_em = now() WHERE id = %s", (inativo["id"],)
    )
    conexao.commit()

    resposta = cliente.post(f"/api/usuarios/{inativo['id']}/reativar", headers=token_de(admin))

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["ativo"] is True


def test_quem_nao_e_administrador_gerencia_os_demais(cliente, conexao, gestora):
    secretaria = criar_usuario(conexao, email="sara@clinica.com")
    cabecalho = token_de(gestora)

    criar = cliente.post("/api/usuarios", json=novo(), headers=cabecalho)
    senha_nova = cliente.post(
        f"/api/usuarios/{secretaria['id']}/senha", json={"senha_nova": SENHA_NOVA}, headers=cabecalho
    )
    desativar = cliente.post(f"/api/usuarios/{secretaria['id']}/desativar", headers=cabecalho)

    assert criar.status_code == 201, criar.text
    assert senha_nova.status_code == 204, senha_nova.text
    assert desativar.status_code == 200, desativar.text


def test_administrador_mexe_em_outro_administrador(cliente, conexao):
    admin = criar_admin(conexao)
    outro = criar_admin(conexao, email="outro@clinica.com")

    resposta = cliente.post(f"/api/usuarios/{outro['id']}/desativar", headers=token_de(admin))

    assert resposta.status_code == 200, resposta.text


# --------------------------------------------------------------------------
# 3. Auditoria só do perfil administrador
# --------------------------------------------------------------------------


def test_auditoria_e_so_do_perfil_administrador(cliente, conexao, gestora):
    admin = criar_admin(conexao)
    secretaria = criar_usuario(
        conexao, email="sara@clinica.com", acesso_administrativo=True
    )

    pelo_admin = cliente.get("/api/auditoria", headers=token_de(admin))
    pela_gestora = cliente.get("/api/auditoria", headers=token_de(gestora))
    pela_secretaria = cliente.get("/api/auditoria", headers=token_de(secretaria))

    assert pelo_admin.status_code == 200, pelo_admin.text
    for resposta in (pela_gestora, pela_secretaria):
        assert resposta.status_code == 403
        assert resposta.json() == {"detalhe": "Esta operação é só do perfil administrador."}


# --------------------------------------------------------------------------
# 4. Migração 003 sobre um banco com psicólogos sem acesso
# --------------------------------------------------------------------------


def test_migracao_003_da_acesso_aos_psicologos_atuais(url_banco):
    criacao, provisoria, migracao = (arquivo.read_text(encoding="utf-8") for arquivo in ARQUIVOS_SQL)
    nome = f"teste_migracao_{uuid.uuid4().hex[:8]}"
    hash_qualquer = senha.gerar_hash(SENHA)

    with psycopg.connect(url_banco, autocommit=True) as conexao:
        conexao.execute(f'CREATE SCHEMA "{nome}"')
    try:
        with psycopg.connect(
            url_banco, autocommit=True, options=f"-c search_path={nome}"
        ) as conexao:
            conexao.execute(criacao)
            conexao.execute(provisoria)
            for email, perfil, acesso, crp in (
                ("ana@clinica.com", "psicologo", False, "06/1"),
                ("bia@clinica.com", "psicologo", True, "06/2"),
                ("sara@clinica.com", "secretaria", False, None),
            ):
                conexao.execute(
                    "INSERT INTO usuario (nome, email, senha_hash, perfil, "
                    "acesso_administrativo, crp) VALUES (%s, %s, %s, %s, %s, %s)",
                    (email, email, hash_qualquer, perfil, acesso, crp),
                )
            antes = conexao.execute(
                "SELECT atualizado_em FROM usuario WHERE email = 'ana@clinica.com'"
            ).fetchone()[0]

            conexao.execute(migracao)

            linhas = conexao.execute(
                "SELECT email, acesso_administrativo FROM usuario ORDER BY email"
            ).fetchall()
            assert linhas == [
                ("ana@clinica.com", True),
                ("bia@clinica.com", True),
                ("sara@clinica.com", False),
            ]
            depois = conexao.execute(
                "SELECT atualizado_em FROM usuario WHERE email = 'ana@clinica.com'"
            ).fetchone()[0]
            assert depois >= antes

            with pytest.raises(psycopg.errors.CheckViolation):
                conexao.execute(
                    "UPDATE usuario SET acesso_administrativo = false "
                    "WHERE email = 'ana@clinica.com'"
                )

            # Aplicada duas vezes, falha sem mudar nada.
            with pytest.raises(psycopg.errors.DuplicateObject):
                conexao.execute(migracao)
            conexao.execute("ROLLBACK")
    finally:
        with psycopg.connect(url_banco, autocommit=True) as conexao:
            conexao.execute(f'DROP SCHEMA IF EXISTS "{nome}" CASCADE')
