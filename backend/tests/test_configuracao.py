"""Testes da Etapa 4: configuração de atendimento e grade de horários."""

from __future__ import annotations

from datetime import time

import pytest

from app.base.servico import UsuarioLogado
from app.db import criar_conexao
from app.erros import BancoIndisponivel, Conflito
from app.modulos.configuracao.repositorio import (
    RepositorioConfiguracaoAtendimento,
    RepositorioHorarioAtendimento,
)
from app.modulos.configuracao.schemas import HorarioCriar
from app.modulos.configuracao.servico import CONFIGURACAO_INICIAL, ServicoConfiguracao
from app.modulos.usuarios.schemas import UsuarioCriar
from app.modulos.usuarios.servico import ServicoUsuario
from tests.test_usuarios import (  # noqa: F401  (cliente é fixture)
    SENHA,
    auditoria,
    cliente,
    criar_admin,
    criar_usuario,
    dados_novo_usuario,
    token_de,
)

ID_INEXISTENTE = "00000000-0000-0000-0000-000000000000"


# --------------------------------------------------------------------------
# Apoio
# --------------------------------------------------------------------------


def criar_psicologo(
    conexao, email="ana@clinica.com", crp="06/111", *, acesso_administrativo=True,
    com_configuracao=True,
):
    """Grava um psicólogo direto no banco, com a configuração inicial.

    Sem configuração, ele representa um psicólogo criado antes da Etapa 4.
    """
    psicologo = criar_usuario(
        conexao, email=email, perfil="psicologo", crp=crp,
        acesso_administrativo=acesso_administrativo,
    )
    if com_configuracao:
        RepositorioConfiguracaoAtendimento(conexao).inserir(
            str(psicologo["id"]), **CONFIGURACAO_INICIAL
        )
        conexao.commit()
    return psicologo


def configuracao_de(conexao, psicologo_id):
    linha = RepositorioConfiguracaoAtendimento(conexao).buscar_por_psicologo(str(psicologo_id))
    conexao.commit()
    return linha


def criar_bloco(conexao, psicologo, dia=1, inicio="08:00", fim="12:00"):
    bloco = RepositorioHorarioAtendimento(conexao).inserir(
        str(psicologo["id"]),
        dia_semana=dia,
        hora_inicio=time.fromisoformat(inicio),
        hora_fim=time.fromisoformat(fim),
    )
    conexao.commit()
    return bloco


def corpo_configuracao(**extra) -> dict:
    corpo = {
        "duracao_sessao_minutos": 50,
        "antecedencia_cancelamento_horas": 24,
        "cobra_cancelamento_tardio": False,
        "cobra_falta": True,
    }
    corpo.update(extra)
    return corpo


def valores_iniciais(configuracao) -> dict:
    return {campo: configuracao[campo] for campo in CONFIGURACAO_INICIAL}


# --------------------------------------------------------------------------
# 1. Criação automática da configuração (D-E4-2)
# --------------------------------------------------------------------------


def test_criar_psicologo_cria_configuracao_com_valores_iniciais(cliente, conexao):
    admin = criar_admin(conexao)

    resposta = cliente.post(
        "/api/usuarios",
        json=dados_novo_usuario(email="ana@clinica.com", perfil="psicologo", crp="06/123"),
        headers=token_de(admin),
    )

    assert resposta.status_code == 201, resposta.text
    ana_id = resposta.json()["id"]
    configuracao = configuracao_de(conexao, ana_id)
    assert valores_iniciais(configuracao) == {
        "duracao_sessao_minutos": 60,
        "antecedencia_cancelamento_horas": 3,
        "cobra_cancelamento_tardio": True,
        "cobra_falta": True,
    }
    assert auditoria(conexao)[-2:] == [
        {"acao": "criar", "entidade": "usuario", "entidade_id": ana_id,
         "usuario_id": str(admin["id"])},
        {"acao": "criar", "entidade": "configuracao_atendimento",
         "entidade_id": str(configuracao["id"]), "usuario_id": str(admin["id"])},
    ]


@pytest.mark.parametrize(
    "extra",
    [{"perfil": "secretaria"}, {"perfil": "administrador", "acesso_administrativo": True}],
)
def test_outros_perfis_nao_ganham_configuracao(cliente, conexao, extra):
    admin = criar_admin(conexao)

    resposta = cliente.post(
        "/api/usuarios", json=dados_novo_usuario(**extra), headers=token_de(admin)
    )

    assert resposta.status_code == 201, resposta.text
    assert configuracao_de(conexao, resposta.json()["id"]) is None
    assert [linha["entidade"] for linha in auditoria(conexao)] == ["usuario"]


def test_passar_a_psicologo_cria_configuracao(cliente, conexao):
    admin = criar_admin(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")

    resposta = cliente.patch(
        f"/api/usuarios/{maria['id']}",
        json={"perfil": "psicologo", "crp": "06/999",
              "atualizado_em": maria["atualizado_em"].isoformat()},
        headers=token_de(admin),
    )

    assert resposta.status_code == 200, resposta.text
    configuracao = configuracao_de(conexao, maria["id"])
    assert valores_iniciais(configuracao) == CONFIGURACAO_INICIAL
    assert auditoria(conexao)[-1] == {
        "acao": "criar", "entidade": "configuracao_atendimento",
        "entidade_id": str(configuracao["id"]), "usuario_id": str(admin["id"]),
    }


def test_editar_psicologo_antigo_cria_a_configuracao_que_faltava(cliente, conexao):
    admin = criar_admin(conexao)
    ana = criar_psicologo(conexao, com_configuracao=False)

    resposta = cliente.patch(
        f"/api/usuarios/{ana['id']}",
        json={"nome": "Ana Lima", "atualizado_em": ana["atualizado_em"].isoformat()},
        headers=token_de(admin),
    )

    assert resposta.status_code == 200, resposta.text
    assert configuracao_de(conexao, ana["id"]) is not None


def test_deixar_de_ser_psicologo_mantem_a_configuracao(cliente, conexao):
    admin = criar_admin(conexao)
    ana = criar_psicologo(conexao)
    antes = configuracao_de(conexao, ana["id"])

    resposta = cliente.patch(
        f"/api/usuarios/{ana['id']}",
        json={"perfil": "secretaria", "crp": None,
              "atualizado_em": ana["atualizado_em"].isoformat()},
        headers=token_de(admin),
    )

    assert resposta.status_code == 200, resposta.text
    assert configuracao_de(conexao, ana["id"]) == antes
    # A edição do usuário não gera nenhuma ação sobre a configuração
    assert auditoria(conexao)[-1]["entidade"] == "usuario"


def test_primeiro_usuario_psicologo_ganha_configuracao(conexao):
    dados = UsuarioCriar(
        nome="Erick", email="erick@clinica.com", senha=SENHA, perfil="psicologo",
        acesso_administrativo=True, crp="06/100",
    )

    criado = ServicoUsuario(conexao).criar_primeiro_administrador(dados)
    conexao.commit()

    configuracao = configuracao_de(conexao, criado["id"])
    assert valores_iniciais(configuracao) == CONFIGURACAO_INICIAL
    assert auditoria(conexao) == [
        {"acao": "criar", "entidade": "usuario", "entidade_id": str(criado["id"]),
         "usuario_id": str(criado["id"])},
        {"acao": "criar", "entidade": "configuracao_atendimento",
         "entidade_id": str(configuracao["id"]), "usuario_id": str(criado["id"])},
    ]


# --------------------------------------------------------------------------
# 2. Configuração de atendimento
# --------------------------------------------------------------------------


def test_psicologo_altera_a_propria_configuracao(cliente, conexao):
    ana = criar_psicologo(conexao)
    atual = configuracao_de(conexao, ana["id"])

    resposta = cliente.put(
        f"/api/usuarios/{ana['id']}/configuracao",
        json=corpo_configuracao(atualizado_em=atual["atualizado_em"].isoformat()),
        headers=token_de(ana),
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["duracao_sessao_minutos"] == 50
    assert corpo["antecedencia_cancelamento_horas"] == 24
    assert corpo["cobra_cancelamento_tardio"] is False
    assert corpo["cobra_falta"] is True
    assert auditoria(conexao)[-1] == {
        "acao": "editar", "entidade": "configuracao_atendimento",
        "entidade_id": str(atual["id"]), "usuario_id": str(ana["id"]),
    }


def test_outro_psicologo_altera_configuracao(cliente, conexao):
    """Desde a F6 todo psicólogo tem acesso administrativo (migração 003) e, pela
    V6, edita a configuração de qualquer psicólogo."""
    ana = criar_psicologo(conexao)
    bruno = criar_psicologo(conexao, email="bruno@clinica.com", crp="06/222")
    atual = configuracao_de(conexao, ana["id"])

    resposta = cliente.put(
        f"/api/usuarios/{ana['id']}/configuracao",
        json=corpo_configuracao(atualizado_em=atual["atualizado_em"].isoformat()),
        headers=token_de(bruno),
    )

    assert resposta.status_code == 200, resposta.text


def test_secretaria_nao_altera_configuracao(cliente, conexao):
    ana = criar_psicologo(conexao)
    secretaria = criar_usuario(conexao, email="maria@clinica.com")
    atual = configuracao_de(conexao, ana["id"])

    resposta = cliente.put(
        f"/api/usuarios/{ana['id']}/configuracao",
        json=corpo_configuracao(atualizado_em=atual["atualizado_em"].isoformat()),
        headers=token_de(secretaria),
    )

    assert resposta.status_code == 403
    assert configuracao_de(conexao, ana["id"]) == atual


@pytest.mark.parametrize("perfil", ["administrador", "psicologo"])
def test_acesso_administrativo_altera_configuracao_de_qualquer_um(cliente, conexao, perfil):
    if perfil == "administrador":
        autor = criar_admin(conexao)
    else:
        autor = criar_psicologo(
            conexao, email="chefe@clinica.com", crp="06/900", acesso_administrativo=True
        )
    ana = criar_psicologo(conexao)
    atual = configuracao_de(conexao, ana["id"])

    resposta = cliente.put(
        f"/api/usuarios/{ana['id']}/configuracao",
        json=corpo_configuracao(atualizado_em=atual["atualizado_em"].isoformat()),
        headers=token_de(autor),
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["duracao_sessao_minutos"] == 50


def test_secretaria_le_mas_nao_altera_configuracao(cliente, conexao):
    maria = criar_usuario(conexao, email="maria@clinica.com")
    ana = criar_psicologo(conexao)
    atual = configuracao_de(conexao, ana["id"])
    token = token_de(maria)

    leitura = cliente.get(f"/api/usuarios/{ana['id']}/configuracao", headers=token)
    escrita = cliente.put(
        f"/api/usuarios/{ana['id']}/configuracao",
        json=corpo_configuracao(atualizado_em=atual["atualizado_em"].isoformat()),
        headers=token,
    )

    assert leitura.status_code == 200
    assert leitura.json()["duracao_sessao_minutos"] == 60
    assert escrita.status_code == 403


def test_leitura_da_configuracao_exige_login(cliente, conexao):
    ana = criar_psicologo(conexao)

    resposta = cliente.get(f"/api/usuarios/{ana['id']}/configuracao")

    assert resposta.status_code == 401


@pytest.mark.parametrize(
    "extra, campo, mensagem",
    [
        ({"duracao_sessao_minutos": 0}, "duracao_sessao_minutos", "maior que zero"),
        ({"duracao_sessao_minutos": -10}, "duracao_sessao_minutos", "maior que zero"),
        ({"duracao_sessao_minutos": 40000}, "duracao_sessao_minutos", "no máximo"),
        ({"antecedencia_cancelamento_horas": -1}, "antecedencia_cancelamento_horas",
         "não pode ser negativa"),
        ({"duracao_sessao_minutos": "abc"}, "duracao_sessao_minutos", "número inteiro"),
    ],
)
def test_configuracao_invalida_da_422(cliente, conexao, extra, campo, mensagem):
    ana = criar_psicologo(conexao)
    atual = configuracao_de(conexao, ana["id"])

    resposta = cliente.put(
        f"/api/usuarios/{ana['id']}/configuracao",
        json=corpo_configuracao(atualizado_em=atual["atualizado_em"].isoformat(), **extra),
        headers=token_de(ana),
    )

    assert resposta.status_code == 422
    corpo = resposta.json()
    assert mensagem in corpo["detalhe"]
    assert corpo["erros"][0]["campo"] == campo


def test_configuracao_desatualizada_da_409(cliente, conexao):
    ana = criar_psicologo(conexao)
    versao_lida = configuracao_de(conexao, ana["id"])["atualizado_em"].isoformat()
    token = token_de(ana)
    url = f"/api/usuarios/{ana['id']}/configuracao"

    primeira = cliente.put(url, json=corpo_configuracao(atualizado_em=versao_lida), headers=token)
    segunda = cliente.put(
        url, json=corpo_configuracao(duracao_sessao_minutos=45, atualizado_em=versao_lida),
        headers=token,
    )

    assert primeira.status_code == 200
    assert segunda.status_code == 409
    assert "alterada por outra pessoa" in segunda.json()["detalhe"]


def test_put_sem_atualizado_em_com_configuracao_existente_da_409(cliente, conexao):
    ana = criar_psicologo(conexao)

    resposta = cliente.put(
        f"/api/usuarios/{ana['id']}/configuracao",
        json=corpo_configuracao(),
        headers=token_de(ana),
    )

    assert resposta.status_code == 409
    assert "já tem configuração" in resposta.json()["detalhe"]


def test_psicologo_antigo_sem_configuracao_404_e_put_cria(cliente, conexao):
    ana = criar_psicologo(conexao, com_configuracao=False)
    token = token_de(ana)
    url = f"/api/usuarios/{ana['id']}/configuracao"

    leitura = cliente.get(url, headers=token)
    assert leitura.status_code == 404
    assert leitura.json()["detalhe"] == "Este psicólogo ainda não tem configuração de atendimento."
    assert configuracao_de(conexao, ana["id"]) is None  # a leitura não grava nada

    criacao = cliente.put(url, json=corpo_configuracao(), headers=token)

    assert criacao.status_code == 200, criacao.text
    assert criacao.json()["duracao_sessao_minutos"] == 50
    assert auditoria(conexao)[-1] == {
        "acao": "criar", "entidade": "configuracao_atendimento",
        "entidade_id": criacao.json()["id"], "usuario_id": str(ana["id"]),
    }


def test_configuracao_de_quem_nao_e_psicologo_da_422(cliente, conexao):
    admin = criar_admin(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")
    token = token_de(admin)
    url = f"/api/usuarios/{maria['id']}/configuracao"

    leitura = cliente.get(url, headers=token)
    escrita = cliente.put(url, json=corpo_configuracao(), headers=token)

    assert leitura.status_code == 422
    assert escrita.status_code == 422
    assert "perfil psicólogo" in escrita.json()["detalhe"]


def test_configuracao_de_usuario_inexistente_da_404(cliente, conexao):
    admin = criar_admin(conexao)
    token = token_de(admin)
    url = f"/api/usuarios/{ID_INEXISTENTE}/configuracao"

    assert cliente.get(url, headers=token).status_code == 404
    assert cliente.put(url, json=corpo_configuracao(), headers=token).status_code == 404


def test_admin_altera_configuracao_de_psicologo_inativo(cliente, conexao):
    admin = criar_admin(conexao)
    ana = criar_psicologo(conexao)
    atual = configuracao_de(conexao, ana["id"])
    ServicoUsuario(conexao, UsuarioLogado(id=str(admin["id"]), perfil="administrador",
                                          acesso_administrativo=True)).desativar(str(ana["id"]))
    conexao.commit()

    resposta = cliente.put(
        f"/api/usuarios/{ana['id']}/configuracao",
        json=corpo_configuracao(atualizado_em=atual["atualizado_em"].isoformat()),
        headers=token_de(admin),
    )

    assert resposta.status_code == 200, resposta.text


# --------------------------------------------------------------------------
# 3. Grade de horários
# --------------------------------------------------------------------------


def test_cria_bloco(cliente, conexao):
    ana = criar_psicologo(conexao)

    resposta = cliente.post(
        f"/api/usuarios/{ana['id']}/horarios",
        json={"dia_semana": 1, "hora_inicio": "08:00", "hora_fim": "12:00"},
        headers=token_de(ana),
    )

    assert resposta.status_code == 201, resposta.text
    corpo = resposta.json()
    assert corpo["dia_semana"] == 1
    assert corpo["hora_inicio"] == "08:00:00"
    assert corpo["hora_fim"] == "12:00:00"
    assert corpo["psicologo_id"] == str(ana["id"])
    assert auditoria(conexao)[-1] == {
        "acao": "criar", "entidade": "horario_atendimento",
        "entidade_id": corpo["id"], "usuario_id": str(ana["id"]),
    }


@pytest.mark.parametrize(
    "bloco, campo, mensagem",
    [
        ({"dia_semana": 0}, "dia_semana", "de 1 (segunda-feira) a 7 (domingo)"),
        ({"dia_semana": 8}, "dia_semana", "de 1 (segunda-feira) a 7 (domingo)"),
        ({"hora_fim": "08:00"}, "hora_fim", "depois da hora inicial"),
        ({"hora_fim": "07:00"}, "hora_fim", "depois da hora inicial"),
        ({"hora_inicio": "25:00"}, "hora_inicio", "horário válido"),
        ({"hora_inicio": "08:00Z"}, "hora_inicio", "sem fuso"),
    ],
)
def test_bloco_invalido_da_422(cliente, conexao, bloco, campo, mensagem):
    ana = criar_psicologo(conexao)
    corpo = {"dia_semana": 1, "hora_inicio": "08:00", "hora_fim": "12:00", **bloco}

    resposta = cliente.post(
        f"/api/usuarios/{ana['id']}/horarios", json=corpo, headers=token_de(ana)
    )

    assert resposta.status_code == 422
    assert mensagem in resposta.json()["detalhe"]
    assert resposta.json()["erros"][0]["campo"] == campo


@pytest.mark.parametrize(
    "inicio, fim",
    [
        ("07:00", "09:00"),  # começa antes e termina dentro
        ("11:00", "13:00"),  # começa dentro e termina depois
        ("09:00", "10:00"),  # fica todo dentro
        ("07:00", "13:00"),  # cobre o bloco inteiro
        ("08:00", "10:00"),  # mesmo início
    ],
)
def test_bloco_sobreposto_da_409(cliente, conexao, inicio, fim):
    ana = criar_psicologo(conexao)
    criar_bloco(conexao, ana, dia=2, inicio="08:00", fim="12:00")

    resposta = cliente.post(
        f"/api/usuarios/{ana['id']}/horarios",
        json={"dia_semana": 2, "hora_inicio": inicio, "hora_fim": fim},
        headers=token_de(ana),
    )

    assert resposta.status_code == 409
    assert resposta.json()["detalhe"] == (
        "Este horário se sobrepõe a outro bloco de atendimento do mesmo dia, das 08:00 às 12:00."
    )


def test_blocos_encostados_sao_aceitos(cliente, conexao):
    ana = criar_psicologo(conexao)
    criar_bloco(conexao, ana, dia=3, inicio="08:00", fim="12:00")
    token = token_de(ana)
    url = f"/api/usuarios/{ana['id']}/horarios"

    depois = cliente.post(
        url, json={"dia_semana": 3, "hora_inicio": "12:00", "hora_fim": "18:00"}, headers=token
    )
    antes = cliente.post(
        url, json={"dia_semana": 3, "hora_inicio": "07:00", "hora_fim": "08:00"}, headers=token
    )

    assert depois.status_code == 201, depois.text
    assert antes.status_code == 201, antes.text


def test_mesmo_horario_em_outro_dia_ou_de_outro_psicologo_e_aceito(cliente, conexao):
    ana = criar_psicologo(conexao)
    bruno = criar_psicologo(conexao, email="bruno@clinica.com", crp="06/222")
    criar_bloco(conexao, ana, dia=1)
    corpo = {"hora_inicio": "08:00", "hora_fim": "12:00"}

    outro_dia = cliente.post(
        f"/api/usuarios/{ana['id']}/horarios", json={"dia_semana": 2, **corpo},
        headers=token_de(ana),
    )
    outro_psicologo = cliente.post(
        f"/api/usuarios/{bruno['id']}/horarios", json={"dia_semana": 1, **corpo},
        headers=token_de(bruno),
    )

    assert outro_dia.status_code == 201
    assert outro_psicologo.status_code == 201


def test_inicio_repetido_recusado_pelo_banco_vira_409(conexao):
    """O serviço já recusa antes, como sobreposição. Este teste confere a última
    barreira: o UNIQUE do banco, traduzido para uma mensagem compreensível."""
    ana = criar_psicologo(conexao)
    repositorio = RepositorioHorarioAtendimento(conexao)
    repositorio.inserir(
        str(ana["id"]), dia_semana=1, hora_inicio=time(8), hora_fim=time(12)
    )

    with pytest.raises(Conflito, match="Já existe um bloco de atendimento começando nesse horário"):
        repositorio.inserir(str(ana["id"]), dia_semana=1, hora_inicio=time(8), hora_fim=time(9))


def test_listagem_ordenada_por_dia_e_hora(cliente, conexao):
    ana = criar_psicologo(conexao)
    maria = criar_usuario(conexao, email="maria@clinica.com")
    criar_bloco(conexao, ana, dia=5, inicio="14:00", fim="18:00")
    criar_bloco(conexao, ana, dia=1, inicio="14:00", fim="18:00")
    criar_bloco(conexao, ana, dia=5, inicio="08:00", fim="12:00")
    criar_bloco(conexao, ana, dia=1, inicio="08:00", fim="12:00")

    resposta = cliente.get(f"/api/usuarios/{ana['id']}/horarios", headers=token_de(maria))

    assert resposta.status_code == 200
    assert [(b["dia_semana"], b["hora_inicio"]) for b in resposta.json()] == [
        (1, "08:00:00"), (1, "14:00:00"), (5, "08:00:00"), (5, "14:00:00"),
    ]


def test_grade_de_quem_nao_e_psicologo_da_422_e_inexistente_da_404(cliente, conexao):
    admin = criar_admin(conexao)
    token = token_de(admin)
    bloco = {"dia_semana": 1, "hora_inicio": "08:00", "hora_fim": "12:00"}

    nao_psicologo = cliente.post(f"/api/usuarios/{admin['id']}/horarios", json=bloco, headers=token)
    inexistente = cliente.get(f"/api/usuarios/{ID_INEXISTENTE}/horarios", headers=token)

    assert nao_psicologo.status_code == 422
    assert inexistente.status_code == 404


def test_bloqueio_do_psicologo_serializa_escritas_na_grade(conexao, url_banco, schema_de_teste):
    """Duas transações criando blocos no mesmo dia, ainda vazio.

    O FOR UPDATE em horario_atendimento não alcançaria nada, porque o dia não
    tem linhas. É o bloqueio da linha do psicólogo em usuario que faz a
    segunda transação esperar. Aqui ela desiste pelo lock_timeout, provando
    que não passou pela checagem enquanto a primeira estava aberta.
    """
    ana = criar_psicologo(conexao)
    logado = UsuarioLogado(id=str(ana["id"]), perfil="psicologo")

    # Primeira transação: cria o bloco e fica aberta, sem commit
    ServicoConfiguracao(conexao, logado).criar_horario(
        str(ana["id"]), HorarioCriar(dia_semana=4, hora_inicio=time(8), hora_fim=time(12))
    )

    outra = criar_conexao(url_banco, schema_de_teste)
    try:
        outra.execute("SET lock_timeout = '500ms'")
        with pytest.raises(BancoIndisponivel):
            ServicoConfiguracao(outra, logado).criar_horario(
                str(ana["id"]), HorarioCriar(dia_semana=4, hora_inicio=time(10), hora_fim=time(14))
            )
    finally:
        outra.rollback()
        outra.close()


# --------------------------------------------------------------------------
# 4. Alteração e exclusão de bloco
# --------------------------------------------------------------------------


def test_altera_bloco(cliente, conexao):
    ana = criar_psicologo(conexao)
    bloco = criar_bloco(conexao, ana, dia=1, inicio="08:00", fim="12:00")

    resposta = cliente.patch(
        f"/api/horarios/{bloco['id']}",
        json={"dia_semana": 2, "hora_fim": "11:00",
              "atualizado_em": bloco["atualizado_em"].isoformat()},
        headers=token_de(ana),
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert (corpo["dia_semana"], corpo["hora_inicio"], corpo["hora_fim"]) == (
        2, "08:00:00", "11:00:00"
    )
    assert auditoria(conexao)[-1] == {
        "acao": "editar", "entidade": "horario_atendimento",
        "entidade_id": str(bloco["id"]), "usuario_id": str(ana["id"]),
    }


@pytest.mark.parametrize(
    "alteracao",
    [
        {"hora_fim": "15:00"},  # alcança o bloco da tarde no mesmo dia
        {"dia_semana": 2},  # muda para um dia em que já há bloco no mesmo horário
    ],
)
def test_alteracao_que_sobrepoe_da_409(cliente, conexao, alteracao):
    ana = criar_psicologo(conexao)
    bloco = criar_bloco(conexao, ana, dia=1, inicio="08:00", fim="12:00")
    criar_bloco(conexao, ana, dia=1, inicio="14:00", fim="18:00")
    criar_bloco(conexao, ana, dia=2, inicio="09:00", fim="10:00")

    resposta = cliente.patch(
        f"/api/horarios/{bloco['id']}",
        json={**alteracao, "atualizado_em": bloco["atualizado_em"].isoformat()},
        headers=token_de(ana),
    )

    assert resposta.status_code == 409
    assert "se sobrepõe" in resposta.json()["detalhe"]


def test_bloco_nao_conflita_consigo_mesmo(cliente, conexao):
    ana = criar_psicologo(conexao)
    bloco = criar_bloco(conexao, ana, dia=1, inicio="08:00", fim="12:00")

    resposta = cliente.patch(
        f"/api/horarios/{bloco['id']}",
        json={"dia_semana": 1, "hora_inicio": "08:00", "hora_fim": "12:00",
              "atualizado_em": bloco["atualizado_em"].isoformat()},
        headers=token_de(ana),
    )

    assert resposta.status_code == 200, resposta.text


def test_alteracao_com_fim_antes_do_inicio_da_422(cliente, conexao):
    ana = criar_psicologo(conexao)
    bloco = criar_bloco(conexao, ana, dia=1, inicio="08:00", fim="12:00")

    # Só o início é enviado: a comparação é com o fim já gravado
    resposta = cliente.patch(
        f"/api/horarios/{bloco['id']}",
        json={"hora_inicio": "13:00", "atualizado_em": bloco["atualizado_em"].isoformat()},
        headers=token_de(ana),
    )

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "A hora final deve ser depois da hora inicial."


def test_alteracao_de_bloco_desatualizada_da_409(cliente, conexao):
    ana = criar_psicologo(conexao)
    bloco = criar_bloco(conexao, ana, dia=1, inicio="08:00", fim="12:00")
    versao_lida = bloco["atualizado_em"].isoformat()
    token = token_de(ana)
    url = f"/api/horarios/{bloco['id']}"

    primeira = cliente.patch(url, json={"hora_fim": "11:00", "atualizado_em": versao_lida},
                             headers=token)
    segunda = cliente.patch(url, json={"hora_fim": "10:00", "atualizado_em": versao_lida},
                            headers=token)

    assert primeira.status_code == 200
    assert segunda.status_code == 409
    assert "alterado por outra pessoa" in segunda.json()["detalhe"]


def test_exclui_bloco_e_grava_auditoria(cliente, conexao):
    ana = criar_psicologo(conexao)
    bloco = criar_bloco(conexao, ana)
    token = token_de(ana)

    resposta = cliente.delete(f"/api/horarios/{bloco['id']}", headers=token)

    assert resposta.status_code == 204
    assert cliente.get(f"/api/usuarios/{ana['id']}/horarios", headers=token).json() == []
    assert auditoria(conexao)[-1] == {
        "acao": "excluir", "entidade": "horario_atendimento",
        "entidade_id": str(bloco["id"]), "usuario_id": str(ana["id"]),
    }
    assert cliente.delete(f"/api/horarios/{bloco['id']}", headers=token).status_code == 404


def test_admin_altera_e_exclui_bloco_de_qualquer_psicologo(cliente, conexao):
    admin = criar_admin(conexao)
    ana = criar_psicologo(conexao)
    bloco = criar_bloco(conexao, ana)
    token = token_de(admin)

    alteracao = cliente.patch(
        f"/api/horarios/{bloco['id']}",
        json={"hora_fim": "11:00", "atualizado_em": bloco["atualizado_em"].isoformat()},
        headers=token,
    )
    exclusao = cliente.delete(f"/api/horarios/{bloco['id']}", headers=token)

    assert alteracao.status_code == 200
    assert exclusao.status_code == 204


# Desde a F6, outro psicólogo tem acesso administrativo e mexe na grade (V6);
# a secretária continua só lendo.
@pytest.mark.parametrize("quem", ["secretaria"])
def test_sem_permissao_nao_cria_altera_nem_exclui_bloco(cliente, conexao, quem):
    ana = criar_psicologo(conexao)
    intruso = criar_usuario(conexao, email="maria@clinica.com")
    bloco = criar_bloco(conexao, ana)
    token = token_de(intruso)

    criacao = cliente.post(
        f"/api/usuarios/{ana['id']}/horarios",
        json={"dia_semana": 2, "hora_inicio": "08:00", "hora_fim": "12:00"},
        headers=token,
    )
    alteracao = cliente.patch(
        f"/api/horarios/{bloco['id']}",
        json={"hora_fim": "11:00", "atualizado_em": bloco["atualizado_em"].isoformat()},
        headers=token,
    )
    exclusao = cliente.delete(f"/api/horarios/{bloco['id']}", headers=token)

    assert (criacao.status_code, alteracao.status_code, exclusao.status_code) == (403, 403, 403)
    assert len(cliente.get(f"/api/usuarios/{ana['id']}/horarios", headers=token).json()) == 1


def test_bloco_inexistente_da_404(cliente, conexao):
    admin = criar_admin(conexao)
    token = token_de(admin)

    alteracao = cliente.patch(
        f"/api/horarios/{ID_INEXISTENTE}",
        json={"hora_fim": "11:00", "atualizado_em": "2026-01-01T00:00:00+00:00"},
        headers=token,
    )
    exclusao = cliente.delete(f"/api/horarios/{ID_INEXISTENTE}", headers=token)

    assert alteracao.status_code == 404
    assert exclusao.status_code == 404
