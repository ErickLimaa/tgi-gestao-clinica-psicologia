"""Testes da Etapa 6: agendamentos e recorrência."""

from __future__ import annotations

import threading
import time as relogio
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import psycopg
import pytest

from app.base.servico import UsuarioLogado
from app.config import config
from app.db import criar_conexao
from app.erros import RegraViolada
from app.modulos.agenda.recorrencia import colisoes_entre_si, gerar_ocorrencias
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.agenda.schemas import AgendamentoCriar
from app.modulos.agenda.servico import (
    MOTIVO_OCUPADO,
    MOTIVO_PASSADO,
    ServicoAgenda,
)
from app.modulos.configuracao.schemas import HorarioAlterar
from app.modulos.configuracao.repositorio import RepositorioHorarioAtendimento
from app.modulos.configuracao.servico import ServicoConfiguracao
from app.modulos.financeiro.repositorio import RepositorioCobranca
from app.modulos.ia.funcoes import Contexto, executar
from app.modulos.pacientes.repositorio import RepositorioPaciente
from app.modulos.pacientes.servico import ServicoPaciente
from app.modulos.usuarios.repositorio import RepositorioUsuario
from tests.test_configuracao import criar_bloco, criar_psicologo
from tests.test_pacientes import gravar_paciente
from tests.test_usuarios import (  # noqa: F401  (cliente é fixture)
    auditoria,
    cliente,
    criar_admin,
    criar_usuario,
    token_de,
)

FUSO = config.fuso
ID_INEXISTENTE = "00000000-0000-0000-0000-000000000000"


# --------------------------------------------------------------------------
# Apoio
# --------------------------------------------------------------------------


def proxima(dia_semana: int) -> date:
    """Data local com esse dia da semana (ISO), entre 7 e 13 dias à frente."""
    base = datetime.now(FUSO).date() + timedelta(days=7)
    return base + timedelta(days=(dia_semana - base.isoweekday()) % 7)


SEGUNDA = proxima(1)
TERCA = proxima(2)


def local(dia: date, hora: str) -> datetime:
    """Data e hora no fuso da clínica."""
    return datetime.combine(dia, time.fromisoformat(hora), tzinfo=FUSO)


def instante(texto: str) -> datetime:
    return datetime.fromisoformat(texto)


def dar_grade(conexao, psicologo):
    """Segunda-feira, das 08:00 às 12:00 e das 14:00 às 18:00."""
    criar_bloco(conexao, psicologo, dia=1, inicio="08:00", fim="12:00")
    criar_bloco(conexao, psicologo, dia=1, inicio="14:00", fim="18:00")


@pytest.fixture
def c(conexao):
    """Cenário comum: duas psicólogas com grade, uma paciente e os demais perfis.

    Ana e Bruno não têm acesso administrativo. Carla é psicóloga com acesso
    administrativo (D-E6-7). A paciente tem valor de sessão acordado, para o
    realizado criar a cobrança sem precisar informar o valor (D-E8-1).
    """
    ana = criar_psicologo(conexao)
    bruno = criar_psicologo(conexao, email="bruno@clinica.com", crp="06/222")
    carla = criar_psicologo(
        conexao, email="carla@clinica.com", crp="06/333", acesso_administrativo=True
    )
    for psicologo in (ana, bruno, carla):
        dar_grade(conexao, psicologo)
    return SimpleNamespace(
        ana=ana,
        bruno=bruno,
        carla=carla,
        secretaria=criar_usuario(conexao, email="maria@clinica.com"),
        admin=criar_admin(conexao, email="admin@clinica.com"),
        paciente=gravar_paciente(conexao, valor_sessao_acordado=Decimal("150.00")),
    )


def corpo(c, inicio: datetime, *, psicologo=None, paciente=None, **extra) -> dict:
    dados = {
        "paciente_id": str((paciente or c.paciente)["id"]),
        "psicologo_id": str((psicologo or c.ana)["id"]),
        "inicio": inicio.isoformat(),
        "modalidade": "presencial",
    }
    dados.update(extra)
    return dados


def agendar(cliente, c, inicio: datetime, *, quem=None, **extra):
    return cliente.post(
        "/api/agendamentos", json=corpo(c, inicio, **extra), headers=token_de(quem or c.secretaria)
    )


def agendar_ok(cliente, c, inicio: datetime, **extra) -> dict:
    resposta = agendar(cliente, c, inicio, **extra)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def gravar(conexao, paciente, psicologo, inicio: datetime, *, minutos=60, status="agendado"):
    """Grava direto por SQL, sem as regras do serviço: serve para criar
    atendimentos no passado e em estado final."""
    cancelado = status == "cancelado"
    with conexao.cursor() as cursor:
        cursor.execute(
            "INSERT INTO agendamento (paciente_id, psicologo_id, inicio, fim, modalidade, status, "
            "cancelado_em, origem_cancelamento) VALUES (%s, %s, %s, %s, 'presencial', %s, %s, %s) "
            "RETURNING id, atualizado_em",
            (
                paciente["id"], psicologo["id"], inicio, inicio + timedelta(minutes=minutos),
                status, datetime.now(timezone.utc) if cancelado else None,
                "profissional" if cancelado else None,
            ),
        )
        linha = cursor.fetchone()
    conexao.commit()
    return {"id": str(linha["id"]), "atualizado_em": linha["atualizado_em"].isoformat()}


def gravar_no_passado(conexao, c, *, horas=2, status="agendado", psicologo=None):
    inicio = datetime.now(timezone.utc) - timedelta(hours=horas)
    return gravar(conexao, c.paciente, psicologo or c.ana, inicio, status=status)


def gravar_prontuario(conexao, c, situacao: str) -> None:
    with conexao.cursor() as cursor:
        cursor.execute(
            "INSERT INTO prontuario (paciente_id, psicologo_responsavel_id, data_abertura, "
            "situacao) VALUES (%s, %s, current_date, %s)",
            (c.paciente["id"], c.ana["id"], situacao),
        )
    conexao.commit()


def desativar_paciente(conexao, paciente):
    RepositorioPaciente(conexao).desativar(str(paciente["id"]), paciente["atualizado_em"])
    conexao.commit()


def agendamentos_do_paciente(conexao, paciente) -> list[dict]:
    with conexao.cursor() as cursor:
        cursor.execute(
            "SELECT inicio, status, grupo_recorrencia_id FROM agendamento "
            "WHERE paciente_id = %s ORDER BY inicio",
            (paciente["id"],),
        )
        linhas = cursor.fetchall()
    conexao.commit()
    return linhas


def acao(cliente, agendamento_id, nome: str, quem, **corpo_json):
    return cliente.post(
        f"/api/agendamentos/{agendamento_id}/{nome}", json=corpo_json or None,
        headers=token_de(quem),
    )


def logado(usuario) -> UsuarioLogado:
    return UsuarioLogado(
        id=str(usuario["id"]),
        perfil=usuario["perfil"],
        acesso_administrativo=usuario["acesso_administrativo"],
        crp=usuario["crp"],
    )


# --------------------------------------------------------------------------
# 1. Recorrência: função pura (V12)
# --------------------------------------------------------------------------

SP = ZoneInfo("America/Sao_Paulo")


def test_semanal_gera_as_datas_com_data_final_inclusiva():
    inicio = datetime(2026, 10, 5, 9, 0, tzinfo=SP)

    ocorrencias = gerar_ocorrencias(
        inicio, inicio + timedelta(hours=1), "semanal", date(2026, 10, 26), SP
    )

    assert [(i.date(), i.time(), f.time()) for i, f in ocorrencias] == [
        (date(2026, 10, 5), time(9), time(10)),
        (date(2026, 10, 12), time(9), time(10)),
        (date(2026, 10, 19), time(9), time(10)),
        (date(2026, 10, 26), time(9), time(10)),
    ]


def test_quinzenal_gera_as_datas_com_data_final_inclusiva():
    inicio = datetime(2026, 10, 5, 9, 0, tzinfo=SP)
    fim = inicio + timedelta(minutes=50)

    ate_dia_19 = gerar_ocorrencias(inicio, fim, "quinzenal", date(2026, 10, 19), SP)
    ate_dia_18 = gerar_ocorrencias(inicio, fim, "quinzenal", date(2026, 10, 18), SP)

    assert [i.date() for i, _ in ate_dia_19] == [date(2026, 10, 5), date(2026, 10, 19)]
    assert [i.date() for i, _ in ate_dia_18] == [date(2026, 10, 5)]


def test_data_final_antes_do_inicio_gera_lista_vazia():
    inicio = datetime(2026, 10, 5, 9, 0, tzinfo=SP)

    assert gerar_ocorrencias(inicio, inicio + timedelta(hours=1), "semanal",
                             date(2026, 10, 4), SP) == []


def test_recorrencia_mantem_o_horario_local_quando_o_fuso_muda():
    """Em Nova York o horário de verão começa em 08/03/2026. A série continua às
    09:00 locais, e por isso o instante em UTC muda uma hora."""
    nova_york = ZoneInfo("America/New_York")
    inicio = datetime(2026, 3, 2, 9, 0, tzinfo=nova_york)

    ocorrencias = gerar_ocorrencias(
        inicio, inicio + timedelta(hours=1), "semanal", date(2026, 3, 16), nova_york
    )

    assert [i.astimezone(nova_york).time() for i, _ in ocorrencias] == [time(9)] * 3
    assert [i.astimezone(timezone.utc).hour for i, _ in ocorrencias] == [14, 13, 13]


def test_ocorrencias_que_se_sobrepoem_entre_si_sao_apontadas():
    """Com a D-E6-1 (início e fim no mesmo dia) e passo de 7 ou 14 dias, uma série
    gerada pela API não consegue colidir consigo mesma. A checagem existe como
    proteção, e é testada aqui direto na função."""
    def as_(hora):
        return datetime(2026, 10, 5, *hora, tzinfo=SP)

    ocorrencias = [
        (as_((9, 0)), as_((10, 0))),
        (as_((10, 30)), as_((11, 0))),
        (as_((9, 30)), as_((10, 30))),
        (as_((11, 0)), as_((12, 0))),  # encostada na anterior: não colide
    ]

    assert colisoes_entre_si(ocorrencias) == {0, 2}


# --------------------------------------------------------------------------
# 2. Criação (D-E6-1 e D-E6-4)
# --------------------------------------------------------------------------


def test_cria_dentro_da_grade_com_fim_pela_configuracao(cliente, conexao, c):
    inicio = local(SEGUNDA, "09:00")

    resposta = agendar(cliente, c, inicio)

    assert resposta.status_code == 201, resposta.text
    criado = resposta.json()
    assert instante(criado["inicio"]) == inicio
    assert instante(criado["fim"]) == inicio + timedelta(minutes=60)
    assert criado["status"] == "agendado"
    assert criado["cancelado_em"] is None
    assert criado["grupo_recorrencia_id"] is None
    assert auditoria(conexao)[-1] == {
        "acao": "criar", "entidade": "agendamento", "entidade_id": criado["id"],
        "usuario_id": str(c.secretaria["id"]),
    }


def test_aceita_o_fim_informado(cliente, c):
    inicio = local(SEGUNDA, "09:00")

    criado = agendar_ok(cliente, c, inicio, fim=local(SEGUNDA, "09:50").isoformat())

    assert instante(criado["fim"]) == local(SEGUNDA, "09:50")


def test_data_sem_fuso_e_lida_no_fuso_da_clinica(cliente, c):
    dados = corpo(c, local(SEGUNDA, "09:00"))
    dados["inicio"] = f"{SEGUNDA.isoformat()}T09:00:00"

    resposta = cliente.post("/api/agendamentos", json=dados, headers=token_de(c.secretaria))

    assert resposta.status_code == 201, resposta.text
    assert instante(resposta.json()["inicio"]) == local(SEGUNDA, "09:00")


@pytest.mark.parametrize(
    "dia, hora_inicio, hora_fim",
    [
        (SEGUNDA, "07:00", None),     # antes do bloco
        (SEGUNDA, "07:30", "08:30"),  # começa antes e termina dentro
        (SEGUNDA, "11:30", None),     # o fim ultrapassa o bloco
        (SEGUNDA, "12:00", None),     # no intervalo entre os blocos
        (SEGUNDA, "18:00", None),     # depois do último bloco
        (TERCA, "09:00", None),       # dia sem grade
    ],
)
def test_recusa_fora_da_grade(cliente, conexao, c, dia, hora_inicio, hora_fim):
    extra = {"fim": local(dia, hora_fim).isoformat()} if hora_fim else {}

    resposta = agendar(cliente, c, local(dia, hora_inicio), **extra)

    assert resposta.status_code == 422, resposta.text
    assert resposta.json()["detalhe"].startswith("Fora da grade de atendimento do psicólogo:")
    assert agendamentos_do_paciente(conexao, c.paciente) == []


def test_mensagem_de_fora_da_grade_diz_o_dia_e_o_horario(cliente, c):
    resposta = agendar(cliente, c, local(TERCA, "09:00"))

    assert resposta.json()["detalhe"] == (
        "Fora da grade de atendimento do psicólogo: "
        f"terça-feira, {TERCA:%d/%m/%Y}, das 09:00 às 10:00."
    )


def test_aceita_encostado_no_inicio_e_no_fim_do_bloco(cliente, c):
    agendar_ok(cliente, c, local(SEGUNDA, "08:00"))
    agendar_ok(cliente, c, local(SEGUNDA, "11:00"))


def test_recusa_atendimento_que_termina_em_outro_dia(cliente, c):
    resposta = agendar(cliente, c, local(SEGUNDA, "17:00"),
                       fim=local(SEGUNDA + timedelta(days=1), "09:00").isoformat())

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "O atendimento precisa começar e terminar no mesmo dia."


def test_recusa_fim_antes_do_inicio(cliente, c):
    resposta = agendar(cliente, c, local(SEGUNDA, "09:00"),
                       fim=local(SEGUNDA, "08:00").isoformat())

    assert resposta.status_code == 422
    assert resposta.json()["erros"][0] == {
        "campo": "fim", "mensagem": "O fim do atendimento deve ser depois do início.",
    }


def test_recusa_inicio_no_passado(cliente, c):
    resposta = agendar(cliente, c, datetime.now(FUSO) - timedelta(hours=1))

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "Não é possível agendar para um horário que já passou."


def test_recusa_paciente_inativo(cliente, conexao, c):
    desativar_paciente(conexao, c.paciente)

    resposta = agendar(cliente, c, local(SEGUNDA, "09:00"))

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == (
        "Este paciente está inativo. Reative o cadastro antes de agendar."
    )


def test_recusa_paciente_inexistente(cliente, c):
    resposta = agendar(cliente, c, local(SEGUNDA, "09:00"),
                       paciente={"id": ID_INEXISTENTE})

    assert resposta.status_code == 404
    assert resposta.json()["detalhe"] == "Paciente não encontrado."


def test_recusa_psicologo_inativo(cliente, conexao, c):
    RepositorioUsuario(conexao).alterar_ativo(str(c.ana["id"]), c.ana["atualizado_em"], False)
    conexao.commit()

    resposta = agendar(cliente, c, local(SEGUNDA, "09:00"))

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == (
        "Este psicólogo está inativo e não pode receber agendamentos."
    )


def test_recusa_usuario_sem_perfil_de_psicologo(cliente, c):
    resposta = agendar(cliente, c, local(SEGUNDA, "09:00"), psicologo=c.secretaria)

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "O usuário escolhido não tem perfil de psicólogo."


def test_psicologo_sem_configuracao_precisa_informar_o_fim(cliente, conexao, c):
    dora = criar_psicologo(conexao, email="dora@clinica.com", crp="06/444",
                           com_configuracao=False)
    dar_grade(conexao, dora)

    sem_fim = agendar(cliente, c, local(SEGUNDA, "09:00"), psicologo=dora)
    com_fim = agendar(cliente, c, local(SEGUNDA, "09:00"), psicologo=dora,
                      fim=local(SEGUNDA, "09:45").isoformat())

    assert sem_fim.status_code == 422
    assert "não tem configuração de atendimento" in sem_fim.json()["detalhe"]
    assert com_fim.status_code == 201, com_fim.text


def test_recusa_modalidade_invalida(cliente, c):
    resposta = agendar(cliente, c, local(SEGUNDA, "09:00"), modalidade="telefone")

    assert resposta.status_code == 422
    assert resposta.json()["erros"][0]["campo"] == "modalidade"


# --------------------------------------------------------------------------
# 3. Sobreposição (garantida pelo EXCLUDE do banco)
# --------------------------------------------------------------------------


def test_horario_sobreposto_da_409(cliente, conexao, c):
    agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    outro = gravar_paciente(conexao, nome="Bia Lima")

    resposta = agendar(cliente, c, local(SEGUNDA, "09:30"), paciente=outro)

    assert resposta.status_code == 409
    assert resposta.json()["detalhe"] == "Este horário já está ocupado na agenda do psicólogo."


def test_horario_encostado_e_aceito(cliente, c):
    agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    agendar_ok(cliente, c, local(SEGUNDA, "10:00"))


def test_mesmo_horario_com_outro_psicologo_e_aceito(cliente, c):
    agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    agendar_ok(cliente, c, local(SEGUNDA, "09:00"), psicologo=c.bruno)


def test_horario_de_um_cancelado_pode_ser_reutilizado(cliente, conexao, c):
    gravar(conexao, c.paciente, c.ana, local(SEGUNDA, "09:00"), status="cancelado")

    agendar_ok(cliente, c, local(SEGUNDA, "09:00"))


def test_horario_de_uma_falta_continua_ocupado(cliente, conexao, c):
    gravar(conexao, c.paciente, c.ana, local(SEGUNDA, "09:00"), status="falta")

    resposta = agendar(cliente, c, local(SEGUNDA, "09:00"))

    assert resposta.status_code == 409


# --------------------------------------------------------------------------
# 4. Série recorrente (V12 e D-E6-2)
# --------------------------------------------------------------------------


def serie(cliente, c, inicio: datetime, data_final: date, *, frequencia="semanal", quem=None,
          **extra):
    dados = corpo(c, inicio, frequencia=frequencia, data_final=data_final.isoformat(), **extra)
    return cliente.post("/api/agendamentos/recorrentes", json=dados,
                        headers=token_de(quem or c.secretaria))


def test_serie_valida_grava_todas_com_o_mesmo_grupo(cliente, conexao, c):
    resposta = serie(cliente, c, local(SEGUNDA, "09:00"), SEGUNDA + timedelta(days=21))

    assert resposta.status_code == 201, resposta.text
    criados = resposta.json()
    assert [instante(a["inicio"]) for a in criados] == [
        local(SEGUNDA + timedelta(days=7 * semana), "09:00") for semana in range(4)
    ]
    grupos = {a["grupo_recorrencia_id"] for a in criados}
    assert len(grupos) == 1 and None not in grupos
    assert [linha["acao"] for linha in auditoria(conexao)] == ["criar"] * 4


def test_serie_quinzenal(cliente, c):
    resposta = serie(cliente, c, local(SEGUNDA, "09:00"), SEGUNDA + timedelta(days=28),
                     frequencia="quinzenal")

    assert resposta.status_code == 201, resposta.text
    assert [instante(a["inicio"]).date() for a in resposta.json()] == [
        SEGUNDA, SEGUNDA + timedelta(days=14), SEGUNDA + timedelta(days=28),
    ]


def test_colisao_no_meio_impede_a_serie_inteira(cliente, conexao, c):
    outro = gravar_paciente(conexao, nome="Bia Lima")
    ocupado = local(SEGUNDA + timedelta(days=14), "09:30")
    gravar(conexao, outro, c.ana, ocupado)

    resposta = serie(cliente, c, local(SEGUNDA, "09:00"), SEGUNDA + timedelta(days=21))

    assert resposta.status_code == 422
    corpo_resposta = resposta.json()
    assert corpo_resposta["detalhe"] == (
        "A série não foi criada: 1 data tem problema. Nenhum agendamento foi gravado."
    )
    assert [(instante(o["inicio"]), o["motivo"]) for o in corpo_resposta["ocorrencias"]] == [
        (local(SEGUNDA + timedelta(days=14), "09:00"), MOTIVO_OCUPADO),
    ]
    assert agendamentos_do_paciente(conexao, c.paciente) == []
    assert auditoria(conexao) == []


def test_serie_encostada_em_agendamento_existente_e_aceita(cliente, conexao, c):
    outro = gravar_paciente(conexao, nome="Bia Lima")
    gravar(conexao, outro, c.ana, local(SEGUNDA + timedelta(days=7), "10:00"))

    resposta = serie(cliente, c, local(SEGUNDA, "09:00"), SEGUNDA + timedelta(days=14))

    assert resposta.status_code == 201, resposta.text


def test_serie_ignora_agendamento_cancelado(cliente, conexao, c):
    gravar(conexao, c.paciente, c.ana, local(SEGUNDA + timedelta(days=7), "09:00"),
           status="cancelado")

    resposta = serie(cliente, c, local(SEGUNDA, "09:00"), SEGUNDA + timedelta(days=14))

    assert resposta.status_code == 201, resposta.text


def test_serie_fora_da_grade_lista_todas_as_datas(cliente, conexao, c):
    resposta = serie(cliente, c, local(SEGUNDA, "07:00"), SEGUNDA + timedelta(days=7))

    assert resposta.status_code == 422
    corpo_resposta = resposta.json()
    assert corpo_resposta["detalhe"].startswith("A série não foi criada: 2 datas têm problema.")
    assert [o["motivo"] for o in corpo_resposta["ocorrencias"]] == [
        f"Fora da grade de atendimento do psicólogo: segunda-feira, {dia:%d/%m/%Y}, "
        "das 07:00 às 08:00."
        for dia in (SEGUNDA, SEGUNDA + timedelta(days=7))
    ]
    assert agendamentos_do_paciente(conexao, c.paciente) == []


def test_serie_com_data_no_passado_e_recusada(cliente, conexao, c):
    # Entre 1 e 7 dias atrás, qualquer que seja o dia em que o teste roda
    segunda_passada = SEGUNDA - timedelta(days=14)

    resposta = serie(cliente, c, local(segunda_passada, "09:00"), segunda_passada)

    assert resposta.status_code == 422
    ocorrencias = resposta.json()["ocorrencias"]
    assert [(instante(o["inicio"]).date(), o["motivo"]) for o in ocorrencias] == [
        (segunda_passada, MOTIVO_PASSADO),
    ]
    assert agendamentos_do_paciente(conexao, c.paciente) == []


def test_serie_junta_os_motivos_de_uma_mesma_data(cliente, conexao, c):
    outro = gravar_paciente(conexao, nome="Bia Lima")
    gravar(conexao, outro, c.ana, local(SEGUNDA, "11:00"))

    resposta = serie(cliente, c, local(SEGUNDA, "11:30"), SEGUNDA)

    assert resposta.status_code == 422
    motivo = resposta.json()["ocorrencias"][0]["motivo"]
    assert motivo.startswith("Fora da grade de atendimento do psicólogo:")
    assert motivo.endswith(MOTIVO_OCUPADO)


def test_serie_com_data_final_antes_do_inicio_e_recusada(cliente, c):
    resposta = serie(cliente, c, local(SEGUNDA, "09:00"), SEGUNDA - timedelta(days=1))

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == (
        "A data final deve ser igual ou posterior à data do primeiro atendimento."
    )


def test_serie_para_paciente_inativo_e_recusada(cliente, conexao, c):
    desativar_paciente(conexao, c.paciente)

    resposta = serie(cliente, c, local(SEGUNDA, "09:00"), SEGUNDA + timedelta(days=7))

    assert resposta.status_code == 422


def test_frequencia_invalida_e_recusada(cliente, c):
    resposta = serie(cliente, c, local(SEGUNDA, "09:00"), SEGUNDA, frequencia="mensal")

    assert resposta.status_code == 422
    assert resposta.json()["erros"][0]["campo"] == "frequencia"


# --------------------------------------------------------------------------
# 5. Transições de status (V8, V2 e V4)
# --------------------------------------------------------------------------


def test_confirma(cliente, conexao, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = acao(cliente, criado["id"], "confirmar", c.secretaria)
    de_novo = acao(cliente, criado["id"], "confirmar", c.secretaria)

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["status"] == "confirmado"
    assert de_novo.status_code == 409
    assert de_novo.json()["detalhe"] == "Este agendamento já está confirmado."
    assert auditoria(conexao)[-1] == {
        "acao": "editar", "entidade": "agendamento", "entidade_id": criado["id"],
        "usuario_id": str(c.secretaria["id"]),
    }


@pytest.mark.parametrize("origem, quem", [("profissional", "secretaria"), ("paciente", "ana")])
def test_cancela_gravando_data_e_origem(cliente, conexao, c, origem, quem):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    decisao = {"cobrar": False} if origem == "paciente" else {}
    resposta = acao(cliente, criado["id"], "cancelar", getattr(c, quem), origem=origem, **decisao)

    assert resposta.status_code == 200, resposta.text
    cancelado = resposta.json()
    assert cancelado["status"] == "cancelado"
    assert cancelado["origem_cancelamento"] == origem
    assert cancelado["cancelado_em"] is not None
    assert auditoria(conexao)[-1]["acao"] == "editar"


def test_cancelar_exige_origem_valida(cliente, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    sem_origem = acao(cliente, criado["id"], "cancelar", c.secretaria)
    invalida = acao(cliente, criado["id"], "cancelar", c.secretaria, origem="clinica")

    assert sem_origem.status_code == 422
    assert invalida.status_code == 422


@pytest.mark.parametrize("marcacao, status", [("realizado", "realizado"), ("falta", "falta")])
def test_marca_realizado_e_falta_depois_do_inicio(cliente, conexao, c, marcacao, status):
    passado = gravar_no_passado(conexao, c)
    decisao = {"cobrar": False} if marcacao == "falta" else {}

    resposta = acao(cliente, passado["id"], marcacao, c.ana, **decisao)

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["status"] == status
    # Desde a Etapa 8, o realizado grava depois a criação da cobrança
    assert {
        "acao": "editar", "entidade": "agendamento", "entidade_id": passado["id"],
        "usuario_id": str(c.ana["id"]),
    } in auditoria(conexao)[-2:]


def test_confirmado_tambem_pode_ser_realizado(cliente, conexao, c):
    passado = gravar_no_passado(conexao, c, status="confirmado")

    resposta = acao(cliente, passado["id"], "realizado", c.ana)

    assert resposta.status_code == 200, resposta.text


@pytest.mark.parametrize("marcacao", ["realizado", "falta"])
def test_recusa_realizado_e_falta_antes_do_inicio(cliente, c, marcacao):
    futuro = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    decisao = {"cobrar": False} if marcacao == "falta" else {}

    resposta = acao(cliente, futuro["id"], marcacao, c.ana, **decisao)

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == (
        f"Só é possível marcar {marcacao} depois do horário de início do atendimento."
    )


@pytest.mark.parametrize("status", ["realizado", "falta", "cancelado"])
def test_recusa_qualquer_mudanca_a_partir_de_estado_final(cliente, conexao, c, status):
    final = gravar_no_passado(conexao, c, status=status)
    identificador = final["id"]

    tentativas = [
        acao(cliente, identificador, "confirmar", c.ana),
        acao(cliente, identificador, "cancelar", c.ana, origem="profissional"),
        acao(cliente, identificador, "cancelar", c.ana, origem="paciente", cobrar=False),
        acao(cliente, identificador, "realizado", c.ana),
        acao(cliente, identificador, "falta", c.ana, cobrar=False),
        cliente.patch(f"/api/agendamentos/{identificador}",
                      json={"modalidade": "online", "atualizado_em": final["atualizado_em"]},
                      headers=token_de(c.ana)),
    ]

    assert [t.status_code for t in tentativas] == [409] * 6
    assert "não pode mais ser alterado" in tentativas[0].json()["detalhe"]


def test_realizado_com_prontuario_encerrado_da_422(cliente, conexao, c):
    gravar_prontuario(conexao, c, "encerrado")
    passado = gravar_no_passado(conexao, c)

    resposta = acao(cliente, passado["id"], "realizado", c.ana)

    assert resposta.status_code == 422
    assert "prontuário deste paciente está encerrado" in resposta.json()["detalhe"]


def test_realizado_com_prontuario_em_acompanhamento_funciona(cliente, conexao, c):
    gravar_prontuario(conexao, c, "em_acompanhamento")
    passado = gravar_no_passado(conexao, c)

    resposta = acao(cliente, passado["id"], "realizado", c.ana)

    assert resposta.status_code == 200, resposta.text


def test_falta_com_prontuario_encerrado_e_permitida(cliente, conexao, c):
    """A V4 trata só do realizado."""
    gravar_prontuario(conexao, c, "encerrado")
    passado = gravar_no_passado(conexao, c)

    resposta = acao(cliente, passado["id"], "falta", c.ana, cobrar=False)

    assert resposta.status_code == 200, resposta.text


def test_transicao_de_agendamento_inexistente_da_404(cliente, c):
    resposta = acao(cliente, ID_INEXISTENTE, "confirmar", c.secretaria)

    assert resposta.status_code == 404
    assert resposta.json()["detalhe"] == "Agendamento não encontrado."


# --------------------------------------------------------------------------
# 6. Permissões (V2, D-E6-5 e D-E6-7)
# --------------------------------------------------------------------------

# Quem gerencia qualquer agenda: secretária, administrador e psicóloga com
# acesso administrativo (Carla), sempre agindo na agenda da Ana.
GESTORES = ["secretaria", "admin", "carla"]


@pytest.mark.parametrize("gestor", GESTORES)
def test_gestor_cria_edita_confirma_e_cancela_na_agenda_de_qualquer_psicologo(
    cliente, c, gestor
):
    quem = getattr(c, gestor)
    criado = agendar(cliente, c, local(SEGUNDA, "09:00"), quem=quem)
    assert criado.status_code == 201, criado.text
    identificador = criado.json()["id"]

    editado = cliente.patch(
        f"/api/agendamentos/{identificador}",
        json={"modalidade": "online", "atualizado_em": criado.json()["atualizado_em"]},
        headers=token_de(quem),
    )
    confirmado = acao(cliente, identificador, "confirmar", quem)
    cancelado = acao(cliente, identificador, "cancelar", quem, origem="profissional")

    assert editado.status_code == 200, editado.text
    assert confirmado.status_code == 200, confirmado.text
    assert cancelado.status_code == 200, cancelado.text


@pytest.mark.parametrize("gestor", GESTORES)
def test_gestor_troca_o_psicologo(cliente, c, gestor):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = cliente.patch(
        f"/api/agendamentos/{criado['id']}",
        json={"psicologo_id": str(c.bruno["id"]), "atualizado_em": criado["atualizado_em"]},
        headers=token_de(getattr(c, gestor)),
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["psicologo_id"] == str(c.bruno["id"])


@pytest.mark.parametrize("gestor", GESTORES)
def test_gestor_nao_toma_decisao_clinica_no_atendimento_de_outro(cliente, conexao, c, gestor):
    """V2: realizado, falta e cancelamento pelo paciente são do psicólogo do atendimento.
    O acesso administrativo não dá poder clínico (D-E6-7)."""
    passado = gravar_no_passado(conexao, c)
    quem = getattr(c, gestor)

    tentativas = [
        acao(cliente, passado["id"], "realizado", quem),
        acao(cliente, passado["id"], "falta", quem, cobrar=False),
        acao(cliente, passado["id"], "cancelar", quem, origem="paciente", cobrar=False),
    ]

    assert [t.status_code for t in tentativas] == [403] * 3
    assert tentativas[0].json()["detalhe"] == (
        "Só o psicólogo do atendimento pode marcar realizado, falta ou cancelamento pelo paciente."
    )


def test_psicologa_com_acesso_administrativo_decide_no_proprio_atendimento(
    cliente, conexao, c
):
    passado = gravar_no_passado(conexao, c, psicologo=c.carla)

    resposta = acao(cliente, passado["id"], "realizado", c.carla)

    assert resposta.status_code == 200, resposta.text


def test_psicologo_cria_e_confirma_na_propria_agenda(cliente, c):
    criado = agendar(cliente, c, local(SEGUNDA, "09:00"), quem=c.ana)
    assert criado.status_code == 201, criado.text

    resposta = acao(cliente, criado.json()["id"], "confirmar", c.ana)

    assert resposta.status_code == 200


def test_psicologo_nao_mexe_na_agenda_de_outro(cliente, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    identificador = criado["id"]

    tentativas = [
        agendar(cliente, c, local(SEGUNDA, "10:00"), quem=c.bruno),
        cliente.patch(f"/api/agendamentos/{identificador}",
                      json={"modalidade": "online", "atualizado_em": criado["atualizado_em"]},
                      headers=token_de(c.bruno)),
        acao(cliente, identificador, "confirmar", c.bruno),
        acao(cliente, identificador, "cancelar", c.bruno, origem="profissional"),
        acao(cliente, identificador, "cancelar", c.bruno, origem="paciente", cobrar=False),
    ]

    assert [t.status_code for t in tentativas] == [403] * 5
    assert tentativas[0].json()["detalhe"] == "Você só pode mexer na sua própria agenda."


def test_psicologo_sem_acesso_administrativo_nao_troca_o_psicologo(cliente, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = cliente.patch(
        f"/api/agendamentos/{criado['id']}",
        json={"psicologo_id": str(c.bruno["id"]), "atualizado_em": criado["atualizado_em"]},
        headers=token_de(c.ana),
    )

    assert resposta.status_code == 403
    assert "pode trocar o psicólogo" in resposta.json()["detalhe"]


def test_qualquer_autenticado_le(cliente, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    for quem in (c.bruno, c.secretaria, c.admin):
        lista = cliente.get("/api/agendamentos", headers=token_de(quem))
        detalhe = cliente.get(f"/api/agendamentos/{criado['id']}", headers=token_de(quem))
        assert lista.status_code == 200
        assert [a["id"] for a in lista.json()] == [criado["id"]]
        assert detalhe.status_code == 200
        assert detalhe.json()["id"] == criado["id"]


def test_sem_login_nao_le(cliente, c):
    assert cliente.get("/api/agendamentos").status_code == 401


def test_detalhe_de_agendamento_inexistente_da_404(cliente, c):
    resposta = cliente.get(f"/api/agendamentos/{ID_INEXISTENTE}", headers=token_de(c.secretaria))

    assert resposta.status_code == 404


# --------------------------------------------------------------------------
# 7. Edição
# --------------------------------------------------------------------------


def editar(cliente, agendamento, quem, **campos):
    campos.setdefault("atualizado_em", agendamento["atualizado_em"])
    return cliente.patch(f"/api/agendamentos/{agendamento['id']}", json=campos,
                         headers=token_de(quem))


def test_remarca_mantendo_a_duracao(cliente, conexao, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"), fim=local(SEGUNDA, "09:50").isoformat())

    resposta = editar(cliente, criado, c.secretaria, inicio=local(SEGUNDA, "15:00").isoformat())

    assert resposta.status_code == 200, resposta.text
    assert instante(resposta.json()["inicio"]) == local(SEGUNDA, "15:00")
    assert instante(resposta.json()["fim"]) == local(SEGUNDA, "15:50")
    assert auditoria(conexao)[-1] == {
        "acao": "editar", "entidade": "agendamento", "entidade_id": criado["id"],
        "usuario_id": str(c.secretaria["id"]),
    }


def test_edicao_revalida_a_grade(cliente, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = editar(cliente, criado, c.secretaria, inicio=local(SEGUNDA, "12:30").isoformat())

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"].startswith("Fora da grade")


def test_edicao_revalida_a_grade_ao_trocar_de_psicologo(cliente, conexao, c):
    dora = criar_psicologo(conexao, email="dora@clinica.com", crp="06/444")
    criar_bloco(conexao, dora, dia=2, inicio="08:00", fim="12:00")
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = editar(cliente, criado, c.secretaria, psicologo_id=str(dora["id"]))

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"].startswith("Fora da grade")


def test_edicao_esbarra_na_sobreposicao(cliente, conexao, c):
    outro = gravar_paciente(conexao, nome="Bia Lima")
    agendar_ok(cliente, c, local(SEGUNDA, "10:00"), paciente=outro)
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = editar(cliente, criado, c.secretaria, inicio=local(SEGUNDA, "09:30").isoformat())

    assert resposta.status_code == 409
    assert resposta.json()["detalhe"] == "Este horário já está ocupado na agenda do psicólogo."


def test_edicao_nao_remarca_para_o_passado(cliente, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    ontem = datetime.now(FUSO) - timedelta(days=1)

    resposta = editar(cliente, criado, c.secretaria, inicio=ontem.isoformat())

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "Não é possível agendar para um horário que já passou."


def test_edicao_recusa_paciente_inativo(cliente, conexao, c):
    inativo = gravar_paciente(conexao, nome="Bia Lima")
    desativar_paciente(conexao, inativo)
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = editar(cliente, criado, c.secretaria, paciente_id=str(inativo["id"]))

    assert resposta.status_code == 422


def test_edicao_recusa_fim_antes_do_inicio(cliente, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = editar(cliente, criado, c.secretaria, fim=local(SEGUNDA, "08:30").isoformat())

    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "O fim do atendimento deve ser depois do início."


def test_edicao_so_da_modalidade_nao_exige_grade(cliente, conexao, c):
    """Um bloco da grade pode ser excluído depois do agendamento (D-E4-3). Mudar só a
    modalidade não revalida a grade."""
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    with conexao.cursor() as cursor:
        cursor.execute("DELETE FROM horario_atendimento WHERE psicologo_id = %s", (c.ana["id"],))
    conexao.commit()

    resposta = editar(cliente, criado, c.secretaria, modalidade="online")

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["modalidade"] == "online"


def test_edicao_com_atualizado_em_desatualizado_da_409(cliente, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    editar(cliente, criado, c.secretaria, modalidade="online")

    resposta = editar(cliente, criado, c.secretaria, modalidade="presencial")

    assert resposta.status_code == 409
    assert "alterado por outra pessoa" in resposta.json()["detalhe"]


def test_edicao_nao_aceita_campo_vazio(cliente, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = editar(cliente, criado, c.secretaria, inicio=None)

    assert resposta.status_code == 422
    assert resposta.json()["erros"][0]["campo"] == "inicio"


# --------------------------------------------------------------------------
# 8. Listagem (D-E6-8)
# --------------------------------------------------------------------------


def test_listagem_filtra_e_ordena(cliente, conexao, c):
    bia = gravar_paciente(conexao, nome="Bia Lima")
    dez = agendar_ok(cliente, c, local(SEGUNDA, "10:00"))
    nove = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    do_bruno = agendar_ok(cliente, c, local(SEGUNDA, "09:00"), psicologo=c.bruno, paciente=bia)
    acao(cliente, do_bruno["id"], "cancelar", c.secretaria, origem="profissional")

    def ids(**filtros):
        resposta = cliente.get("/api/agendamentos", params=filtros, headers=token_de(c.ana))
        assert resposta.status_code == 200, resposta.text
        return [a["id"] for a in resposta.json()]

    dia = SEGUNDA.isoformat()
    # Ordem por início; os dois das 09:00 empatam e desempatam pelo id
    todos = ids()
    assert set(todos[:2]) == {nove["id"], do_bruno["id"]} and todos[2] == dez["id"]
    assert ids(psicologo_id=str(c.ana["id"])) == [nove["id"], dez["id"]]
    assert ids(paciente_id=str(bia["id"])) == [do_bruno["id"]]
    assert ids(status="cancelado") == [do_bruno["id"]]
    # Semiaberto: inicio >= de e inicio < ate, com data e hora locais
    assert ids(psicologo_id=str(c.ana["id"]), de=f"{dia}T10:00:00") == [dez["id"]]
    assert ids(psicologo_id=str(c.ana["id"]), ate=f"{dia}T10:00:00") == [nove["id"]]
    assert ids(de=f"{dia}T00:00:00", ate=f"{dia}T09:00:00") == []


def test_listagem_traz_o_nome_do_paciente_e_as_outras_respostas_nao(cliente, conexao, c):
    """DF3-6: o nome do paciente vem só na listagem, para a tela da agenda."""
    alex = gravar_paciente(conexao, nome="Alexandre Lima", nome_social="Alex Lima")
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    do_alex = agendar_ok(cliente, c, local(SEGUNDA, "10:00"), paciente=alex)

    lista = cliente.get(
        "/api/agendamentos", params={"psicologo_id": str(c.ana["id"])}, headers=token_de(c.secretaria)
    ).json()
    assert [(a["id"], a["paciente_nome_completo"], a["paciente_nome_social"]) for a in lista] == [
        (criado["id"], c.paciente["nome_completo"], None),
        (do_alex["id"], "Alexandre Lima", "Alex Lima"),
    ]

    # Criar, ler e mudar de status continuam sem nome de paciente
    lido = cliente.get(f"/api/agendamentos/{criado['id']}", headers=token_de(c.secretaria)).json()
    confirmado = acao(cliente, criado["id"], "confirmar", c.secretaria).json()
    for resposta in (criado, lido, confirmado):
        assert "paciente_nome_completo" not in resposta
        assert "paciente_nome_social" not in resposta


def test_listagem_recusa_status_invalido(cliente, c):
    resposta = cliente.get("/api/agendamentos", params={"status": "perdido"},
                           headers=token_de(c.ana))

    assert resposta.status_code == 422


# --------------------------------------------------------------------------
# 9. Integração com a Etapa 5
# --------------------------------------------------------------------------


def test_desativar_paciente_com_agendamento_criado_pela_agenda_da_409(cliente, c):
    agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = cliente.post(f"/api/pacientes/{c.paciente['id']}/desativar",
                            headers=token_de(c.secretaria))

    assert resposta.status_code == 409
    assert "tem 1 agendamento futuro em aberto" in resposta.json()["detalhe"]


# --------------------------------------------------------------------------
# 10. Concorrência
# --------------------------------------------------------------------------


def _esperar_bloqueio(url_banco: str, pid: int, thread: threading.Thread) -> None:
    """Espera a outra conexão ficar parada à espera de um bloqueio."""
    with psycopg.connect(url_banco, autocommit=True) as observador:
        limite = relogio.monotonic() + 10
        while thread.is_alive() and relogio.monotonic() < limite:
            linha = observador.execute(
                "SELECT wait_event_type FROM pg_stat_activity WHERE pid = %s", (pid,)
            ).fetchone()
            if linha and linha[0] == "Lock":
                return
            relogio.sleep(0.02)
    raise AssertionError("A outra transação não ficou esperando o bloqueio.")


def criar_em_paralelo(url_banco, schema_de_teste, conexao, quem, dados: AgendamentoCriar):
    """Cria o agendamento numa segunda conexão, enquanto a primeira segura o bloqueio.

    Quando a segunda fica parada esperando, a primeira faz commit. Devolve o
    erro da segunda, ou None se ela criou o agendamento.
    """
    segunda = criar_conexao(url_banco, schema_de_teste)
    resultado = {}

    def criar():
        try:
            ServicoAgenda(segunda, logado(quem)).criar(dados)
            segunda.commit()
            resultado["erro"] = None
        except Exception as erro:  # noqa: BLE001  (o teste confere qual foi)
            segunda.rollback()
            resultado["erro"] = erro

    try:
        thread = threading.Thread(target=criar)
        thread.start()
        _esperar_bloqueio(url_banco, segunda.info.backend_pid, thread)
        conexao.commit()
        thread.join(timeout=10)
        return resultado["erro"]
    finally:
        segunda.close()


def test_desativacao_e_agendamento_simultaneos_nao_deixam_agendamento_para_inativo(
    conexao, url_banco, schema_de_teste, c
):
    """A desativação bloqueia o paciente com FOR UPDATE e conta 0 agendamentos.
    O agendamento, em paralelo, espera no FOR SHARE e depois vê o paciente inativo.

    Sem o FOR SHARE, o agendamento leria o paciente ainda ativo, esperaria só na
    chave estrangeira do INSERT e seria gravado para um paciente inativo.
    """
    ServicoPaciente(conexao, logado(c.secretaria)).desativar(str(c.paciente["id"]))
    dados = AgendamentoCriar(
        paciente_id=c.paciente["id"], psicologo_id=c.ana["id"],
        inicio=local(SEGUNDA, "09:00"), modalidade="presencial",
    )

    erro = criar_em_paralelo(url_banco, schema_de_teste, conexao, c.secretaria, dados)

    assert isinstance(erro, RegraViolada), erro
    assert erro.mensagem == "Este paciente está inativo. Reative o cadastro antes de agendar."
    assert agendamentos_do_paciente(conexao, c.paciente) == []


def test_mudanca_na_grade_e_agendamento_simultaneos_respeitam_a_grade_nova(
    conexao, url_banco, schema_de_teste, c
):
    """A alteração do bloco bloqueia o psicólogo com FOR UPDATE e tira a segunda-feira
    da grade. O agendamento, em paralelo, espera no FOR SHARE e depois lê a grade nova.

    Sem o FOR SHARE, o agendamento leria a grade antiga, esperaria só na chave
    estrangeira do INSERT e seria gravado fora da grade.
    """
    dora = criar_psicologo(conexao, email="dora@clinica.com", crp="06/444")
    bloco = criar_bloco(conexao, dora, dia=1, inicio="08:00", fim="12:00")
    ServicoConfiguracao(conexao, logado(c.admin)).alterar_horario(
        str(bloco["id"]), HorarioAlterar(dia_semana=2, atualizado_em=bloco["atualizado_em"])
    )
    dados = AgendamentoCriar(
        paciente_id=c.paciente["id"], psicologo_id=dora["id"],
        inicio=local(SEGUNDA, "09:00"), modalidade="presencial",
    )

    erro = criar_em_paralelo(url_banco, schema_de_teste, conexao, c.secretaria, dados)

    assert isinstance(erro, RegraViolada), erro
    assert erro.mensagem.startswith("Fora da grade")
    assert agendamentos_do_paciente(conexao, c.paciente) == []


# --------------------------------------------------------------------------
# 11. Horários livres para a tela (F3.1)
# --------------------------------------------------------------------------


def livres(cliente, psicologo, dia: date, quem):
    return cliente.get(
        f"/api/usuarios/{psicologo['id']}/horarios-livres",
        params={"data": dia.isoformat()},
        headers=token_de(quem),
    )


def livres_ok(cliente, psicologo, dia: date, quem) -> list[tuple[datetime, datetime]]:
    resposta = livres(cliente, psicologo, dia, quem)
    assert resposta.status_code == 200, resposta.text
    return [(instante(item["inicio"]), instante(item["fim"])) for item in resposta.json()]


def test_horarios_livres_descontam_os_agendamentos_e_vem_no_fuso_da_clinica(cliente, c):
    agendar_ok(cliente, c, local(SEGUNDA, "09:00"))

    resposta = livres(cliente, c.ana, SEGUNDA, c.secretaria)

    assert resposta.status_code == 200, resposta.text
    dia = SEGUNDA.isoformat()
    # A duração da configuração é 60 minutos; os dois blocos não se juntam.
    assert resposta.json() == [
        {"inicio": f"{dia}T08:00:00-03:00", "fim": f"{dia}T09:00:00-03:00"},
        {"inicio": f"{dia}T10:00:00-03:00", "fim": f"{dia}T12:00:00-03:00"},
        {"inicio": f"{dia}T14:00:00-03:00", "fim": f"{dia}T18:00:00-03:00"},
    ]


def test_horarios_livres_da_rota_e_do_assistente_sao_os_mesmos(cliente, conexao, c):
    """A tela e o assistente usam o mesmo cálculo e devem dar a mesma resposta."""
    agendar_ok(cliente, c, local(SEGUNDA, "09:00"))
    agendar_ok(cliente, c, local(SEGUNDA, "15:30"), fim=local(SEGUNDA, "16:10").isoformat())
    gravar(conexao, c.paciente, c.ana, local(SEGUNDA, "11:00"), status="falta")

    da_rota = livres_ok(cliente, c.ana, SEGUNDA, c.secretaria)

    contexto = Contexto(
        psicologo_id=str(c.ana["id"]), mencoes={}, agora=datetime.now(timezone.utc), fuso=FUSO,
        agendamentos=RepositorioAgendamento(conexao), cobrancas=RepositorioCobranca(conexao),
        horarios=RepositorioHorarioAtendimento(conexao), pacientes=RepositorioPaciente(conexao),
    )
    periodo = f'{{"de": "{SEGUNDA.isoformat()}", "ate": "{SEGUNDA.isoformat()}"}}'
    do_assistente = executar("horarios_livres", periodo, contexto).para_tela["horarios"]
    conexao.rollback()

    assert da_rota == [(instante(item["inicio"]), instante(item["fim"])) for item in do_assistente]
    assert len(da_rota) == 4


def test_cancelado_libera_o_horario_e_falta_ocupa(cliente, conexao, c):
    gravar(conexao, c.paciente, c.ana, local(SEGUNDA, "08:00"), status="cancelado")
    gravar(conexao, c.paciente, c.ana, local(SEGUNDA, "10:00"), status="falta")

    intervalos = livres_ok(cliente, c.ana, SEGUNDA, c.secretaria)

    assert intervalos[:2] == [
        (local(SEGUNDA, "08:00"), local(SEGUNDA, "10:00")),
        (local(SEGUNDA, "11:00"), local(SEGUNDA, "12:00")),
    ]


def test_o_que_ja_passou_nao_aparece(cliente, conexao, c):
    hoje = datetime.now(FUSO).date()
    psicologa = criar_psicologo(conexao, email="dora@clinica.com", crp="06/444")
    criar_bloco(conexao, psicologa, dia=hoje.isoweekday(), inicio="00:00", fim="23:59")

    agora = datetime.now(timezone.utc)
    intervalos = livres_ok(cliente, psicologa, hoje, c.secretaria)

    assert all(inicio >= agora - timedelta(minutes=1) and fim > agora for inicio, fim in intervalos)
    assert len(intervalos) <= 1


def test_dia_sem_grade_volta_vazio(cliente, c):
    assert livres_ok(cliente, c.ana, TERCA, c.secretaria) == []


def test_horarios_livres_nao_tem_dado_de_paciente(cliente, conexao, c):
    alex = gravar_paciente(conexao, nome="Alexandre Lima", nome_social="Alex Lima")
    agendar_ok(cliente, c, local(SEGUNDA, "09:00"), paciente=alex)

    resposta = livres(cliente, c.ana, SEGUNDA, c.secretaria)

    assert resposta.status_code == 200
    assert {chave for item in resposta.json() for chave in item} == {"inicio", "fim"}
    for texto in ("Alexandre", "Alex Lima", str(alex["id"]), "paciente"):
        assert texto not in resposta.text


@pytest.mark.parametrize("quem", ["secretaria", "admin", "bruno", "ana"])
def test_horarios_livres_servem_a_qualquer_perfil(cliente, c, quem):
    resposta = livres(cliente, c.ana, SEGUNDA, getattr(c, quem))
    assert resposta.status_code == 200, resposta.text
    assert len(resposta.json()) == 2


def test_horarios_livres_exigem_login(cliente, c):
    resposta = cliente.get(
        f"/api/usuarios/{c.ana['id']}/horarios-livres", params={"data": SEGUNDA.isoformat()}
    )
    assert resposta.status_code == 401


def test_horarios_livres_de_psicologo_inexistente_da_404(cliente, c):
    resposta = livres(cliente, {"id": ID_INEXISTENTE}, SEGUNDA, c.secretaria)
    assert resposta.status_code == 404
    assert resposta.json() == {"detalhe": "Usuário não encontrado."}


def test_horarios_livres_de_quem_nao_e_psicologo_da_422(cliente, c):
    resposta = livres(cliente, c.secretaria, SEGUNDA, c.secretaria)
    assert resposta.status_code == 422
    assert resposta.json()["detalhe"] == "Horários livres só existem para usuários com perfil psicólogo."


def test_horarios_livres_exigem_data_valida(cliente, c):
    sem_data = cliente.get(f"/api/usuarios/{c.ana['id']}/horarios-livres", headers=token_de(c.secretaria))
    invalida = cliente.get(
        f"/api/usuarios/{c.ana['id']}/horarios-livres", params={"data": "08/10/2026"},
        headers=token_de(c.secretaria),
    )
    assert sem_data.status_code == 422
    assert invalida.status_code == 422
    assert invalida.json()["erros"][0]["campo"] == "data"


# --------------------------------------------------------------------------
# 12. Sessão na listagem (F4)
# --------------------------------------------------------------------------


def gravar_sessao(conexao, agendamento_id: str) -> str:
    """Sessão em rascunho, sem conteúdo: basta o vínculo com o agendamento."""
    with conexao.cursor() as cursor:
        cursor.execute(
            "INSERT INTO sessao (agendamento_id) VALUES (%s) RETURNING id", (agendamento_id,)
        )
        sessao_id = str(cursor.fetchone()["id"])
    conexao.commit()
    return sessao_id


def listar_como(cliente, quem, **filtros) -> list[dict]:
    resposta = cliente.get("/api/agendamentos", params=filtros, headers=token_de(quem))
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def test_so_o_psicologo_do_agendamento_ve_o_sessao_id(cliente, conexao, c):
    com_sessao = gravar_no_passado(conexao, c, status="realizado")
    sessao_id = gravar_sessao(conexao, com_sessao["id"])
    sem_sessao = gravar_no_passado(conexao, c, horas=5, status="realizado")

    da_ana = {a["id"]: a["sessao_id"] for a in listar_como(cliente, c.ana)}
    assert da_ana == {com_sessao["id"]: sessao_id, sem_sessao["id"]: None}

    # Secretária, administrador, outro psicólogo e psicólogo com acesso
    # administrativo veem a agenda da Ana, mas não se há sessão.
    for quem in (c.secretaria, c.admin, c.bruno, c.carla):
        lista = listar_como(cliente, quem, psicologo_id=str(c.ana["id"]))
        assert {a["id"] for a in lista} == {com_sessao["id"], sem_sessao["id"]}
        assert all(a["sessao_id"] is None for a in lista)


def test_sem_sessao_traz_so_os_do_psicologo_logado_sem_sessao(cliente, conexao, c):
    com_sessao = gravar_no_passado(conexao, c, status="realizado")
    gravar_sessao(conexao, com_sessao["id"])
    sem_sessao = gravar_no_passado(conexao, c, horas=5, status="realizado")
    gravar_no_passado(conexao, c, horas=3, status="realizado", psicologo=c.bruno)

    da_ana = listar_como(cliente, c.ana, status="realizado", sem_sessao="true")
    assert [a["id"] for a in da_ana] == [sem_sessao["id"]]

    # Mesmo pedindo a agenda da Ana, o filtro vale só para os do psicólogo logado
    assert listar_como(cliente, c.bruno, psicologo_id=str(c.ana["id"]), sem_sessao="true") == []
    assert listar_como(cliente, c.secretaria, sem_sessao="true") == []


def test_sessao_id_so_na_listagem(cliente, conexao, c):
    criado = agendar_ok(cliente, c, local(SEGUNDA, "09:00"), quem=c.ana)
    lido = cliente.get(f"/api/agendamentos/{criado['id']}", headers=token_de(c.ana)).json()
    confirmado = acao(cliente, criado["id"], "confirmar", c.ana).json()

    for resposta in (criado, lido, confirmado):
        assert "sessao_id" not in resposta
    assert listar_como(cliente, c.ana)[0]["sessao_id"] is None
