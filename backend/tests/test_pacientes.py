"""Testes da Etapa 5: pacientes e responsáveis legais."""

from __future__ import annotations

import dataclasses
from datetime import date, datetime, timedelta, timezone

import pytest

from app import config as modulo_config
from app.base.servico import UsuarioLogado
from app.config import carregar
from app.db import criar_conexao
from app.erros import BancoIndisponivel
from app.modulos.pacientes.cpf import (
    digito_verificador_confere,
    limpar_cpf,
    normalizar_cpf,
    todos_digitos_iguais,
)
from app.modulos.pacientes.repositorio import (
    CAMPOS_PACIENTE,
    RepositorioPaciente,
    RepositorioResponsavelLegal,
)
from app.modulos.pacientes.schemas import hoje
from app.modulos.pacientes.servico import ServicoPaciente, idade_em
from tests.test_usuarios import (  # noqa: F401  (cliente é fixture)
    auditoria,
    cliente,
    criar_usuario,
    token_de,
)

ID_INEXISTENTE = "00000000-0000-0000-0000-000000000000"

# CPFs com dígito verificador correto (exemplos públicos, conferidos pelo algoritmo)
CPF_VALIDO = "52998224725"
CPF_VALIDO_2 = "11144477735"
CPF_DIGITO_ERRADO = "52998224724"


# --------------------------------------------------------------------------
# Apoio
# --------------------------------------------------------------------------


@pytest.fixture
def token(conexao):
    """Qualquer usuário autenticado lê e escreve pacientes (D-E5-2): usa a secretária."""
    secretaria = criar_usuario(conexao, email="maria@clinica.com")
    return token_de(secretaria)


@pytest.fixture
def validar_digito(monkeypatch):
    """Liga VALIDAR_DIGITO_CPF durante o teste."""
    ligada = dataclasses.replace(modulo_config.config, validar_digito_cpf=True)
    monkeypatch.setattr(modulo_config, "config", ligada)


def anos_atras(anos: int, dias: int = 0) -> date:
    """Data de nascimento de quem faz `anos` anos daqui a `dias` dias."""
    referencia = hoje() + timedelta(days=dias)
    dia = 28 if (referencia.month, referencia.day) == (2, 29) else referencia.day
    return referencia.replace(year=referencia.year - anos, day=dia)


ADULTO = anos_atras(30).isoformat()
MENOR = anos_atras(10).isoformat()


def responsavel(**extra) -> dict:
    dados = {"nome": "Joana Mãe", "telefone": "11 90000-0001", "vinculo": "mae"}
    dados.update(extra)
    return dados


def corpo_paciente(**extra) -> dict:
    dados = {"nome_completo": "Ana Souza", "data_nascimento": ADULTO, "telefone": "11 98888-0000"}
    dados.update(extra)
    return dados


def gravar_paciente(conexao, nome="Ana Souza", nascimento=None, **extra):
    """Grava um paciente direto no banco e faz commit, para a API enxergar."""
    dados = {campo: None for campo in CAMPOS_PACIENTE}
    dados.update(
        nome_completo=nome,
        data_nascimento=nascimento or anos_atras(30),
        telefone="11 98888-0000",
        **extra,
    )
    paciente = RepositorioPaciente(conexao).inserir(dados)
    conexao.commit()
    return paciente


def gravar_responsavel(conexao, paciente, **extra):
    dados = {"nome": "Joana Mãe", "cpf": None, "telefone": "11 90000-0001", "vinculo": "mae",
             "autorizacao_atendimento_em": None}
    dados.update(extra)
    criado = RepositorioResponsavelLegal(conexao).inserir(str(paciente["id"]), dados)
    conexao.commit()
    return criado


def gravar_agendamento(conexao, paciente, psicologo, *, horas: int, status="agendado"):
    """Grava um agendamento direto por SQL: o módulo de agenda só nasce na Etapa 6."""
    inicio = datetime.now(timezone.utc) + timedelta(hours=horas)
    cancelado = status == "cancelado"
    with conexao.cursor() as cursor:
        cursor.execute(
            "INSERT INTO agendamento (paciente_id, psicologo_id, inicio, fim, modalidade, status, "
            "cancelado_em, origem_cancelamento) VALUES (%s, %s, %s, %s, 'presencial', %s, %s, %s)",
            (
                paciente["id"], psicologo["id"], inicio, inicio + timedelta(minutes=50), status,
                datetime.now(timezone.utc) if cancelado else None,
                "profissional" if cancelado else None,
            ),
        )
    conexao.commit()


def paciente_no_banco(conexao, paciente_id):
    linha = RepositorioPaciente(conexao).buscar_por_id(str(paciente_id))
    conexao.commit()
    return linha


def ultimas_acoes(conexao, quantidade: int) -> list[tuple[str, str, str]]:
    return [
        (linha["acao"], linha["entidade"], linha["entidade_id"])
        for linha in auditoria(conexao)[-quantidade:]
    ]


# --------------------------------------------------------------------------
# 1. CPF (D-E5-4)
# --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "entrada, esperado",
    [
        ("529.982.247-25", "52998224725"),
        (" 529 982 247 25 ", "52998224725"),
        ("52998224725", "52998224725"),
        ("529.982.247/25", "529982247/25"),  # outros caracteres ficam, e o CPF é recusado
    ],
)
def test_limpeza_remove_ponto_traco_e_espaco(entrada, esperado):
    assert limpar_cpf(entrada) == esperado


@pytest.mark.parametrize("cpf", [CPF_VALIDO, CPF_VALIDO_2, "39053344705"])
def test_digito_verificador_aceita_cpf_valido(cpf):
    assert digito_verificador_confere(cpf) is True


@pytest.mark.parametrize("cpf", [CPF_DIGITO_ERRADO, "52998224715", "11144477736", "123"])
def test_digito_verificador_recusa_digito_errado(cpf):
    assert digito_verificador_confere(cpf) is False


def test_cpf_com_todos_os_digitos_iguais_e_recusado_quando_a_conferencia_esta_ligada(
    validar_digito,
):
    # Motivo de recusa próprio: esses números passam no cálculo do dígito
    assert digito_verificador_confere("11111111111") is True
    assert todos_digitos_iguais("11111111111") is True

    with pytest.raises(ValueError, match="todos os dígitos são iguais"):
        normalizar_cpf("111.111.111-11")


def test_conferencia_desligada_aceita_onze_digitos_com_digito_errado(cliente, conexao, token):
    assert modulo_config.config.validar_digito_cpf is False

    resposta = cliente.post(
        "/api/pacientes", json=corpo_paciente(cpf=CPF_DIGITO_ERRADO), headers=token
    )

    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["cpf"] == CPF_DIGITO_ERRADO


def test_conferencia_ligada_recusa_digito_errado_com_422(cliente, conexao, token, validar_digito):
    errado = cliente.post(
        "/api/pacientes", json=corpo_paciente(cpf=CPF_DIGITO_ERRADO), headers=token
    )
    iguais = cliente.post(
        "/api/pacientes", json=corpo_paciente(cpf="000.000.000-00"), headers=token
    )
    certo = cliente.post(
        "/api/pacientes", json=corpo_paciente(cpf="529.982.247-25"), headers=token
    )

    assert errado.status_code == 422
    assert errado.json()["detalhe"] == "Este CPF não é válido. Confira os números digitados."
    assert errado.json()["erros"][0]["campo"] == "cpf"
    assert iguais.status_code == 422
    assert "todos os dígitos são iguais" in iguais.json()["detalhe"]
    assert certo.status_code == 201


def test_conferencia_ligada_vale_para_o_responsavel(cliente, conexao, token, validar_digito):
    resposta = cliente.post(
        "/api/pacientes",
        json=corpo_paciente(responsaveis=[responsavel(cpf=CPF_DIGITO_ERRADO)]),
        headers=token,
    )

    assert resposta.status_code == 422
    assert resposta.json()["erros"][0]["campo"] == "responsaveis.0.cpf"


@pytest.mark.parametrize("valor, esperado", [("true", True), ("FALSE", False), ("", False)])
def test_config_le_validar_digito_cpf(valor, esperado):
    assert carregar({"VALIDAR_DIGITO_CPF": valor}).validar_digito_cpf is esperado


def test_config_recusa_valor_invalido_de_validar_digito_cpf():
    with pytest.raises(ValueError, match="VALIDAR_DIGITO_CPF"):
        carregar({"VALIDAR_DIGITO_CPF": "sim"})


# --------------------------------------------------------------------------
# 2. Paciente
# --------------------------------------------------------------------------


def test_cria_paciente_com_o_minimo(cliente, conexao, token):
    resposta = cliente.post("/api/pacientes", json=corpo_paciente(), headers=token)

    assert resposta.status_code == 201, resposta.text
    corpo = resposta.json()
    assert corpo["nome_completo"] == "Ana Souza"
    assert corpo["cpf"] is None
    assert corpo["ativo"] is True
    assert corpo["inativado_em"] is None
    assert corpo["responsaveis"] == []
    assert ultimas_acoes(conexao, 1) == [("criar", "paciente", corpo["id"])]


def test_cria_paciente_com_todos_os_campos(cliente, conexao, token):
    resposta = cliente.post(
        "/api/pacientes",
        json=corpo_paciente(
            nome_social="Aninha",
            cpf="529.982.247-25",
            email="Ana.Souza@Exemplo.com",
            contato_emergencia_nome="Carlos",
            contato_emergencia_telefone="11 97777-0000",
            valor_sessao_acordado="150.50",
        ),
        headers=token,
    )

    assert resposta.status_code == 201, resposta.text
    gravado = paciente_no_banco(conexao, resposta.json()["id"])
    assert gravado["nome_social"] == "Aninha"
    assert gravado["cpf"] == "52998224725"  # só dígitos
    assert gravado["email"] == "ana.souza@exemplo.com"  # minúsculas, garantidas pelo backend
    assert gravado["contato_emergencia_nome"] == "Carlos"
    assert str(gravado["valor_sessao_acordado"]) == "150.50"


def test_texto_opcional_vazio_vira_nulo(cliente, conexao, token):
    resposta = cliente.post(
        "/api/pacientes",
        json=corpo_paciente(
            nome_social="   ", cpf="", email="", contato_emergencia_nome=" ",
            contato_emergencia_telefone="",
        ),
        headers=token,
    )

    assert resposta.status_code == 201, resposta.text
    gravado = paciente_no_banco(conexao, resposta.json()["id"])
    for campo in ("nome_social", "cpf", "email", "contato_emergencia_nome",
                  "contato_emergencia_telefone"):
        assert gravado[campo] is None, campo


def test_cpf_repetido_da_409(cliente, conexao, token):
    gravar_paciente(conexao, cpf=CPF_VALIDO)

    resposta = cliente.post(
        "/api/pacientes", json=corpo_paciente(nome_completo="Outra", cpf="529.982.247-25"),
        headers=token,
    )

    assert resposta.status_code == 409
    assert resposta.json()["detalhe"] == "Este CPF já está cadastrado."


@pytest.mark.parametrize(
    "extra, campo, mensagem",
    [
        ({"cpf": "5299822472"}, "cpf", "O CPF deve ter 11 dígitos."),
        ({"cpf": "529.982.247-2a"}, "cpf", "O CPF deve ter 11 dígitos."),
        ({"nome_completo": "  "}, "nome_completo", "Informe o nome completo."),
        ({"telefone": ""}, "telefone", "Informe o telefone."),
        ({"email": "sem-arroba"}, "email", "Informe um e-mail válido"),
        ({"valor_sessao_acordado": "-1"}, "valor_sessao_acordado", "não pode ser negativo"),
        ({"valor_sessao_acordado": "10.555"}, "valor_sessao_acordado", "2 casas decimais"),
        ({"data_nascimento": "30/02/2000"}, "data_nascimento", "Informe uma data válida."),
    ],
)
def test_dados_invalidos_do_paciente_dao_422(cliente, conexao, token, extra, campo, mensagem):
    resposta = cliente.post("/api/pacientes", json=corpo_paciente(**extra), headers=token)

    assert resposta.status_code == 422
    assert mensagem in resposta.json()["detalhe"]
    assert resposta.json()["erros"][0]["campo"] == campo


def test_data_de_nascimento_no_futuro_da_422(cliente, conexao, token):
    amanha = (hoje() + timedelta(days=1)).isoformat()

    resposta = cliente.post(
        "/api/pacientes", json=corpo_paciente(data_nascimento=amanha), headers=token
    )

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "A data de nascimento não pode estar no futuro."


@pytest.mark.parametrize(
    "contato",
    [{"contato_emergencia_nome": "Carlos"}, {"contato_emergencia_telefone": "11 97777-0000"}],
)
def test_contato_de_emergencia_pela_metade_da_422(cliente, conexao, token, contato):
    resposta = cliente.post("/api/pacientes", json=corpo_paciente(**contato), headers=token)

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == (
        "Informe o nome e o telefone do contato de emergência, ou nenhum dos dois."
    )
    assert resposta.json()["erros"][0]["campo"] == "contato_emergencia_telefone"


def test_altera_paciente_com_controle_otimista(cliente, conexao, token):
    paciente = gravar_paciente(conexao)
    versao_lida = paciente["atualizado_em"].isoformat()
    url = f"/api/pacientes/{paciente['id']}"

    primeira = cliente.patch(
        url, json={"telefone": "11 91111-2222", "email": "ANA@X.COM", "atualizado_em": versao_lida},
        headers=token,
    )
    segunda = cliente.patch(
        url, json={"telefone": "11 93333-4444", "atualizado_em": versao_lida}, headers=token
    )

    assert primeira.status_code == 200, primeira.text
    assert primeira.json()["telefone"] == "11 91111-2222"
    assert primeira.json()["email"] == "ana@x.com"
    assert primeira.json()["nome_completo"] == "Ana Souza"  # campo não enviado fica igual
    assert ultimas_acoes(conexao, 1) == [("editar", "paciente", str(paciente["id"]))]
    assert segunda.status_code == 409
    assert "alterado por outra pessoa" in segunda.json()["detalhe"]


def test_alteracao_que_deixa_contato_de_emergencia_pela_metade_da_422(cliente, conexao, token):
    paciente = gravar_paciente(
        conexao, contato_emergencia_nome="Carlos", contato_emergencia_telefone="11 97777-0000"
    )

    resposta = cliente.patch(
        f"/api/pacientes/{paciente['id']}",
        json={"contato_emergencia_telefone": None,
              "atualizado_em": paciente["atualizado_em"].isoformat()},
        headers=token,
    )

    assert resposta.status_code == 422
    assert "contato de emergência" in resposta.json()["detalhe"]


def test_alteracao_recusa_nulo_em_campo_obrigatorio(cliente, conexao, token):
    paciente = gravar_paciente(conexao)

    resposta = cliente.patch(
        f"/api/pacientes/{paciente['id']}",
        json={"telefone": None, "atualizado_em": paciente["atualizado_em"].isoformat()},
        headers=token,
    )

    assert resposta.status_code == 422
    assert resposta.json()["erros"][0]["campo"] == "telefone"


def test_paciente_inexistente_da_404(cliente, conexao, token):
    url = f"/api/pacientes/{ID_INEXISTENTE}"

    detalhe = cliente.get(url, headers=token)
    alteracao = cliente.patch(url, json={"telefone": "1", "atualizado_em": "2026-01-01T00:00:00Z"},
                              headers=token)
    desativacao = cliente.post(f"{url}/desativar", headers=token)
    responsaveis = cliente.get(f"{url}/responsaveis", headers=token)

    assert [detalhe.status_code, alteracao.status_code, desativacao.status_code,
            responsaveis.status_code] == [404, 404, 404, 404]
    assert detalhe.json()["detalhe"] == "Paciente não encontrado."


def test_rotas_de_paciente_exigem_login(cliente, conexao):
    assert cliente.get("/api/pacientes").status_code == 401
    assert cliente.post("/api/pacientes", json=corpo_paciente()).status_code == 401


def test_detalhe_traz_os_responsaveis(cliente, conexao, token):
    paciente = gravar_paciente(conexao)
    gravar_responsavel(conexao, paciente, nome="Joana", vinculo="curador")

    resposta = cliente.get(f"/api/pacientes/{paciente['id']}", headers=token)

    assert resposta.status_code == 200
    assert [r["nome"] for r in resposta.json()["responsaveis"]] == ["Joana"]


# --------------------------------------------------------------------------
# 3. Menor de idade (D-E5-1)
# --------------------------------------------------------------------------


def test_idade_conta_anos_completos():
    assert idade_em(date(2008, 9, 28), date(2026, 9, 28)) == 18
    assert idade_em(date(2008, 9, 29), date(2026, 9, 28)) == 17
    assert idade_em(date(2008, 2, 29), date(2026, 2, 28)) == 17


def test_criar_menor_sem_responsavel_da_422_e_nao_grava_nada(cliente, conexao, token):
    resposta = cliente.post(
        "/api/pacientes", json=corpo_paciente(data_nascimento=MENOR), headers=token
    )

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == (
        "Paciente menor de 18 anos precisa de pelo menos um responsável legal no cadastro."
    )
    assert RepositorioPaciente(conexao).listar() == []


def test_criar_menor_com_responsaveis_grava_tudo_na_mesma_transacao(cliente, conexao, token):
    resposta = cliente.post(
        "/api/pacientes",
        json=corpo_paciente(
            data_nascimento=MENOR,
            responsaveis=[responsavel(cpf=CPF_VALIDO), responsavel(nome="Pedro Pai", vinculo="pai")],
        ),
        headers=token,
    )

    assert resposta.status_code == 201, resposta.text
    corpo = resposta.json()
    ids = [r["id"] for r in corpo["responsaveis"]]
    assert [r["vinculo"] for r in corpo["responsaveis"]] == ["mae", "pai"]
    assert corpo["responsaveis"][0]["cpf"] == CPF_VALIDO
    assert ultimas_acoes(conexao, 3) == [
        ("criar", "paciente", corpo["id"]),
        ("criar", "responsavel_legal", ids[0]),
        ("criar", "responsavel_legal", ids[1]),
    ]


def test_falha_em_um_responsavel_desfaz_o_paciente(cliente, conexao, token):
    resposta = cliente.post(
        "/api/pacientes",
        json=corpo_paciente(
            data_nascimento=MENOR,
            responsaveis=[responsavel(cpf=CPF_VALIDO), responsavel(nome="Outro", cpf=CPF_VALIDO)],
        ),
        headers=token,
    )

    assert resposta.status_code == 409
    assert RepositorioPaciente(conexao).listar() == []
    conexao.commit()


@pytest.mark.parametrize("com_responsavel", [False, True])
def test_criar_maior_com_ou_sem_responsavel_funciona(cliente, conexao, token, com_responsavel):
    responsaveis = [responsavel(vinculo="curador")] if com_responsavel else []

    resposta = cliente.post(
        "/api/pacientes", json=corpo_paciente(responsaveis=responsaveis), headers=token
    )

    assert resposta.status_code == 201, resposta.text
    assert len(resposta.json()["responsaveis"]) == len(responsaveis)


def test_quem_faz_18_anos_hoje_ja_e_maior(cliente, conexao, token):
    faz_hoje = cliente.post(
        "/api/pacientes", json=corpo_paciente(data_nascimento=anos_atras(18).isoformat()),
        headers=token,
    )
    faz_amanha = cliente.post(
        "/api/pacientes",
        json=corpo_paciente(nome_completo="Bia", data_nascimento=anos_atras(18, dias=1).isoformat()),
        headers=token,
    )

    assert faz_hoje.status_code == 201
    assert faz_amanha.status_code == 422


def test_alterar_data_tornando_menor_sem_responsavel_da_422(cliente, conexao, token):
    paciente = gravar_paciente(conexao)

    resposta = cliente.patch(
        f"/api/pacientes/{paciente['id']}",
        json={"data_nascimento": MENOR, "atualizado_em": paciente["atualizado_em"].isoformat()},
        headers=token,
    )

    assert resposta.status_code == 422
    assert "Cadastre um responsável antes" in resposta.json()["detalhe"]
    assert paciente_no_banco(conexao, paciente["id"])["data_nascimento"] == paciente["data_nascimento"]


def test_alterar_data_tornando_menor_com_responsavel_funciona(cliente, conexao, token):
    paciente = gravar_paciente(conexao)
    gravar_responsavel(conexao, paciente, vinculo="curador")

    resposta = cliente.patch(
        f"/api/pacientes/{paciente['id']}",
        json={"data_nascimento": MENOR, "atualizado_em": paciente["atualizado_em"].isoformat()},
        headers=token,
    )

    assert resposta.status_code == 200, resposta.text


def test_excluir_ultimo_responsavel_de_menor_da_409(cliente, conexao, token):
    menor = gravar_paciente(conexao, nascimento=anos_atras(10))
    unico = gravar_responsavel(conexao, menor)

    resposta = cliente.delete(f"/api/responsaveis/{unico['id']}", headers=token)

    assert resposta.status_code == 409
    assert "único responsável legal" in resposta.json()["detalhe"]
    assert RepositorioResponsavelLegal(conexao).contar_por_paciente(str(menor["id"])) == 1


def test_menor_com_dois_responsaveis_pode_perder_um(cliente, conexao, token):
    menor = gravar_paciente(conexao, nascimento=anos_atras(10))
    mae = gravar_responsavel(conexao, menor)
    gravar_responsavel(conexao, menor, nome="Pedro Pai", vinculo="pai")

    resposta = cliente.delete(f"/api/responsaveis/{mae['id']}", headers=token)

    assert resposta.status_code == 204


def test_excluir_ultimo_responsavel_de_maior_funciona(cliente, conexao, token):
    adulto = gravar_paciente(conexao)
    curador = gravar_responsavel(conexao, adulto, vinculo="curador")

    resposta = cliente.delete(f"/api/responsaveis/{curador['id']}", headers=token)

    assert resposta.status_code == 204


def test_bloqueio_do_paciente_serializa_exclusoes_de_responsavel(
    conexao, url_banco, schema_de_teste
):
    """Duas transações excluindo, cada uma, um dos dois responsáveis de um menor.

    Sem o bloqueio, as duas contariam 2 responsáveis e excluiriam juntas,
    deixando o menor sem nenhum. Com o bloqueio da linha do paciente, a
    segunda espera a primeira. Aqui ela desiste pelo lock_timeout, provando
    que não passou pela contagem enquanto a primeira estava aberta.
    """
    menor = gravar_paciente(conexao, nascimento=anos_atras(10))
    mae = gravar_responsavel(conexao, menor)
    pai = gravar_responsavel(conexao, menor, nome="Pedro Pai", vinculo="pai")
    logado = UsuarioLogado(id=str(criar_usuario(conexao)["id"]), perfil="secretaria")

    # Primeira transação: exclui a mãe e fica aberta, sem commit
    ServicoPaciente(conexao, logado).excluir_responsavel(str(mae["id"]))

    outra = criar_conexao(url_banco, schema_de_teste)
    try:
        outra.execute("SET lock_timeout = '500ms'")
        with pytest.raises(BancoIndisponivel):
            ServicoPaciente(outra, logado).excluir_responsavel(str(pai["id"]))
    finally:
        outra.rollback()
        outra.close()


# --------------------------------------------------------------------------
# 4. Desativação (D-E5-3)
# --------------------------------------------------------------------------


def test_desativa_e_reativa(cliente, conexao, token):
    paciente = gravar_paciente(conexao)
    url = f"/api/pacientes/{paciente['id']}"

    desativado = cliente.post(f"{url}/desativar", headers=token)
    de_novo = cliente.post(f"{url}/desativar", headers=token)
    reativado = cliente.post(f"{url}/reativar", headers=token)
    reativado_de_novo = cliente.post(f"{url}/reativar", headers=token)

    assert desativado.status_code == 200, desativado.text
    assert desativado.json()["ativo"] is False
    assert desativado.json()["inativado_em"] is not None
    assert de_novo.status_code == 409
    assert de_novo.json()["detalhe"] == "Este paciente já está inativo."
    assert reativado.status_code == 200
    assert reativado.json()["ativo"] is True
    assert reativado.json()["inativado_em"] is None
    assert reativado_de_novo.status_code == 409
    assert ultimas_acoes(conexao, 2) == [
        ("editar", "paciente", str(paciente["id"])),
        ("editar", "paciente", str(paciente["id"])),
    ]


@pytest.mark.parametrize(
    "agendamentos, mensagem",
    [
        ([("agendado", 24)], "tem 1 agendamento futuro em aberto"),
        ([("agendado", 24), ("confirmado", 48)], "tem 2 agendamentos futuros em aberto"),
    ],
)
def test_desativar_com_agendamento_futuro_em_aberto_da_409(
    cliente, conexao, token, agendamentos, mensagem
):
    paciente = gravar_paciente(conexao)
    psicologo = criar_usuario(conexao, email="ana@clinica.com", perfil="psicologo", crp="06/1")
    for status, horas in agendamentos:
        gravar_agendamento(conexao, paciente, psicologo, horas=horas, status=status)

    resposta = cliente.post(f"/api/pacientes/{paciente['id']}/desativar", headers=token)

    assert resposta.status_code == 409
    assert mensagem in resposta.json()["detalhe"]
    assert paciente_no_banco(conexao, paciente["id"])["ativo"] is True


def test_agendamento_cancelado_realizado_ou_passado_nao_impede_desativar(cliente, conexao, token):
    paciente = gravar_paciente(conexao)
    psicologo = criar_usuario(conexao, email="ana@clinica.com", perfil="psicologo", crp="06/1")
    gravar_agendamento(conexao, paciente, psicologo, horas=24, status="cancelado")
    gravar_agendamento(conexao, paciente, psicologo, horas=-48, status="realizado")
    gravar_agendamento(conexao, paciente, psicologo, horas=-72, status="falta")
    gravar_agendamento(conexao, paciente, psicologo, horas=-96, status="agendado")  # já passou

    resposta = cliente.post(f"/api/pacientes/{paciente['id']}/desativar", headers=token)

    assert resposta.status_code == 200, resposta.text


# --------------------------------------------------------------------------
# 5. Responsáveis
# --------------------------------------------------------------------------


def test_cria_responsavel(cliente, conexao, token):
    paciente = gravar_paciente(conexao)

    resposta = cliente.post(
        f"/api/pacientes/{paciente['id']}/responsaveis",
        json=responsavel(cpf="111.444.777-35", autorizacao_atendimento_em="2026-09-01"),
        headers=token,
    )

    assert resposta.status_code == 201, resposta.text
    corpo = resposta.json()
    assert corpo["paciente_id"] == str(paciente["id"])
    assert corpo["cpf"] == CPF_VALIDO_2
    assert corpo["autorizacao_atendimento_em"] == "2026-09-01"
    assert ultimas_acoes(conexao, 1) == [("criar", "responsavel_legal", corpo["id"])]


@pytest.mark.parametrize(
    "extra, campo",
    [({"vinculo": "avo"}, "vinculo"), ({"nome": " "}, "nome"), ({"telefone": ""}, "telefone")],
)
def test_responsavel_invalido_da_422(cliente, conexao, token, extra, campo):
    paciente = gravar_paciente(conexao)

    resposta = cliente.post(
        f"/api/pacientes/{paciente['id']}/responsaveis", json=responsavel(**extra), headers=token
    )

    assert resposta.status_code == 422
    assert resposta.json()["erros"][0]["campo"] == campo


def test_mesmo_cpf_duas_vezes_no_mesmo_paciente_da_409(cliente, conexao, token):
    paciente = gravar_paciente(conexao)
    gravar_responsavel(conexao, paciente, cpf=CPF_VALIDO)

    resposta = cliente.post(
        f"/api/pacientes/{paciente['id']}/responsaveis",
        json=responsavel(nome="Outra", cpf="529.982.247-25"),
        headers=token,
    )

    assert resposta.status_code == 409
    assert resposta.json()["detalhe"] == (
        "Já existe um responsável com este CPF cadastrado para o paciente."
    )


def test_mesmo_cpf_em_pacientes_diferentes_e_aceito(cliente, conexao, token):
    irmao = gravar_paciente(conexao, nome="Irmão")
    irma = gravar_paciente(conexao, nome="Irmã")
    gravar_responsavel(conexao, irmao, cpf=CPF_VALIDO)

    resposta = cliente.post(
        f"/api/pacientes/{irma['id']}/responsaveis", json=responsavel(cpf=CPF_VALIDO),
        headers=token,
    )

    assert resposta.status_code == 201


def test_altera_responsavel_com_controle_otimista(cliente, conexao, token):
    paciente = gravar_paciente(conexao)
    mae = gravar_responsavel(conexao, paciente)
    versao_lida = mae["atualizado_em"].isoformat()
    url = f"/api/responsaveis/{mae['id']}"

    primeira = cliente.patch(
        url, json={"telefone": "11 95555-0000", "cpf": "", "atualizado_em": versao_lida},
        headers=token,
    )
    segunda = cliente.patch(url, json={"nome": "Outro", "atualizado_em": versao_lida},
                            headers=token)

    assert primeira.status_code == 200, primeira.text
    assert primeira.json()["telefone"] == "11 95555-0000"
    assert primeira.json()["nome"] == "Joana Mãe"
    assert ultimas_acoes(conexao, 1) == [("editar", "responsavel_legal", str(mae["id"]))]
    assert segunda.status_code == 409
    assert "alterado por outra pessoa" in segunda.json()["detalhe"]


def test_exclui_responsavel_e_grava_auditoria(cliente, conexao, token):
    paciente = gravar_paciente(conexao)
    curador = gravar_responsavel(conexao, paciente, vinculo="curador")
    url = f"/api/responsaveis/{curador['id']}"

    resposta = cliente.delete(url, headers=token)

    assert resposta.status_code == 204
    assert cliente.get(f"/api/pacientes/{paciente['id']}/responsaveis", headers=token).json() == []
    assert ultimas_acoes(conexao, 1) == [("excluir", "responsavel_legal", str(curador["id"]))]
    assert cliente.delete(url, headers=token).status_code == 404


def test_responsavel_inexistente_da_404(cliente, conexao, token):
    url = f"/api/responsaveis/{ID_INEXISTENTE}"

    alteracao = cliente.patch(url, json={"nome": "X", "atualizado_em": "2026-01-01T00:00:00Z"},
                              headers=token)
    exclusao = cliente.delete(url, headers=token)
    criacao = cliente.post(f"/api/pacientes/{ID_INEXISTENTE}/responsaveis", json=responsavel(),
                           headers=token)

    assert [alteracao.status_code, exclusao.status_code, criacao.status_code] == [404, 404, 404]


# --------------------------------------------------------------------------
# 6. Listagem
# --------------------------------------------------------------------------


@pytest.fixture
def varios_pacientes(conexao):
    ana = gravar_paciente(conexao, nome="Ana Souza", cpf=CPF_VALIDO)
    gravar_paciente(conexao, nome="anatole Lima", cpf=CPF_VALIDO_2)
    gravar_paciente(conexao, nome="Mariana Alves")
    gravar_paciente(conexao, nome="Bruno Costa")
    gravar_paciente(conexao, nome="Carla 100% Silva")
    inativo = gravar_paciente(conexao, nome="Beatriz Rocha")
    RepositorioPaciente(conexao).desativar(str(inativo["id"]), inativo["atualizado_em"])
    conexao.commit()
    return ana


def _nomes(resposta) -> list[str]:
    assert resposta.status_code == 200, resposta.text
    return [p["nome_completo"] for p in resposta.json()]


def test_listagem_ordenada_por_nome_ignorando_maiusculas(cliente, conexao, token, varios_pacientes):
    assert _nomes(cliente.get("/api/pacientes", headers=token)) == [
        "Ana Souza", "anatole Lima", "Beatriz Rocha", "Bruno Costa", "Carla 100% Silva",
        "Mariana Alves",
    ]


def test_listagem_filtra_por_ativo(cliente, conexao, token, varios_pacientes):
    inativos = _nomes(cliente.get("/api/pacientes", params={"ativo": False}, headers=token))
    ativos = _nomes(cliente.get("/api/pacientes", params={"ativo": True}, headers=token))

    assert inativos == ["Beatriz Rocha"]
    assert "Beatriz Rocha" not in ativos
    assert len(ativos) == 5


@pytest.mark.parametrize(
    "busca, esperado",
    [
        ("ana", ["Ana Souza", "anatole Lima"]),  # início do nome, sem diferenciar maiúsculas
        ("ANA S", ["Ana Souza"]),
        ("iana", []),  # "Mariana" não começa com "iana"
        ("Ana 2", []),  # tem letra: é busca por nome, e não por CPF
        ("529.982", ["Ana Souza"]),  # início do CPF, com pontuação
        ("111444", ["anatole Lima"]),  # início do CPF, sem pontuação
        ("52998224725", ["Ana Souza"]),  # CPF completo
        ("Carla 100%", ["Carla 100% Silva"]),
        ("%", []),  # % é texto comum, e não curinga
        ("_", []),
        ("  ", ["Ana Souza", "anatole Lima", "Beatriz Rocha", "Bruno Costa", "Carla 100% Silva",
                "Mariana Alves"]),  # busca vazia é ignorada
    ],
)
def test_busca_por_inicio_do_nome_ou_do_cpf(cliente, conexao, token, varios_pacientes, busca,
                                            esperado):
    resposta = cliente.get("/api/pacientes", params={"busca": busca}, headers=token)

    assert _nomes(resposta) == esperado


@pytest.mark.parametrize("busca", ["Juliana", "juliana pereira", "Caio", "caio campos"])
def test_busca_acha_pelo_nome_civil_e_pelo_nome_social(cliente, conexao, token, busca):
    """0.25.0: a busca vale para o nome completo e para o nome social, sempre pelo
    início do texto, também só entre os ativos (a agenda e o assistente)."""
    gravar_paciente(conexao, "Juliana Pereira Campos", nome_social="Caio Campos")
    gravar_paciente(conexao, "Carla Dias")

    for filtro in ({"busca": busca}, {"busca": busca, "ativo": True}):
        resposta = cliente.get("/api/pacientes", params=filtro, headers=token)

        assert _nomes(resposta) == ["Juliana Pereira Campos"]
        assert resposta.json()[0]["nome_social"] == "Caio Campos"


@pytest.mark.parametrize("busca", ["Campos", "Pereira", "aio"])
def test_busca_pelo_nome_social_continua_pelo_inicio_do_texto(cliente, conexao, token, busca):
    gravar_paciente(conexao, "Juliana Pereira Campos", nome_social="Caio Campos")

    assert _nomes(cliente.get("/api/pacientes", params={"busca": busca}, headers=token)) == []


def test_busca_pelo_nome_social_escapa_o_like(cliente, conexao, token):
    gravar_paciente(conexao, "Juliana Pereira Campos", nome_social="Caio Campos")

    assert _nomes(cliente.get("/api/pacientes", params={"busca": "%"}, headers=token)) == []
    assert _nomes(cliente.get("/api/pacientes", params={"busca": "C_io"}, headers=token)) == []
