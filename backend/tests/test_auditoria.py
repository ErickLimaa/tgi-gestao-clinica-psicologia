"""Testes da Etapa 9: consulta do log de auditoria."""

from __future__ import annotations

from datetime import datetime

import pytest

from app import config as modulo_config
from app.modulos.auditoria.repositorio import RepositorioAuditoria
from tests.test_agenda import c  # noqa: F401  (c é fixture)
from tests.test_usuarios import cliente, token_de  # noqa: F401  (cliente é fixture)

CAMINHO = "/api/auditoria"


# --------------------------------------------------------------------------
# Apoio
# --------------------------------------------------------------------------


def consultar(cliente, quem, **parametros):
    return cliente.get(CAMINHO, params=parametros, headers=token_de(quem))


def consultar_ok(cliente, quem, **parametros) -> dict:
    resposta = consultar(cliente, quem, **parametros)
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def gravar_log(
    conexao,
    usuario=None,
    *,
    acao="criar",
    entidade="paciente",
    entidade_id=None,
    origem="interface",
    ip=None,
    ocorrido_em: datetime | None = None,
) -> dict:
    """Grava uma linha no log e faz commit, para a API enxergar.

    Sem ocorrido_em, passa pelo RepositorioAuditoria, como os serviços. Com
    ocorrido_em, grava por SQL, porque o repositório sempre usa now().
    """
    usuario_id = str(usuario["id"]) if usuario else None
    if ocorrido_em is None:
        linha = RepositorioAuditoria(conexao).registrar(
            usuario_id=usuario_id, acao=acao, entidade=entidade,
            entidade_id=entidade_id, origem=origem, ip=ip,
        )
    else:
        linha = conexao.execute(
            "INSERT INTO log_auditoria "
            "(usuario_id, acao, entidade, entidade_id, origem, ip, ocorrido_em) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id",
            (usuario_id, acao, entidade, entidade_id, origem, ip, ocorrido_em),
        ).fetchone()
    conexao.commit()
    return linha


def log_no_banco(conexao) -> list[dict]:
    """Todas as linhas do log, da mais recente para a mais antiga."""
    linhas = conexao.execute(
        "SELECT id, usuario_id::text, acao, entidade, entidade_id::text, origem "
        "FROM log_auditoria ORDER BY id DESC"
    ).fetchall()
    conexao.commit()
    return linhas


def ids(pagina: dict) -> list[int]:
    return [item["id"] for item in pagina["itens"]]


def percorrer(cliente, quem, entre_paginas=None, **parametros) -> tuple[list[int], int]:
    """Segue o `proximo` até o fim. Devolve os ids na ordem e o número de páginas."""
    vistos, paginas, antes_de = [], 0, None
    while True:
        extra = {"antes_de": antes_de} if antes_de is not None else {}
        pagina = consultar_ok(cliente, quem, **parametros, **extra)
        paginas += 1
        vistos += ids(pagina)
        if pagina["proximo"] is None:
            return vistos, paginas
        assert pagina["proximo"] == ids(pagina)[-1]
        antes_de = pagina["proximo"]
        if entre_paginas:
            entre_paginas()


def semear(conexao, c, quantidade=12) -> None:
    """Linhas variadas, de usuários, ações, entidades e origens diferentes."""
    paciente_id = str(c.paciente["id"])
    variacoes = [
        dict(usuario=c.ana, acao="criar", entidade="paciente", entidade_id=paciente_id),
        dict(usuario=c.bruno, acao="editar", entidade="agendamento"),
        dict(usuario=c.secretaria, acao="criar", entidade="agendamento", origem="assistente_ia"),
        dict(usuario=c.ana, acao="visualizar", entidade="prontuario", entidade_id=paciente_id),
        dict(usuario=None, acao="login_falho", entidade="usuario", ip="203.0.113.7"),
        dict(usuario=c.ana, acao="editar", entidade="paciente", entidade_id=paciente_id),
    ]
    for indice in range(quantidade):
        gravar_log(conexao, **variacoes[indice % len(variacoes)])


def local(texto: str) -> datetime:
    return datetime.fromisoformat(texto).replace(tzinfo=modulo_config.config.fuso)


# --------------------------------------------------------------------------
# 1. Permissão
# --------------------------------------------------------------------------


def test_o_perfil_administrador_consulta(cliente, conexao, c):
    semear(conexao, c, quantidade=3)
    pagina = consultar_ok(cliente, c.admin)
    assert len(pagina["itens"]) == 3


# Desde a F6, a auditoria é só do perfil administrador: o psicólogo, que tem
# acesso administrativo (Ana e Carla), também recebe 403.
@pytest.mark.parametrize("quem", ["secretaria", "ana", "carla"])
def test_quem_nao_e_do_perfil_administrador_da_403(cliente, conexao, c, quem):
    resposta = consultar(cliente, getattr(c, quem))
    assert resposta.status_code == 403
    assert resposta.json() == {"detalhe": "Esta operação é só do perfil administrador."}


def test_sem_login_da_401(cliente, conexao, c):
    resposta = cliente.get(CAMINHO)
    assert resposta.status_code == 401
    assert "detalhe" in resposta.json()


def test_consulta_recusada_nao_grava_no_log(cliente, conexao, c):
    antes = log_no_banco(conexao)
    consultar(cliente, c.secretaria)
    assert log_no_banco(conexao) == antes


# --------------------------------------------------------------------------
# 2. Filtros
# --------------------------------------------------------------------------

FILTROS = {
    "usuario_id": (lambda c: str(c.ana["id"]), "usuario_id"),
    "acao": (lambda c: "editar", "acao"),
    "entidade": (lambda c: "agendamento", "entidade"),
    "entidade_id": (lambda c: str(c.paciente["id"]), "entidade_id"),
    "origem": (lambda c: "assistente_ia", "origem"),
}


@pytest.mark.parametrize("filtro", FILTROS)
def test_cada_filtro_sozinho_traz_so_as_linhas_certas(cliente, conexao, c, filtro):
    semear(conexao, c)
    valor_de, coluna = FILTROS[filtro]
    valor = valor_de(c)
    todas = log_no_banco(conexao)
    esperado = [linha["id"] for linha in todas if linha[coluna] == valor]
    assert 0 < len(esperado) < len(todas), "o cenário precisa de linhas dos dois lados"

    pagina = consultar_ok(cliente, c.admin, **{filtro: valor})

    assert ids(pagina) == esperado


def test_filtro_por_acao_visualizar_traz_consultas_anteriores_ao_log(cliente, conexao, c):
    consultar_ok(cliente, c.admin)
    pagina = consultar_ok(cliente, c.admin, acao="visualizar", entidade="log_auditoria")
    assert len(pagina["itens"]) == 1
    assert pagina["itens"][0]["usuario"]["id"] == str(c.admin["id"])


def test_filtros_combinados(cliente, conexao, c):
    semear(conexao, c)
    esperado = [
        linha["id"]
        for linha in log_no_banco(conexao)
        if linha["usuario_id"] == str(c.ana["id"])
        and linha["acao"] == "editar"
        and linha["entidade"] == "paciente"
    ]
    assert esperado

    pagina = consultar_ok(
        cliente, c.admin, usuario_id=str(c.ana["id"]), acao="editar", entidade="paciente"
    )

    assert ids(pagina) == esperado


def test_filtro_sem_nenhuma_linha_traz_lista_vazia(cliente, conexao, c):
    semear(conexao, c)
    pagina = consultar_ok(cliente, c.admin, usuario_id=str(c.carla["id"]))
    assert pagina == {"itens": [], "proximo": None}


@pytest.mark.parametrize(
    "parametro, valor",
    [
        ("acao", "apagar"),
        ("entidade", "psicologo"),
        ("origem", "telefone"),
        ("entidade_id", "nao-e-uuid"),
        ("usuario_id", "123"),
        ("de", "ontem"),
        ("antes_de", "abc"),
    ],
)
def test_valor_fora_da_lista_ou_invalido_da_422(cliente, conexao, c, parametro, valor):
    resposta = consultar(cliente, c.admin, **{parametro: valor})
    assert resposta.status_code == 422
    corpo = resposta.json()
    assert corpo["erros"][0]["campo"] == parametro
    assert corpo["detalhe"] == corpo["erros"][0]["mensagem"]


def test_ate_antes_de_de_da_422(cliente, conexao, c):
    resposta = consultar(cliente, c.admin, de="2026-03-10T12:00:00", ate="2026-03-10T11:59:59")
    assert resposta.status_code == 422
    assert resposta.json() == {
        "detalhe": "A data final do período deve ser igual ou posterior à data inicial.",
        "erros": [{
            "campo": "ate",
            "mensagem": "A data final do período deve ser igual ou posterior à data inicial.",
        }],
    }


def test_ate_igual_a_de_e_aceito_e_vem_vazio(cliente, conexao, c):
    gravar_log(conexao, c.ana, ocorrido_em=local("2026-03-10T12:00:00"))
    pagina = consultar_ok(cliente, c.admin, de="2026-03-10T12:00:00", ate="2026-03-10T12:00:00")
    assert pagina["itens"] == []


def test_periodo_e_semiaberto_no_fuso_da_clinica(cliente, conexao, c):
    antes = gravar_log(conexao, c.ana, ocorrido_em=local("2026-03-10T09:59:59"))
    no_inicio = gravar_log(conexao, c.ana, ocorrido_em=local("2026-03-10T10:00:00"))
    no_meio = gravar_log(conexao, c.ana, ocorrido_em=local("2026-03-10T11:00:00"))
    no_fim = gravar_log(conexao, c.ana, ocorrido_em=local("2026-03-10T12:00:00"))

    # Sem fuso: vale o da clínica. `de` entra, `ate` fica de fora.
    pagina = consultar_ok(cliente, c.admin, de="2026-03-10T10:00:00", ate="2026-03-10T12:00:00")
    assert ids(pagina) == [no_meio["id"], no_inicio["id"]]

    # Com fuso explícito, vale como veio: 13:00 UTC é 10:00 em São Paulo.
    pagina = consultar_ok(cliente, c.admin, de="2026-03-10T13:00:00+00:00")
    assert no_inicio["id"] in ids(pagina) and antes["id"] not in ids(pagina)

    # Só o ate
    pagina = consultar_ok(cliente, c.admin, ate="2026-03-10T10:00:00")
    assert ids(pagina) == [antes["id"]]
    assert no_fim["id"] not in ids(pagina)


# --------------------------------------------------------------------------
# 3. Ordem e paginação
# --------------------------------------------------------------------------


def test_linhas_vem_da_mais_recente_para_a_mais_antiga(cliente, conexao, c):
    semear(conexao, c)
    pagina = consultar_ok(cliente, c.admin)
    vistos = ids(pagina)
    assert vistos == sorted(vistos, reverse=True)
    assert vistos == [linha["id"] for linha in log_no_banco(conexao)][1:]  # sem a própria


def test_percorrer_todas_as_paginas_traz_cada_linha_uma_vez(cliente, conexao, c):
    semear(conexao, c, quantidade=12)
    existentes = [linha["id"] for linha in log_no_banco(conexao)]

    vistos, paginas = percorrer(cliente, c.admin, limite=5)

    assert vistos == existentes
    assert len(set(vistos)) == len(vistos)
    assert paginas == 3  # 5, 5 e 2


def test_linhas_novas_entre_paginas_nao_causam_repeticao_nem_lacuna(cliente, conexao, c):
    semear(conexao, c, quantidade=12)
    existentes = [linha["id"] for linha in log_no_banco(conexao)]
    novas = []

    def gravar_entre_paginas():
        # Uma ação por outra requisição (login falho) e uma inclusão direta,
        # ambas com commit. A própria consulta também grava uma linha nova.
        resposta = cliente.post(
            "/api/auth/login", json={"email": "ninguem@clinica.com", "senha": "Errada@12345"}
        )
        assert resposta.status_code == 401
        novas.append(gravar_log(conexao, c.bruno, acao="editar", entidade="agendamento")["id"])

    vistos, paginas = percorrer(cliente, c.admin, entre_paginas=gravar_entre_paginas, limite=5)

    assert vistos == existentes  # nada repetido, nada pulado, na mesma ordem
    assert paginas == 3
    assert not set(novas) & set(vistos)

    # As linhas novas existem de fato e aparecem no topo de uma consulta nova
    todas = [linha["id"] for linha in log_no_banco(conexao)]
    assert len(todas) > len(existentes) + len(novas)
    topo = ids(consultar_ok(cliente, c.admin, limite=200))
    assert topo[: len(todas) - len(existentes)] == todas[: len(todas) - len(existentes)]
    assert set(novas) <= set(topo)


def test_ultima_pagina_tem_proximo_nulo_mesmo_com_numero_exato_de_linhas(cliente, conexao, c):
    semear(conexao, c, quantidade=10)

    pagina = consultar_ok(cliente, c.admin, limite=10)
    assert len(pagina["itens"]) == 10
    assert pagina["proximo"] is None  # sem página vazia no fim

    # A consulta anterior gravou uma linha: agora são 11
    pagina = consultar_ok(cliente, c.admin, limite=10)
    assert pagina["proximo"] == pagina["itens"][-1]["id"]
    seguinte = consultar_ok(cliente, c.admin, limite=10, antes_de=pagina["proximo"])
    assert len(seguinte["itens"]) == 1
    assert seguinte["proximo"] is None


def test_limite_padrao_e_50(cliente, conexao, c):
    semear(conexao, c, quantidade=55)
    pagina = consultar_ok(cliente, c.admin)
    assert len(pagina["itens"]) == 50
    assert pagina["proximo"] is not None


@pytest.mark.parametrize("limite", [1, 200])
def test_limite_nas_bordas_e_aceito(cliente, conexao, c, limite):
    semear(conexao, c, quantidade=3)
    pagina = consultar_ok(cliente, c.admin, limite=limite)
    assert len(pagina["itens"]) == min(limite, 3)


@pytest.mark.parametrize("limite", [0, -1, 201])
def test_limite_fora_de_1_a_200_da_422(cliente, conexao, c, limite):
    resposta = consultar(cliente, c.admin, limite=limite)
    assert resposta.status_code == 422
    assert resposta.json()["erros"] == [{
        "campo": "limite",
        "mensagem": "Informe um limite entre 1 e 200 linhas por página.",
    }]


# --------------------------------------------------------------------------
# 4. Conteúdo
# --------------------------------------------------------------------------


def test_cada_item_tem_os_campos_combinados(cliente, conexao, c):
    linha = gravar_log(
        conexao, c.ana, acao="editar", entidade="paciente",
        entidade_id=str(c.paciente["id"]), ip="198.51.100.20",
    )
    item = consultar_ok(cliente, c.admin)["itens"][0]
    assert item == {
        "id": linha["id"],
        "ocorrido_em": item["ocorrido_em"],
        "usuario": {"id": str(c.ana["id"]), "nome": c.ana["nome"], "email": c.ana["email"]},
        "acao": "editar",
        "entidade": "paciente",
        "entidade_id": str(c.paciente["id"]),
        "origem": "interface",
        "ip": "198.51.100.20",
    }


def test_login_falho_aparece_sem_usuario_e_com_ip(cliente, conexao, c):
    linha = gravar_log(conexao, acao="login_falho", entidade="usuario", ip="203.0.113.7")
    item = consultar_ok(cliente, c.admin)["itens"][0]
    assert item["id"] == linha["id"]
    assert item["usuario"] is None
    assert item["ip"] == "203.0.113.7"


def test_login_falho_pela_api_aparece_sem_usuario(cliente, conexao, c):
    cliente.post("/api/auth/login", json={"email": "ninguem@clinica.com", "senha": "Errada@12345"})
    item = consultar_ok(cliente, c.admin, acao="login_falho")["itens"][0]
    assert item["usuario"] is None
    assert item["entidade"] == "usuario"


@pytest.mark.parametrize("entidade", ["prontuario", "sessao", "sessao_adendo"])
def test_linhas_clinicas_aparecem_para_quem_consulta(cliente, conexao, c, entidade):
    linha = gravar_log(conexao, c.ana, acao="visualizar", entidade=entidade,
                       entidade_id=str(c.paciente["id"]))
    pagina = consultar_ok(cliente, c.admin, entidade=entidade)
    assert ids(pagina) == [linha["id"]]


def test_nenhuma_resposta_traz_nome_de_paciente(cliente, conexao, c):
    semear(conexao, c)
    resposta = consultar(cliente, c.admin, limite=200)
    assert resposta.status_code == 200
    assert c.paciente["nome_completo"] not in resposta.text
    assert str(c.paciente["id"]) in resposta.text  # o registro aparece só pelo id


# --------------------------------------------------------------------------
# 5. A consulta fica registrada (D-E9-1)
# --------------------------------------------------------------------------


def test_consulta_grava_visualizar_log_auditoria(cliente, conexao, c):
    semear(conexao, c, quantidade=3)
    pagina = consultar_ok(cliente, c.admin)

    gravada = log_no_banco(conexao)[0]
    assert gravada["acao"] == "visualizar"
    assert gravada["entidade"] == "log_auditoria"
    assert gravada["entidade_id"] is None
    assert gravada["usuario_id"] == str(c.admin["id"])

    # Não aparece na própria resposta, e aparece na seguinte
    assert gravada["id"] not in ids(pagina)
    seguinte = consultar_ok(cliente, c.admin)
    assert seguinte["itens"][0]["id"] == gravada["id"]
    assert seguinte["itens"][0]["usuario"]["id"] == str(c.admin["id"])


def test_cada_pagina_consultada_grava_uma_linha(cliente, conexao, c):
    semear(conexao, c, quantidade=12)
    _, paginas = percorrer(cliente, c.admin, limite=5)
    consultas = [
        linha for linha in log_no_banco(conexao)
        if linha["acao"] == "visualizar" and linha["entidade"] == "log_auditoria"
    ]
    assert len(consultas) == paginas


# --------------------------------------------------------------------------
# 6. Sem escrita
# --------------------------------------------------------------------------


@pytest.mark.parametrize("metodo", ["post", "put", "patch", "delete"])
def test_nao_existe_rota_de_escrita(cliente, conexao, c, metodo):
    resposta = getattr(cliente, metodo)(CAMINHO, headers=token_de(c.admin))
    assert resposta.status_code == 405
    assert resposta.json() == {"detalhe": "Esta operação não é permitida neste endereço."}
    assert resposta.headers["allow"] == "GET"
