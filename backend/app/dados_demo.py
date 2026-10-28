"""Comando que popula o banco com uma clínica fictícia, para a demonstração (Etapa 12.1).

Uso, dentro da pasta backend, com o .venv ativo:

    python -m app.dados_demo

Cria um psicólogo de demonstração, a configuração e a grade dele, seis
pacientes, a agenda das últimas 6 semanas até as próximas 2, prontuários,
sessões, cobranças e pagamentos. Tudo é calculado a partir de hoje, no fuso da
clínica, para que a tela inicial, a agenda, o financeiro, o prontuário e o
assistente tenham o que mostrar no dia em que o script roda.

Proteções:
- recusa rodar em produção, sem a DEMO_SENHA_PSICOLOGO (ou com ela fora das
  regras de senha), sem chave de criptografia e quando o psicólogo de
  demonstração já existe;
- tudo numa transação só: qualquer erro desfaz tudo;
- só insere linhas novas. Os únicos UPDATE são em linhas que o próprio script
  acabou de criar. CPF, e-mail ou CRP repetidos são recusados pelos índices
  únicos do banco, e a transação inteira é desfeita;
- não grava log_auditoria nem interacao_ia, e não chama Google, Groq ou e-mail.

Os serviços gravam auditoria em toda ação, por isso o script grava pelos
repositórios e aplica as regras ele mesmo. A cobrança usa as funções de
financeiro/regras.py, as mesmas da agenda. Só duas regras de serviço ficam de
fora, ambas de data no passado: criar agendamento e série com início que já
passou (D-E6-4 e D-E6-2). O agendamento cancelado e a sessão finalizada são
gravados por INSERT explícito, já com cancelado_em e finalizado_em no momento
certo, porque os repositórios gravam now() nessas colunas.

A saída é só um resumo: quantidades e o e-mail de login. Nunca senha, CPF ou
texto clínico.
"""

from __future__ import annotations

import sys
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from uuid import uuid4

from app import config as modulo_config
from app.db import transacao
from app.erros import Conflito, ErroNegocio
from app.modulos.agenda.recorrencia import gerar_ocorrencias
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.clinico.repositorio import (
    RepositorioProntuario,
    RepositorioProntuarioEncerramento,
    RepositorioSessao,
    RepositorioSessaoAdendo,
)
from app.modulos.configuracao.repositorio import (
    RepositorioConfiguracaoAtendimento,
    RepositorioHorarioAtendimento,
)
from app.modulos.financeiro.regras import sugerir_cobranca, valor_da_cobranca
from app.modulos.financeiro.repositorio import RepositorioCobranca, RepositorioPagamento
from app.modulos.pacientes.cpf import digito_verificador_confere
from app.modulos.pacientes.repositorio import RepositorioPaciente, RepositorioResponsavelLegal
from app.modulos.usuarios.repositorio import RepositorioUsuario
from app.modulos.usuarios.schemas import normalizar_crp, normalizar_email
from app.seguranca import cripto
from app.seguranca.senha import gerar_hash, validar_forca

# --------------------------------------------------------------------------
# O psicólogo e a configuração
# --------------------------------------------------------------------------

NOME_PSICOLOGO = "Helena Vasconcelos Prado"
# .example é um domínio reservado (RFC 2606): nunca pertence a ninguém.
EMAIL_PSICOLOGO = normalizar_email("helena.demo@mindcare-demo.example")
# Região 99 não existe: o CRP é claramente fictício.
CRP_PSICOLOGO = normalizar_crp("99/000001")

CONFIGURACAO = {
    "duracao_sessao_minutos": 50,
    "antecedencia_cancelamento_horas": 24,
    "cobra_cancelamento_tardio": True,
    "cobra_falta": True,
}
DURACAO = timedelta(minutes=CONFIGURACAO["duracao_sessao_minutos"])

# Segunda a sexta (ISO 8601), manhã e tarde
BLOCOS_DA_GRADE = ((time(8), time(12)), (time(14), time(18)))
DIAS_DA_GRADE = (1, 2, 3, 4, 5)

SEMANAS_ANTES = 6
SEMANAS_DEPOIS = 2

MARCA_DEMONSTRACAO = "Registro fictício de demonstração."

MENSAGEM_PRODUCAO = "O script de demonstração não roda com AMBIENTE=producao. Nada foi gravado."
MENSAGEM_SEM_SENHA = (
    "Preencha a DEMO_SENHA_PSICOLOGO no arquivo .env com a senha do psicólogo de "
    "demonstração (mínimo de 10 caracteres, com letra maiúscula, minúscula, número e "
    "caractere especial). Nada foi gravado."
)
MENSAGEM_SEM_CHAVE = (
    "Configure a CHAVES_CRIPTOGRAFIA no arquivo .env: o conteúdo clínico de demonstração "
    "é cifrado. Nada foi gravado."
)
MENSAGEM_JA_EXISTE = (
    "O psicólogo de demonstração ({email}) já existe neste banco. O script roda uma vez "
    "por banco, para não duplicar dados. Nada foi gravado."
)


class RecusaDemo(Exception):
    """O script se recusou a rodar. A mensagem é para quem roda o comando."""


# --------------------------------------------------------------------------
# Os pacientes
# --------------------------------------------------------------------------


def _cpf_invalido(nove_digitos: str) -> str:
    """CPF com dígito verificador errado de propósito: nunca é o de uma pessoa real.

    Aceito porque a demonstração usa VALIDAR_DIGITO_CPF=false.
    """
    for final in range(100):
        cpf = f"{nove_digitos}{final:02d}"
        if not digito_verificador_confere(cpf):
            return cpf
    raise AssertionError("inalcançável: só um final é válido")


@dataclass(frozen=True)
class PacienteDemo:
    chave: str
    nome_completo: str
    data_nascimento: date | None  # None: calculada a partir de hoje (o menor)
    cpf: str
    telefone: str
    valor: Decimal
    nome_social: str | None = None
    contato_emergencia: tuple[str, str] | None = None
    demanda: str = ""
    objetivos: str = ""


PACIENTES = (
    PacienteDemo(
        "lucas", "Lucas Andrade Moreira", date(1991, 4, 12), _cpf_invalido("900000011"),
        "11900000101", Decimal("180.00"),
        contato_emergencia=("Marta Andrade Moreira", "11900000102"),
        demanda="Busca apoio para organizar a rotina de trabalho.",
        objetivos="Criar uma rotina semanal possível de manter.",
    ),
    PacienteDemo(
        "juliana", "Juliana Pereira Campos", date(1996, 9, 3), _cpf_invalido("900000022"),
        "11900000201", Decimal("160.00"), nome_social="Caio Campos",
        demanda="Procura acompanhamento para lidar com mudanças recentes.",
        objetivos="Fortalecer a rede de apoio e o autocuidado.",
    ),
    PacienteDemo(
        "beatriz", "Beatriz Almeida Rocha", None, _cpf_invalido("900000033"),
        "11900000301", Decimal("150.00"),
        demanda="Encaminhada pela família para apoio na adaptação escolar.",
        objetivos="Apoiar a adaptação à nova escola.",
    ),
    PacienteDemo(
        "thiago", "Thiago Martins Barbosa", date(1988, 1, 27), _cpf_invalido("900000044"),
        "11900000401", Decimal("200.00"),
        demanda="Deseja melhorar a organização do tempo.",
        objetivos="Definir prioridades e combinados semanais.",
    ),
    PacienteDemo(
        "camila", "Camila Duarte Teixeira", date(1993, 11, 8), _cpf_invalido("900000055"),
        "11900000501", Decimal("170.00"),
        demanda="Busca orientação em um momento de transição profissional.",
        objetivos="Planejar os próximos passos da carreira.",
    ),
    PacienteDemo(
        "renato", "Renato Farias Lopes", date(1985, 6, 19), _cpf_invalido("900000066"),
        "11900000601", Decimal("140.00"),
        demanda="Procurou apoio para um período de mudança de cidade.",
        objetivos="Adaptação à nova cidade, concluída.",
    ),
)

RESPONSAVEL_DA_BEATRIZ = {
    "nome": "Cláudia Almeida Rocha",
    "cpf": _cpf_invalido("900000077"),
    "telefone": "11900000302",
    "vinculo": "mae",
}

# Paciente que recebe alta: atendido nas semanas -6 a -3, depois inativo.
PACIENTE_COM_ALTA = "renato"
ULTIMA_SEMANA_DA_ALTA = -3

# Semana típica: (dia ISO, hora, paciente, modalidade, em série semanal)
SEMANA_TIPICA = (
    (1, 9, "lucas", "presencial", True),
    (1, 15, "juliana", "online", True),
    (2, 10, "beatriz", "presencial", True),
    (2, 16, "thiago", "online", True),
    (3, 9, "camila", "presencial", False),
    (3, 14, "lucas", "presencial", True),
    (3, 16, "renato", "presencial", True),
    (4, 10, "juliana", "online", True),
    (4, 15, "beatriz", "presencial", True),
    (5, 9, "thiago", "online", True),
    (5, 14, "camila", "online", False),
)

# Cancelamentos, pela posição na agenda (paciente, dia ISO, semana relativa):
# (origem, antecedência do cancelamento em relação ao início). Sem antecedência,
# o cancelamento é de agora (atendimento futuro).
CANCELAMENTOS = {
    ("camila", 3, -2): ("paciente", timedelta(days=3)),  # no prazo: não cobra
    ("lucas", 3, -1): ("paciente", timedelta(hours=5)),  # tardio: cobra
    ("juliana", 4, -4): ("profissional", timedelta(days=2)),
    ("beatriz", 2, 1): ("profissional", None),
}

# Faltas fixas: (paciente, dia ISO, semana relativa) -> decisão de cobrar.
# Mais uma falta com cobrança no último atendimento passado do mês corrente.
FALTAS = {
    ("thiago", 2, -5): True,
    ("thiago", 5, -3): False,  # o psicólogo decidiu não cobrar (V1)
}

# Realizados mais recentes sem sessão, para o indicador "Sessões sem registro"
REALIZADOS_SEM_SESSAO = 3
# A sessão é finalizada algumas horas depois do fim do atendimento
FINALIZACAO_DEPOIS_DO_FIM = timedelta(hours=3)
DIAS_PARA_VENCER = 7
FORMAS_DE_PAGAMENTO = ("pix", "dinheiro", "cartao_debito", "cartao_credito", "transferencia")


# --------------------------------------------------------------------------
# O plano: função pura, a partir de agora
# --------------------------------------------------------------------------


@dataclass
class AtendimentoPlanejado:
    paciente: str
    inicio: datetime
    fim: datetime
    modalidade: str
    serie: str | None  # chave da série, ou None no avulso
    semana: int
    status: str = "agendado"
    origem_cancelamento: str | None = None
    cancelado_em: datetime | None = None
    cobrar: bool = False  # se há cobrança
    sessao: str | None = None  # None, "rascunho" ou "finalizado"
    finalizado_em: datetime | None = None
    adendo: bool = False
    pagamento: str | None = None  # "quitada", "parcial" ou "pendente"
    isenta: bool = False


@dataclass
class Plano:
    hoje: date
    agora: datetime
    atendimentos: list[AtendimentoPlanejado] = field(default_factory=list)


def _blocos_da_grade() -> list[dict]:
    return [
        {"dia_semana": dia, "hora_inicio": inicio, "hora_fim": fim}
        for dia in DIAS_DA_GRADE
        for inicio, fim in BLOCOS_DA_GRADE
    ]


def planejar(agora: datetime) -> Plano:
    """Monta a agenda de demonstração em relação a `agora` (no fuso da clínica).

    - fim até agora: realizado ou falta; início depois de agora: agendado, ou
      confirmado nos dois próximos dias; o atendimento em andamento é pulado;
    - o cancelamento acontece antes do início, e a decisão de cobrar sai da
      mesma regra da agenda, com o mesmo momento gravado em cancelado_em.
    """
    fuso = modulo_config.config.fuso
    agora = agora.astimezone(fuso)
    hoje = agora.date()
    segunda = hoje - timedelta(days=hoje.isoweekday() - 1)
    primeira_segunda = segunda - timedelta(weeks=SEMANAS_ANTES)
    ultimo_dia = segunda + timedelta(weeks=SEMANAS_DEPOIS, days=6)
    configuracao = {**CONFIGURACAO}
    plano = Plano(hoje=hoje, agora=agora)

    for dia, hora, paciente, modalidade, em_serie in SEMANA_TIPICA:
        primeira_data = primeira_segunda + timedelta(days=dia - 1)
        data_final = ultimo_dia
        if paciente == PACIENTE_COM_ALTA:
            data_final = segunda + timedelta(weeks=ULTIMA_SEMANA_DA_ALTA, days=6)
        inicio = datetime.combine(primeira_data, time(hora), tzinfo=fuso)
        # A mesma soma de dias no horário local da recorrência do sistema
        ocorrencias = gerar_ocorrencias(inicio, inicio + DURACAO, "semanal", data_final, fuso)
        serie = f"{paciente}-{dia}" if em_serie else None
        for inicio_ocorrencia, fim_ocorrencia in ocorrencias:
            semana = (inicio_ocorrencia.date() - segunda).days // 7
            atendimento = AtendimentoPlanejado(
                paciente, inicio_ocorrencia, fim_ocorrencia, modalidade, serie, semana
            )
            cancelamento = CANCELAMENTOS.get((paciente, dia, semana))
            if cancelamento is not None:
                origem, antecedencia = cancelamento
                momento = (
                    inicio_ocorrencia - antecedencia
                    if antecedencia is not None
                    else min(agora, inicio_ocorrencia) - timedelta(hours=1)
                )
                atendimento.status = "cancelado"
                atendimento.origem_cancelamento = origem
                atendimento.cancelado_em = momento
                if origem == "paciente":
                    sugestao = sugerir_cobranca(configuracao, inicio_ocorrencia, momento, None)
                    atendimento.cobrar = sugestao["cancelamento_pelo_paciente"]["cobrar"]
            elif fim_ocorrencia <= agora:
                decisao_falta = FALTAS.get((paciente, dia, semana))
                if decisao_falta is None:
                    atendimento.status = "realizado"
                    atendimento.cobrar = True  # D-E8-1: realizado sempre cobra
                else:
                    atendimento.status = "falta"
                    atendimento.cobrar = decisao_falta
            elif inicio_ocorrencia > agora:
                confirmado = inicio_ocorrencia.date() <= hoje + timedelta(days=2)
                atendimento.status = "confirmado" if confirmado else "agendado"
            else:
                continue  # em andamento na hora em que o script roda
            plano.atendimentos.append(atendimento)

    plano.atendimentos.sort(key=lambda a: a.inicio)
    _falta_neste_mes(plano, configuracao)
    _sessoes(plano)
    _pagamentos(plano)
    return plano


def _falta_neste_mes(plano: Plano, configuracao: dict) -> None:
    """O último realizado do mês corrente vira falta com cobrança, quando houver."""
    candidatos = [
        a for a in plano.atendimentos
        if a.status == "realizado"
        and a.paciente != PACIENTE_COM_ALTA
        and a.inicio.date().replace(day=1) == plano.hoje.replace(day=1)
    ]
    if not candidatos:
        return
    falta = candidatos[-1]
    falta.status = "falta"
    # A mesma sugestão da agenda: a configuração cobra falta
    falta.cobrar = sugerir_cobranca(configuracao, falta.inicio, falta.fim, None)["falta"]["cobrar"]


def _sessoes(plano: Plano) -> None:
    """Sessão finalizada na maioria dos realizados, uma em rascunho, uma com adendo,
    e os realizados mais recentes sem sessão."""
    realizados = [a for a in plano.atendimentos if a.status == "realizado"]
    recentes = [a for a in realizados if a.paciente != PACIENTE_COM_ALTA]
    sem_sessao = {id(a) for a in recentes[-REALIZADOS_SEM_SESSAO:]}
    # A sessão não pode ser finalizada no futuro
    sem_sessao |= {
        id(a) for a in realizados if a.fim + FINALIZACAO_DEPOIS_DO_FIM > plano.agora
    }
    rascunho = next((a for a in reversed(recentes) if id(a) not in sem_sessao), None)
    for atendimento in realizados:
        if id(atendimento) in sem_sessao:
            continue
        if atendimento is rascunho:
            atendimento.sessao = "rascunho"
            continue
        atendimento.sessao = "finalizado"
        atendimento.finalizado_em = atendimento.fim + FINALIZACAO_DEPOIS_DO_FIM
    com_adendo = next(
        (a for a in realizados if a.paciente == "lucas" and a.sessao == "finalizado"), None
    )
    if com_adendo is not None:
        com_adendo.adendo = True


def _pagamentos(plano: Plano) -> None:
    """Situações variadas: as cobranças antigas quase todas quitadas, as recentes
    misturadas. A primeira cobrança da Beatriz é cancelada por isenção."""
    cobradas = [a for a in plano.atendimentos if a.cobrar]
    isenta = next((a for a in cobradas if a.paciente == "beatriz"), None)
    if isenta is not None:
        isenta.isenta = True
    posicao = 0
    for atendimento in cobradas:
        if atendimento.isenta:
            continue
        idade = (plano.hoje - atendimento.inicio.date()).days
        if idade >= 21:
            situacao = {3: "parcial", 5: "pendente"}.get(posicao % 6, "quitada")
        else:
            situacao = ("quitada", "parcial", "pendente")[posicao % 3]
        atendimento.pagamento = situacao
        posicao += 1


# --------------------------------------------------------------------------
# A gravação
# --------------------------------------------------------------------------

# O repositório grava now() em cancelado_em: aqui o cancelamento entra já com o
# momento em que aconteceu, o mesmo usado na decisão de cobrança.
SQL_INSERIR_CANCELADO = """
    INSERT INTO agendamento (
        paciente_id, psicologo_id, inicio, fim, modalidade, status,
        cancelado_em, origem_cancelamento, grupo_recorrencia_id
    )
    VALUES (%s, %s, %s, %s, %s, 'cancelado', %s, %s, %s)
    RETURNING id
"""

# O repositório finaliza com now(): aqui a sessão entra finalizada, algumas
# horas depois do fim do atendimento. O trigger fn_sessao_regras confere que o
# agendamento está realizado, e o ck_sessao_finalizacao, o resto.
SQL_INSERIR_SESSAO_FINALIZADA = """
    INSERT INTO sessao (
        agendamento_id, registro_evolucao, situacao_registro, finalizado_por, finalizado_em
    )
    VALUES (%s, %s, 'finalizado', %s, %s)
    RETURNING id
"""


def _cifrar(texto: str) -> bytes:
    return cripto.cifrar(f"{MARCA_DEMONSTRACAO} {texto}".encode("utf-8"))


def _data_nascimento(paciente: PacienteDemo, hoje: date) -> date:
    if paciente.data_nascimento is not None:
        return paciente.data_nascimento
    return date(hoje.year - 14, 3, 10)  # 13 ou 14 anos: sempre menor


def conferir_pre_condicoes(senha: str | None) -> str:
    """As recusas que não dependem do banco. Devolve a senha validada."""
    cfg = modulo_config.config
    if cfg.ambiente == "producao":
        raise RecusaDemo(MENSAGEM_PRODUCAO)
    if not senha:
        raise RecusaDemo(MENSAGEM_SEM_SENHA)
    try:
        validar_forca(senha)
    except ValueError as erro:
        raise RecusaDemo(f"DEMO_SENHA_PSICOLOGO fora das regras: {erro} Nada foi gravado.")
    if not cfg.chaves_criptografia:
        raise RecusaDemo(MENSAGEM_SEM_CHAVE)
    return senha


def popular(conexao, senha: str | None, agora: datetime) -> Counter:
    """Grava a clínica de demonstração na transação da conexão, sem commit.

    Devolve a quantidade de linhas criadas por tabela.
    """
    senha = conferir_pre_condicoes(senha)
    usuarios = RepositorioUsuario(conexao)
    if usuarios.buscar_com_hash_por_email(EMAIL_PSICOLOGO) is not None:
        raise RecusaDemo(MENSAGEM_JA_EXISTE.format(email=EMAIL_PSICOLOGO))

    plano = planejar(agora)
    criados: Counter = Counter()

    psicologo = usuarios.inserir(
        nome=NOME_PSICOLOGO, email=EMAIL_PSICOLOGO, senha_hash=gerar_hash(senha),
        perfil="psicologo", acesso_administrativo=True, crp=CRP_PSICOLOGO,
        senha_provisoria=False,
    )
    psicologo_id = str(psicologo["id"])
    criados["usuario"] += 1

    RepositorioConfiguracaoAtendimento(conexao).inserir(psicologo_id, **CONFIGURACAO)
    criados["configuracao_atendimento"] += 1
    horarios = RepositorioHorarioAtendimento(conexao)
    for bloco in _blocos_da_grade():
        horarios.inserir(psicologo_id, **bloco)
        criados["horario_atendimento"] += 1

    pacientes = _gravar_pacientes(conexao, plano, criados)
    _gravar_agenda(conexao, plano, psicologo_id, pacientes, criados)
    _encerrar_e_desativar(conexao, plano, psicologo_id, pacientes, criados)
    return criados


def _gravar_pacientes(conexao, plano: Plano, criados: Counter) -> dict[str, dict]:
    repositorio = RepositorioPaciente(conexao)
    pacientes = {}
    for paciente in PACIENTES:
        nome_contato, telefone_contato = paciente.contato_emergencia or (None, None)
        pacientes[paciente.chave] = repositorio.inserir({
            "nome_completo": paciente.nome_completo,
            "nome_social": paciente.nome_social,
            "data_nascimento": _data_nascimento(paciente, plano.hoje),
            "cpf": paciente.cpf,
            "telefone": paciente.telefone,
            "email": None,
            "contato_emergencia_nome": nome_contato,
            "contato_emergencia_telefone": telefone_contato,
            "valor_sessao_acordado": paciente.valor,
        })
        criados["paciente"] += 1
    # D-E5-1: o menor nasce com o responsável, na mesma transação
    RepositorioResponsavelLegal(conexao).inserir(
        str(pacientes["beatriz"]["id"]),
        {
            **RESPONSAVEL_DA_BEATRIZ,
            "autorizacao_atendimento_em": plano.hoje - timedelta(weeks=SEMANAS_ANTES + 1),
        },
    )
    criados["responsavel_legal"] += 1
    return pacientes


def _gravar_agenda(conexao, plano, psicologo_id, pacientes, criados) -> None:
    agendamentos = RepositorioAgendamento(conexao)
    prontuarios = RepositorioProntuario(conexao)
    sessoes = RepositorioSessao(conexao)
    cobrancas = RepositorioCobranca(conexao)
    pagamentos = RepositorioPagamento(conexao)
    dados_dos_pacientes = {p.chave: p for p in PACIENTES}
    grupos = {}
    numero_da_sessao: Counter = Counter()
    forma = 0

    for atendimento in plano.atendimentos:
        paciente = pacientes[atendimento.paciente]
        paciente_id = str(paciente["id"])
        grupo = None
        if atendimento.serie is not None:
            grupo = grupos.setdefault(atendimento.serie, str(uuid4()))

        if atendimento.status == "cancelado":
            with conexao.cursor() as cursor:
                cursor.execute(SQL_INSERIR_CANCELADO, (
                    paciente_id, psicologo_id, atendimento.inicio, atendimento.fim,
                    atendimento.modalidade, atendimento.cancelado_em,
                    atendimento.origem_cancelamento, grupo,
                ))
                agendamento_id = str(cursor.fetchone()["id"])
        else:
            agendamento_id = str(agendamentos.inserir(
                paciente_id=paciente_id, psicologo_id=psicologo_id,
                inicio=atendimento.inicio, fim=atendimento.fim,
                modalidade=atendimento.modalidade, grupo_recorrencia_id=grupo,
            )["id"])
            if atendimento.status != "agendado":
                agendamentos.alterar_status(agendamento_id, atendimento.status)
        criados["agendamento"] += 1

        if atendimento.sessao is not None:
            _gravar_sessao(
                conexao, prontuarios, sessoes, atendimento, agendamento_id, paciente_id,
                psicologo_id, dados_dos_pacientes[atendimento.paciente], numero_da_sessao,
                criados,
            )

        if not atendimento.cobrar:
            continue
        # D-E8-1: o valor acordado do paciente, pela mesma função da agenda
        valor = valor_da_cobranca(None, paciente["valor_sessao_acordado"])
        data = atendimento.inicio.date()
        cobranca = cobrancas.inserir(
            agendamento_id=agendamento_id, valor=valor,
            data_vencimento=data + timedelta(days=DIAS_PARA_VENCER),
        )
        criados["cobranca"] += 1
        if atendimento.isenta:
            cobrancas.cancelar(str(cobranca["id"]), "isencao")
            continue
        if atendimento.pagamento in ("quitada", "parcial"):
            pago = valor if atendimento.pagamento == "quitada" else (valor / 2).quantize(
                Decimal("0.01")
            )
            pagamentos.inserir(
                cobranca_id=str(cobranca["id"]), valor=pago,
                # D-E8-4: nunca no futuro
                data_pagamento=min(data + timedelta(days=forma % 4), plano.hoje),
                forma_pagamento=FORMAS_DE_PAGAMENTO[forma % len(FORMAS_DE_PAGAMENTO)],
                registrado_por=psicologo_id,
            )
            criados["pagamento"] += 1
            forma += 1


def _gravar_sessao(
    conexao, prontuarios, sessoes, atendimento, agendamento_id, paciente_id, psicologo_id,
    paciente: PacienteDemo, numero_da_sessao: Counter, criados: Counter,
) -> None:
    # D-E7-1: o prontuário nasce na primeira sessão, com a data local do atendimento
    prontuario = prontuarios.criar_se_nao_existe(
        paciente_id, psicologo_id, atendimento.inicio.date()
    )
    if prontuario is not None:
        prontuarios.atualizar_textos(
            str(prontuario["id"]), prontuario["atualizado_em"],
            demanda_inicial=_cifrar(paciente.demanda),
            objetivos_trabalho=_cifrar(paciente.objetivos),
        )
        criados["prontuario"] += 1

    numero_da_sessao[atendimento.paciente] += 1
    numero = numero_da_sessao[atendimento.paciente]
    if atendimento.sessao == "rascunho":
        sessoes.inserir(
            agendamento_id,
            anotacoes_topicos=_cifrar(f"Sessão {numero}: tópicos ainda em rascunho."),
            registro_evolucao=None,
        )
        criados["sessao"] += 1
        return

    with conexao.cursor() as cursor:
        cursor.execute(SQL_INSERIR_SESSAO_FINALIZADA, (
            agendamento_id,
            _cifrar(f"Sessão {numero}: conversa sobre a rotina e combinados para a semana."),
            psicologo_id,
            atendimento.finalizado_em,
        ))
        sessao_id = str(cursor.fetchone()["id"])
    criados["sessao"] += 1
    if atendimento.adendo:
        RepositorioSessaoAdendo(conexao).inserir(
            sessao_id, _cifrar("Adendo: correção de uma data citada no registro."), psicologo_id
        )
        criados["sessao_adendo"] += 1


def _encerrar_e_desativar(conexao, plano, psicologo_id, pacientes, criados) -> None:
    """Alta do paciente: o prontuário é encerrado (sem rascunho, V5) depois dos
    atendimentos dele (V4), e o paciente, sem agendamento futuro (D-E5-3), é desativado."""
    paciente = pacientes[PACIENTE_COM_ALTA]
    paciente_id = str(paciente["id"])
    prontuarios = RepositorioProntuario(conexao)
    prontuario = prontuarios.buscar_por_paciente(paciente_id)
    ultimo = max(
        a.inicio.date() for a in plano.atendimentos
        if a.paciente == PACIENTE_COM_ALTA and a.sessao == "finalizado"
    )
    RepositorioProntuarioEncerramento(conexao).inserir(
        str(prontuario["id"]), data_encerramento=ultimo, motivo="alta",
        observacoes=_cifrar("Alta por conclusão dos objetivos combinados."),
        registrado_por=psicologo_id,
    )
    prontuarios.mudar_situacao(str(prontuario["id"]), "em_acompanhamento", "encerrado")
    criados["prontuario_encerramento"] += 1
    RepositorioPaciente(conexao).desativar(paciente_id, paciente["atualizado_em"])


# --------------------------------------------------------------------------
# O comando
# --------------------------------------------------------------------------


def _resumo(criados: Counter) -> str:
    linhas = [f"  {tabela}: {quantidade}" for tabela, quantidade in sorted(criados.items())]
    return (
        "Dados de demonstração criados.\n"
        + "\n".join(linhas)
        + f"\nLogin do psicólogo de demonstração: {EMAIL_PSICOLOGO}"
        + "\nA senha é a da DEMO_SENHA_PSICOLOGO."
    )


def main() -> int:
    cfg = modulo_config.config
    try:
        conferir_pre_condicoes(cfg.demo_senha_psicologo)
        with transacao() as conexao:
            criados = popular(conexao, cfg.demo_senha_psicologo, datetime.now(cfg.fuso))
    except RecusaDemo as recusa:
        print(str(recusa))
        return 1
    except Conflito as erro:
        print(
            "Um dado de demonstração (e-mail, CRP ou CPF) coincide com um que já existe "
            f"no banco: {erro.mensagem} Nada foi gravado."
        )
        return 1
    except ErroNegocio as erro:
        print(f"{erro.mensagem} Nada foi gravado.")
        return 1
    print(_resumo(criados))
    return 0


if __name__ == "__main__":
    sys.exit(main())
