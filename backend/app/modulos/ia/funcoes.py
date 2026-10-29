"""As funções que o modelo pode chamar, a descrição delas e a instrução de sistema.

Nomes da V11 e da especificação da Etapa 11. Cada função devolve dois
resultados separados (ResultadoFuncao):

- ``para_modelo``: só números agregados, datas e horários. É o único dado do
  banco que vai ao Groq, como a mensagem ``tool`` da segunda chamada;
- ``para_tela``: vai direto para a resposta da rota e pode ter nomes.

As funções de sugestão devolvem ainda a proposta, com o que entra no token
assinado (só ids) e o que aparece na tela (com o nome do paciente).

Leituras: agendamento, cobranca e pagamento (pelo SQL do financeiro),
horario_atendimento e, só para a tela, paciente. Nenhuma função lê
prontuario, prontuario_encerramento, sessao ou sessao_adendo: este módulo não
importa nada do módulo clínico, e um teste confere o SQL executado.

Nenhuma função decide cobrança: faltas_no_periodo é só informativa (V11).
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from app.modulos.agenda.horarios_livres import intervalos_livres
from app.modulos.agenda.repositorio import RepositorioAgendamento
from app.modulos.configuracao.repositorio import RepositorioHorarioAtendimento
from app.modulos.financeiro.repositorio import RepositorioCobranca
from app.modulos.ia.groq import MENSAGEM_RESPOSTA_INVALIDA, FalhaIa
from app.modulos.pacientes.repositorio import RepositorioPaciente
from app.tempo import periodos_de_referencia

FUNCOES_DE_SUGESTAO = ("sugerir_agendamento", "sugerir_cancelamento")

DIAS_MAXIMOS_HORARIOS_LIVRES = 31

STATUS = ("agendado", "confirmado", "realizado", "cancelado", "falta")

DIAS_DA_SEMANA = {
    1: "segunda-feira",
    2: "terça-feira",
    3: "quarta-feira",
    4: "quinta-feira",
    5: "sexta-feira",
    6: "sábado",
    7: "domingo",
}

ENVIADA_PARA_APROVACAO = "enviada_para_aprovacao"
PACIENTE_NAO_IDENTIFICADO = "paciente_nao_identificado"
PACIENTE_NAO_INFORMADO = "paciente_nao_informado"
AGENDAMENTO_NAO_ENCONTRADO = "agendamento_nao_encontrado"


# --------------------------------------------------------------------------
# Instrução de sistema
# --------------------------------------------------------------------------

# A tela mostra a resposta como texto puro (F7, DF7-4): sem esta regra, o modelo
# costuma responder com tabelas e marcações de Markdown, que apareceriam como
# símbolos soltos.
REGRA_TEXTO_SIMPLES = (
    "Responda em texto simples e curto, sem tabelas, títulos, negrito, listas com "
    "marcadores nem outra marcação de Markdown."
)


# Funções que filtram por paciente, pelo parâmetro opcional "paciente" (0.22.0).
# Com menção na pergunta e a função chamada sem o parâmetro (o modelo esqueceu),
# a resposta leva o AVISO_SEM_FILTRO_DE_PACIENTE. horarios_livres fica de fora:
# horário livre nunca é de um paciente.
FUNCOES_COM_FILTRO_DE_PACIENTE = (
    "resumo_atendimentos", "resumo_financeiro", "faltas_no_periodo", "cobrancas_pendentes",
)

AVISO_SEM_FILTRO_DE_PACIENTE = (
    "Este resultado considera todos os seus atendimentos, não só o paciente citado."
)

REGRA_PACIENTE_NO_PARAMETRO = (
    "Quando a pergunta citar um paciente, passe o marcador dele, sem o @, no parâmetro "
    "paciente da função. Sem paciente citado, não informe esse parâmetro."
)

REGRA_SUGESTAO_SEMPRE = (
    "Pedidos de agendamento ou de cancelamento sempre chamam sugerir_agendamento ou "
    "sugerir_cancelamento, mesmo quando a pergunta não citar o paciente."
)

# O psicólogo vê o nome do paciente na tela, e não o @P1 (F7).
REGRA_SEM_TERMO_TECNICO = (
    'Nunca use a palavra "marcador" com o usuário, nunca mostre exemplos como @P1 nem '
    "invente marcadores que não vieram na pergunta. Se faltar o paciente, peça para "
    '"citar o paciente com @".'
)

# Achados no teste real (F8, DF8-10).
REGRA_ATENDIMENTOS_REALIZADOS = (
    "Quando a pergunta falar em atendimentos, conte os realizados: diga quantos foram "
    "realizados e, se fizer sentido, quantos estavam agendados no total no período. "
    "Agendados, confirmados, cancelados e faltas não são atendimentos realizados."
)

REGRA_CANCELAMENTOS = (
    "Para cancelamentos em geral, use resumo_atendimentos, que conta todos os cancelados, "
    "pelo paciente e pelo profissional. Use faltas_no_periodo só para faltas e para "
    "cancelamentos feitos pelo paciente."
)

# A lista de horários já aparece na tela, no quadro de dados (0.23.2).
REGRA_HORARIOS_LIVRES = (
    "Nas respostas de horarios_livres, resuma em uma frase, por exemplo quantos dias têm "
    "horários livres, e não repita os horários no texto: a lista já aparece na tela."
)

REGRA_PERIODOS = (
    "Quando a pergunta falar em hoje, esta semana, semana passada, semana que vem, este mês "
    "ou mês passado, use exatamente as datas da lista de períodos."
)

# Pergunta sem período caía em fora de escopo: com de e ate obrigatórios, o modelo
# pedia o período em vez de chamar a função (0.25.0). Agora o backend usa o padrão.
REGRA_PERIODO_PADRAO = (
    "Quando a pergunta não informar o período, chame a função mesmo assim, sem de e ate: "
    "o sistema usa este mês, ou os próximos 7 dias em horarios_livres. Na resposta, diga "
    "qual período foi usado."
)

# Período usado quando o modelo não envia de e ate. cobrancas_pendentes não tem
# período e fica de fora.
PERIODO_PADRAO = {
    "resumo_atendimentos": "este mês",
    "resumo_financeiro": "este mês",
    "faltas_no_periodo": "este mês",
    "horarios_livres": "próximos 7 dias",
}

# Textos fixos, definidos pelo backend: o texto do modelo não é usado, e a
# segunda chamada ao Groq não acontece (0.22.0).
TEXTO_PACIENTE_NAO_IDENTIFICADO = (
    "Não encontrei o paciente citado. Digite @ e escolha o paciente na lista."
)
TEXTO_AGENDAMENTO_SEM_PACIENTE = (
    "Para sugerir o agendamento, cite o paciente com @ e informe o dia e o horário."
)
TEXTO_CANCELAMENTO_SEM_PACIENTE = (
    "Para sugerir o cancelamento, cite o paciente com @ e informe o dia e o horário do "
    "atendimento."
)


def _lista_de_periodos(dia: date) -> str:
    return "\n".join(
        f"- {nome}: de {inicio.isoformat()} a {fim.isoformat()}"
        for nome, (inicio, fim) in periodos_de_referencia(dia).items()
    )


def instrucao_de_sistema(hoje: date, fuso_horario: str) -> str:
    """A data de hoje e os períodos de uso comum vão na instrução, calculados a cada
    pergunta e nunca guardados, para o modelo entender "amanhã" e "este mês" sempre
    do mesmo jeito (F7)."""
    return (
        "Você é o assistente de gestão de uma clínica de psicologia, usado pelo próprio "
        "psicólogo. Responda somente sobre a agenda e as finanças dele.\n"
        f"Hoje é {DIAS_DA_SEMANA[hoje.isoweekday()]}, {hoje:%d/%m/%Y} ({hoje.isoformat()}), "
        f"no fuso horário da clínica ({fuso_horario}).\n"
        "Períodos, com as duas datas incluídas (a semana vai de segunda a domingo):\n"
        f"{_lista_de_periodos(hoje)}\n"
        "Regras:\n"
        f"- {REGRA_PERIODOS}\n"
        f"- {REGRA_PERIODO_PADRAO}\n"
        f"- {REGRA_PACIENTE_NO_PARAMETRO}\n"
        f"- {REGRA_SUGESTAO_SEMPRE}\n"
        f"- {REGRA_ATENDIMENTOS_REALIZADOS}\n"
        f"- {REGRA_CANCELAMENTOS}\n"
        f"- {REGRA_HORARIOS_LIVRES}\n"
        f"- {REGRA_SEM_TERMO_TECNICO}\n"
        "- Para responder, use sempre uma das funções disponíveis, uma única vez. Nunca "
        "chame mais de uma função, nem em paralelo.\n"
        "- Nunca invente números. Use apenas os números devolvidos pela função.\n"
        "- Nunca trate de assunto clínico: diagnóstico, sessão, prontuário, evolução ou "
        "qualquer conteúdo de atendimento.\n"
        "- Os pacientes aparecem só como marcadores, como @P1. Refira-se a eles apenas pelo "
        "marcador e, nas funções, informe o marcador sem o @, como P1.\n"
        "- Datas no formato AAAA-MM-DD, e data e hora no formato AAAA-MM-DDTHH:MM, no "
        "horário da clínica. Nos períodos, a data inicial e a final estão incluídas.\n"
        "- Responda em português do Brasil, de forma curta e direta.\n"
        f"- {REGRA_TEXTO_SIMPLES}"
    )


# --------------------------------------------------------------------------
# Descrição das funções, no formato da API compatível com OpenAI
# --------------------------------------------------------------------------

# Opcionais, e com null aceito pelo mesmo motivo do paciente: sem período na
# pergunta, o backend usa o PERIODO_PADRAO (0.25.0).
_PERIODO = {
    "de": {
        "type": ["string", "null"],
        "description": "Data inicial, incluída, no formato AAAA-MM-DD. Omita se a pergunta "
        "não informar o período.",
    },
    "ate": {
        "type": ["string", "null"],
        "description": "Data final, incluída, no formato AAAA-MM-DD. Omita se a pergunta "
        "não informar o período.",
    },
}
# Aceita null: o modelo manda "paciente": null quando não há paciente citado, e o
# Groq recusava a chamada inteira (400, tool_use_failed) com o tipo só string (0.23.1).
_PACIENTE = {
    "type": ["string", "null"],
    "description": (
        "Marcador do paciente citado na pergunta, sem o @, como P1. Opcional: só quando "
        "a pergunta citar um paciente. Sem paciente citado, omita ou envie null."
    ),
}
_INICIO = {
    "type": "string",
    "description": "Data e hora do início no horário da clínica, no formato AAAA-MM-DDTHH:MM.",
}


def _funcao(nome: str, descricao: str, propriedades: dict, opcionais: tuple[str, ...] = ()) -> dict:
    return {
        "type": "function",
        "function": {
            "name": nome,
            "description": descricao,
            "parameters": {
                "type": "object",
                "properties": propriedades,
                "required": [campo for campo in propriedades if campo not in opcionais],
                "additionalProperties": False,
            },
        },
    }


_COM_PACIENTE = ("paciente",)
_SEM_PERIODO = ("de", "ate")

DESCRICAO_DAS_FUNCOES = [
    _funcao(
        "resumo_atendimentos",
        "Quantidade de agendamentos do psicólogo no período, por status (agendado, "
        "confirmado, realizado, cancelado e falta). Use para atendimentos realizados e para "
        "cancelamentos em geral. Com o paciente, só os daquele paciente.",
        {**_PERIODO, "paciente": _PACIENTE},
        _COM_PACIENTE + _SEM_PERIODO,
    ),
    _funcao(
        "resumo_financeiro",
        "Total cobrado, recebido e em aberto das cobranças ativas do psicólogo, pela data "
        "do atendimento. Com o paciente, só as daquele paciente.",
        {**_PERIODO, "paciente": _PACIENTE},
        _COM_PACIENTE + _SEM_PERIODO,
    ),
    _funcao(
        "cobrancas_pendentes",
        "Quantidade e total em aberto das cobranças pendentes ou pagas em parte do psicólogo, "
        "de qualquer data. Com o paciente, só as daquele paciente.",
        {"paciente": _PACIENTE},
        _COM_PACIENTE,
    ),
    _funcao(
        "horarios_livres",
        "Intervalos livres na grade de atendimento do psicólogo, no período, a partir de "
        f"agora. Período máximo de {DIAS_MAXIMOS_HORARIOS_LIVRES} dias.",
        _PERIODO,
        _SEM_PERIODO,
    ),
    _funcao(
        "faltas_no_periodo",
        "Só faltas e cancelamentos feitos pelo paciente no período, separados entre com e "
        "sem cobrança. Não conta os cancelamentos pelo profissional. Só informa: não decide "
        "cobrança. Com o paciente, só os daquele paciente.",
        {**_PERIODO, "paciente": _PACIENTE},
        _COM_PACIENTE + _SEM_PERIODO,
    ),
    _funcao(
        "sugerir_agendamento",
        "Envia ao psicólogo, para aprovação, a sugestão de um novo agendamento. Nada é "
        "gravado na agenda sem a aprovação dele. Chame sempre que pedirem um agendamento, "
        "mesmo sem paciente citado.",
        {
            "paciente": _PACIENTE,
            "inicio": _INICIO,
            "modalidade": {"type": "string", "enum": ["presencial", "online"]},
        },
        _COM_PACIENTE,
    ),
    _funcao(
        "sugerir_cancelamento",
        "Envia ao psicólogo, para aprovação, a sugestão de cancelar o agendamento do paciente "
        "naquele início. Nada é cancelado sem a aprovação dele. Chame sempre que pedirem um "
        "cancelamento, mesmo sem paciente citado.",
        {"paciente": _PACIENTE, "inicio": _INICIO},
        _COM_PACIENTE,
    ),
]

NOMES_DAS_FUNCOES = tuple(f["function"]["name"] for f in DESCRICAO_DAS_FUNCOES)


# --------------------------------------------------------------------------
# Execução
# --------------------------------------------------------------------------


@dataclass
class Contexto:
    """O que as funções precisam: o psicólogo logado, as menções e as leituras."""

    psicologo_id: str
    mencoes: dict[str, str]
    agora: datetime
    fuso: ZoneInfo
    agendamentos: RepositorioAgendamento
    cobrancas: RepositorioCobranca
    horarios: RepositorioHorarioAtendimento
    pacientes: RepositorioPaciente


@dataclass
class ResultadoFuncao:
    para_modelo: dict
    para_tela: dict
    # Só nas sugestões feitas: (proposta do token, proposta da tela)
    proposta_token: dict | None = None
    proposta_tela: dict | None = field(default=None)
    # Texto definido pelo backend: sem a segunda chamada ao Groq (0.22.0)
    texto_fixo: str | None = None
    # A função foi chamada com o parâmetro paciente (para o aviso)
    com_paciente: bool = False


class _SemPaciente(Exception):
    """O paciente citado não foi achado: a função termina com o texto fixo."""


def executar(nome: str, argumentos_json: str, contexto: Contexto) -> ResultadoFuncao:
    """Executa a função pedida pelo modelo, sempre só com dados do psicólogo logado.

    Função desconhecida ou argumentos fora do formato contam como resposta
    inválida do modelo, e a interação termina em erro. Paciente citado que não
    está no mapa termina, em qualquer função, com o texto fixo de paciente não
    identificado.
    """
    if nome not in NOMES_DAS_FUNCOES:
        raise FalhaIa(MENSAGEM_RESPOSTA_INVALIDA)
    try:
        argumentos = json.loads(argumentos_json)
    except ValueError as erro:
        raise FalhaIa(MENSAGEM_RESPOSTA_INVALIDA) from erro
    if not isinstance(argumentos, dict):
        raise FalhaIa(MENSAGEM_RESPOSTA_INVALIDA)
    try:
        return _EXECUTORES[nome](argumentos, contexto)
    except _SemPaciente:
        return _texto_fixo(PACIENTE_NAO_IDENTIFICADO, TEXTO_PACIENTE_NAO_IDENTIFICADO)


def _sem_paciente(argumentos: dict) -> bool:
    """Parâmetro ausente, null ou texto vazio (inclusive só com espaços): nenhum paciente
    citado. Nunca conta como marcador inexistente."""
    marcador = argumentos.get("paciente")
    return marcador is None or (isinstance(marcador, str) and not marcador.strip())


def _filtro(argumentos: dict, ctx: Contexto) -> dict | None:
    """O paciente do parâmetro opcional, ou None sem o parâmetro."""
    if _sem_paciente(argumentos):
        return None
    paciente = _paciente_da_mencao(argumentos, ctx)
    if paciente is None:
        raise _SemPaciente()
    return paciente


def _com_filtro(dados: dict, paciente: dict | None) -> ResultadoFuncao:
    """O modelo recebe só os números; a tela recebe também o paciente filtrado."""
    if paciente is None:
        return ResultadoFuncao(para_modelo=dados, para_tela=dados)
    return ResultadoFuncao(
        para_modelo=dados,
        para_tela={**dados, "paciente": _paciente_para_tela(paciente)},
        com_paciente=True,
    )


def _paciente_para_tela(paciente: dict) -> dict:
    return {
        "id": str(paciente["id"]),
        "nome_completo": paciente["nome_completo"],
        "nome_social": paciente["nome_social"],
    }


def _id(paciente: dict | None) -> str | None:
    return str(paciente["id"]) if paciente else None


def _resumo_atendimentos(argumentos: dict, ctx: Contexto) -> ResultadoFuncao:
    paciente = _filtro(argumentos, ctx)
    de, ate, periodo = _periodo(argumentos, ctx, "resumo_atendimentos")
    contagem = {status: 0 for status in STATUS}
    for linha in ctx.agendamentos.contar_por_status(ctx.psicologo_id, de, ate, _id(paciente)):
        contagem[linha["status"]] = linha["total"]
    dados = {"periodo": periodo, "por_status": contagem, "total": sum(contagem.values())}
    return _com_filtro(dados, paciente)


def _resumo_financeiro(argumentos: dict, ctx: Contexto) -> ResultadoFuncao:
    paciente = _filtro(argumentos, ctx)
    de, ate, periodo = _periodo(argumentos, ctx, "resumo_financeiro")
    totais = ctx.cobrancas.totais_do_psicologo(ctx.psicologo_id, de, ate, _id(paciente))
    dados = {
        "periodo": periodo,
        "quantidade_cobrancas": totais["quantidade"],
        "total_cobrado": _dinheiro(totais["total_cobrado"]),
        "total_recebido": _dinheiro(totais["total_recebido"]),
        "total_em_aberto": _dinheiro(totais["total_em_aberto"]),
    }
    return _com_filtro(dados, paciente)


def _cobrancas_pendentes(argumentos: dict, ctx: Contexto) -> ResultadoFuncao:
    paciente = _filtro(argumentos, ctx)
    linhas = ctx.cobrancas.com_saldo_do_psicologo(ctx.psicologo_id, _id(paciente))
    total = sum((linha["saldo"] for linha in linhas), Decimal("0"))
    agregado = {"quantidade": len(linhas), "total_em_aberto": _dinheiro(total)}
    lista = [
        {
            "cobranca_id": str(linha["id"]),
            "paciente_id": str(linha["paciente_id"]),
            "paciente_nome": linha["paciente_nome"],
            "paciente_nome_social": linha["paciente_nome_social"],
            "atendimento_inicio": _local(linha["atendimento_inicio"], ctx),
            "valor": _dinheiro(linha["valor"]),
            "total_pago": _dinheiro(linha["total_pago"]),
            "saldo": _dinheiro(linha["saldo"]),
            "situacao": linha["situacao"],
            "data_vencimento": (
                linha["data_vencimento"].isoformat() if linha["data_vencimento"] else None
            ),
        }
        for linha in linhas
    ]
    resultado = _com_filtro(agregado, paciente)
    resultado.para_tela = {**resultado.para_tela, "cobrancas": lista}
    return resultado


def _horarios_livres(argumentos: dict, ctx: Contexto) -> ResultadoFuncao:
    de_data, ate_data, periodo = _datas(argumentos, ctx, "horarios_livres")
    if (ate_data - de_data).days + 1 > DIAS_MAXIMOS_HORARIOS_LIVRES:
        dados = {
            "periodo": periodo,
            "erro": f"O período máximo é de {DIAS_MAXIMOS_HORARIOS_LIVRES} dias.",
        }
        return ResultadoFuncao(para_modelo=dados, para_tela=dados)

    de, ate = _limites(de_data, ate_data, ctx)
    ocupados = [
        (linha["inicio"], linha["fim"])
        for linha in ctx.agendamentos.ocupados_no_periodo(ctx.psicologo_id, de, ate)
    ]
    livres = intervalos_livres(
        ctx.horarios.listar_por_psicologo(ctx.psicologo_id),
        ocupados, de_data, ate_data, ctx.agora, ctx.fuso,
    )
    dados = {
        "periodo": periodo,
        "horarios": [
            {"inicio": _local(inicio, ctx), "fim": _local(fim, ctx)} for inicio, fim in livres
        ],
    }
    return ResultadoFuncao(para_modelo=dados, para_tela=dados)


def _faltas_no_periodo(argumentos: dict, ctx: Contexto) -> ResultadoFuncao:
    paciente = _filtro(argumentos, ctx)
    de, ate, periodo = _periodo(argumentos, ctx, "faltas_no_periodo")
    faltas = {"com_cobranca": 0, "sem_cobranca": 0}
    cancelamentos = {"com_cobranca": 0, "sem_cobranca": 0}
    for linha in ctx.agendamentos.contar_faltas_e_cancelamentos_pelo_paciente(
        ctx.psicologo_id, de, ate, _id(paciente)
    ):
        grupo = faltas if linha["status"] == "falta" else cancelamentos
        grupo["com_cobranca" if linha["com_cobranca"] else "sem_cobranca"] += linha["total"]
    dados = {"periodo": periodo, "faltas": faltas, "cancelamentos_pelo_paciente": cancelamentos}
    return _com_filtro(dados, paciente)


def _sugerir_agendamento(argumentos: dict, ctx: Contexto) -> ResultadoFuncao:
    # O paciente vem antes dos outros argumentos: sem ele, o texto fixo pede a
    # citação, qualquer que seja o resto do pedido.
    if _sem_paciente(argumentos):
        return _texto_fixo(PACIENTE_NAO_INFORMADO, TEXTO_AGENDAMENTO_SEM_PACIENTE)
    paciente = _paciente_da_mencao(argumentos, ctx)
    if paciente is None:
        raise _SemPaciente()
    inicio = _data_hora(argumentos.get("inicio"), ctx)
    modalidade = argumentos.get("modalidade")
    if modalidade not in ("presencial", "online"):
        raise FalhaIa(MENSAGEM_RESPOSTA_INVALIDA)

    proposta_token = {
        "tipo": "agendamento",
        "paciente_id": str(paciente["id"]),
        "inicio": inicio.astimezone(timezone.utc).isoformat(),
        "modalidade": modalidade,
    }
    proposta_tela = {
        "tipo": "agendamento",
        "paciente_id": str(paciente["id"]),
        "paciente_nome": paciente["nome_completo"],
        "paciente_nome_social": paciente["nome_social"],
        "inicio": _local(inicio, ctx),
        "modalidade": modalidade,
    }
    return _com_sugestao(proposta_token, proposta_tela)


def _sugerir_cancelamento(argumentos: dict, ctx: Contexto) -> ResultadoFuncao:
    if _sem_paciente(argumentos):
        return _texto_fixo(PACIENTE_NAO_INFORMADO, TEXTO_CANCELAMENTO_SEM_PACIENTE)
    paciente = _paciente_da_mencao(argumentos, ctx)
    if paciente is None:
        raise _SemPaciente()
    inicio = _data_hora(argumentos.get("inicio"), ctx)
    agendamento = ctx.agendamentos.buscar_em_aberto_por_paciente_e_inicio(
        ctx.psicologo_id, str(paciente["id"]), inicio
    )
    if agendamento is None:
        return _sem_sugestao(AGENDAMENTO_NAO_ENCONTRADO)

    proposta_token = {"tipo": "cancelamento", "agendamento_id": str(agendamento["id"])}
    proposta_tela = {
        "tipo": "cancelamento",
        "agendamento_id": str(agendamento["id"]),
        "paciente_id": str(paciente["id"]),
        "paciente_nome": paciente["nome_completo"],
        "paciente_nome_social": paciente["nome_social"],
        "inicio": _local(agendamento["inicio"], ctx),
        "fim": _local(agendamento["fim"], ctx),
        "modalidade": agendamento["modalidade"],
        "status": agendamento["status"],
    }
    return _com_sugestao(proposta_token, proposta_tela)


_EXECUTORES = {
    "resumo_atendimentos": _resumo_atendimentos,
    "resumo_financeiro": _resumo_financeiro,
    "cobrancas_pendentes": _cobrancas_pendentes,
    "horarios_livres": _horarios_livres,
    "faltas_no_periodo": _faltas_no_periodo,
    "sugerir_agendamento": _sugerir_agendamento,
    "sugerir_cancelamento": _sugerir_cancelamento,
}


# --------------------------------------------------------------------------
# Apoio
# --------------------------------------------------------------------------


def _com_sugestao(proposta_token: dict, proposta_tela: dict) -> ResultadoFuncao:
    """O modelo só fica sabendo que a proposta foi enviada. A proposta vai para a tela."""
    return ResultadoFuncao(
        para_modelo={"situacao": ENVIADA_PARA_APROVACAO},
        para_tela={"situacao": ENVIADA_PARA_APROVACAO},
        proposta_token=proposta_token,
        proposta_tela=proposta_tela,
    )


def _sem_sugestao(situacao: str) -> ResultadoFuncao:
    return ResultadoFuncao(para_modelo={"situacao": situacao}, para_tela={"situacao": situacao})


def _texto_fixo(situacao: str, texto: str) -> ResultadoFuncao:
    """Sem paciente informado ou identificado: o texto é do backend, e o modelo não é
    chamado de novo."""
    return ResultadoFuncao(
        para_modelo={"situacao": situacao}, para_tela={"situacao": situacao}, texto_fixo=texto
    )


def _paciente_da_mencao(argumentos: dict, ctx: Contexto) -> dict | None:
    """Troca o marcador pelo paciente. Marcador fora do mapa: paciente não identificado."""
    marcador = argumentos.get("paciente")
    if not isinstance(marcador, str):
        raise FalhaIa(MENSAGEM_RESPOSTA_INVALIDA)
    paciente_id = ctx.mencoes.get(marcador.strip().lstrip("@").upper())
    if paciente_id is None:
        return None
    return ctx.pacientes.buscar_por_id(paciente_id)


def _ausente(valor) -> bool:
    """Ausente, null ou texto vazio (inclusive só com espaços)."""
    return valor is None or (isinstance(valor, str) and not valor.strip())


def _datas(argumentos: dict, ctx: Contexto, funcao: str) -> tuple[date, date, dict]:
    """As datas do período e o período para o resultado.

    Sem de e ate, vale o PERIODO_PADRAO da função, calculado no dia de hoje no
    fuso da clínica, e o nome dele vai em "padrao" (0.25.0). Só uma das duas
    datas informada continua resposta inválida.
    """
    padrao = None
    if _ausente(argumentos.get("de")) and _ausente(argumentos.get("ate")):
        padrao = PERIODO_PADRAO[funcao]
        de, ate = periodos_de_referencia(ctx.agora.astimezone(ctx.fuso).date())[padrao]
    else:
        try:
            de = date.fromisoformat(argumentos["de"])
            ate = date.fromisoformat(argumentos["ate"])
        except (KeyError, TypeError, ValueError) as erro:
            raise FalhaIa(MENSAGEM_RESPOSTA_INVALIDA) from erro
    if ate < de:
        raise FalhaIa(MENSAGEM_RESPOSTA_INVALIDA)
    return de, ate, {"de": de.isoformat(), "ate": ate.isoformat(), "padrao": padrao}


def _limites(de: date, ate: date, ctx: Contexto) -> tuple[datetime, datetime]:
    """Datas inclusivas no fuso da clínica viram o intervalo semiaberto da D-E6-8."""
    return (
        datetime.combine(de, time(0), tzinfo=ctx.fuso),
        datetime.combine(ate + timedelta(days=1), time(0), tzinfo=ctx.fuso),
    )


def _periodo(argumentos: dict, ctx: Contexto, funcao: str) -> tuple[datetime, datetime, dict]:
    de, ate, periodo = _datas(argumentos, ctx, funcao)
    inicio, fim = _limites(de, ate, ctx)
    return inicio, fim, periodo


def _data_hora(texto, ctx: Contexto) -> datetime:
    try:
        valor = datetime.fromisoformat(texto)
    except (TypeError, ValueError) as erro:
        raise FalhaIa(MENSAGEM_RESPOSTA_INVALIDA) from erro
    return valor if valor.tzinfo is not None else valor.replace(tzinfo=ctx.fuso)


def _local(momento: datetime, ctx: Contexto) -> str:
    return momento.astimezone(ctx.fuso).isoformat()


def _dinheiro(valor: Decimal) -> str:
    return f"{Decimal(valor):.2f}"
