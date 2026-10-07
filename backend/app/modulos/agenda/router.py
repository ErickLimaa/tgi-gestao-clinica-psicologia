"""Rotas da agenda.

Apenas recebem a requisição e chamam os serviços. Todas exigem login. Quem
pode o quê é decidido no ServicoAgenda, porque depende do agendamento.

Nas rotas que mudam o Google (criar, série, alterar e cancelar), o router
orquestra dois serviços, com um commit entre eles (D-E10-6):

1. o ServicoAgenda grava no banco;
2. efetivar() faz o commit, e a transação fica fechada;
3. só então o ServicoIntegracaoGoogle chama o Google (regra 5 e D-E10-3);
4. o agendamento é relido, porque a gravação do envio muda o atualizado_em
   (D-E10-9), e a resposta leva o campo google.

O commit da dependência da conexão acontece só depois de a função da rota
terminar. Por isso ele não serve aqui: chamar o Google dentro da rota, sem o
efetivar(), seria chamar antes do commit.
"""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, Request, status

from app.base.servico import UsuarioLogado
from app.db import Conexao
from app.modulos.agenda.schemas import (
    AgendamentoAlterar,
    AgendamentoCriar,
    AgendamentoListado,
    AgendamentoResposta,
    CancelamentoCriar,
    FaltaCriar,
    IntervaloLivre,
    RealizadoCriar,
    SerieCriar,
    Status,
)
from app.modulos.agenda.servico import ServicoAgenda
from app.modulos.integracoes.google import ClienteGoogle, obter_cliente_http
from app.modulos.integracoes.servico import ServicoIntegracaoGoogle
from app.seguranca.acesso import ip_da_requisicao, usuario_atual

router = APIRouter(prefix="/api/agendamentos", tags=["agenda"])
# Horários livres ficam sob o psicólogo, ao lado da grade (/api/usuarios/{id}/horarios),
# mas o cálculo é da agenda. Por isso um segundo router, com prefixo /api, como o
# do financeiro faz com a sugestão de cobrança.
router_horarios_livres = APIRouter(prefix="/api", tags=["agenda"])


def _servico(conexao, usuario: UsuarioLogado, request: Request) -> ServicoAgenda:
    return ServicoAgenda(conexao, usuario, ip_da_requisicao(request))


def sincronizar_com_google(
    agenda: ServicoAgenda,
    http: httpx.Client,
    agendamento_ids: list[str],
    *,
    psicologo_anterior_id: str | None = None,
) -> list[dict]:
    """Commit, envio ao Google e releitura. Devolve os agendamentos com o campo google.

    Também usada pela aprovação de sugestões do assistente de IA (Etapa 11),
    que passa pelo mesmo caminho do formulário.
    """
    agenda.efetivar()
    integracao = ServicoIntegracaoGoogle(
        agenda.conexao, agenda.usuario, agenda.ip, google=ClienteGoogle.da_configuracao(http)
    )
    situacoes = integracao.sincronizar_agendamentos(
        agendamento_ids, psicologo_anterior_id=psicologo_anterior_id
    )
    return [
        {**agenda.obter(agendamento_id), "google": situacoes[agendamento_id]}
        for agendamento_id in agendamento_ids
    ]


@router.get("", response_model=list[AgendamentoListado])
def listar(
    conexao: Conexao,
    request: Request,
    psicologo_id: UUID | None = None,
    paciente_id: UUID | None = None,
    status: Status | None = None,
    de: datetime | None = None,
    ate: datetime | None = None,
    sem_sessao: bool = False,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Lista por início. O período é semiaberto: início a partir de `de` e antes de `ate`.
    Data e hora sem fuso são lidas no fuso da clínica. Cada item traz o nome completo
    e o nome social do paciente (DF3-6) e o `sessao_id`, só para o psicólogo do
    agendamento (nulo para os outros). `sem_sessao=true` traz só os agendamentos do
    psicólogo logado que ainda não têm sessão."""
    return _servico(conexao, usuario, request).listar(
        psicologo_id=str(psicologo_id) if psicologo_id else None,
        paciente_id=str(paciente_id) if paciente_id else None,
        status=status,
        de=de,
        ate=ate,
        sem_sessao=sem_sessao,
    )


@router.post("", response_model=AgendamentoResposta, status_code=status.HTTP_201_CREATED)
def criar(
    conexao: Conexao,
    dados: AgendamentoCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    http: httpx.Client = Depends(obter_cliente_http),
):
    """Cria um agendamento. Sem `fim`, usa a duração da configuração do psicólogo.
    O campo `google` informa o envio ao Google Calendar."""
    agenda = _servico(conexao, usuario, request)
    criado = agenda.criar(dados)
    return sincronizar_com_google(agenda, http, [str(criado["id"])])[0]


@router.post(
    "/recorrentes",
    response_model=list[AgendamentoResposta],
    status_code=status.HTTP_201_CREATED,
)
def criar_serie(
    conexao: Conexao,
    dados: SerieCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    http: httpx.Client = Depends(obter_cliente_http),
):
    """Cria uma série semanal ou quinzenal. Se alguma data tiver problema, nenhuma é
    gravada, e a resposta lista cada data com o motivo. Cada ocorrência vira um evento
    avulso no Google."""
    agenda = _servico(conexao, usuario, request)
    criados = agenda.criar_serie(dados)
    return sincronizar_com_google(agenda, http, [str(criado["id"]) for criado in criados])


@router.get("/{agendamento_id}", response_model=AgendamentoResposta)
def obter(
    conexao: Conexao,
    agendamento_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Detalhe do agendamento."""
    return _servico(conexao, usuario, request).obter(str(agendamento_id))


@router.patch("/{agendamento_id}", response_model=AgendamentoResposta)
def alterar(
    conexao: Conexao,
    agendamento_id: UUID,
    dados: AgendamentoAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    http: httpx.Client = Depends(obter_cliente_http),
):
    """Altera horário, modalidade, paciente ou psicólogo."""
    agenda = _servico(conexao, usuario, request)
    alterado, psicologo_anterior_id = agenda.alterar(str(agendamento_id), dados)
    trocou = psicologo_anterior_id != str(alterado["psicologo_id"])
    return sincronizar_com_google(
        agenda, http, [str(agendamento_id)],
        psicologo_anterior_id=psicologo_anterior_id if trocou else None,
    )[0]


@router.post("/{agendamento_id}/confirmar", response_model=AgendamentoResposta)
def confirmar(
    conexao: Conexao,
    agendamento_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Confirma o agendamento. Nada muda no Google."""
    return _servico(conexao, usuario, request).confirmar(str(agendamento_id))


@router.post("/{agendamento_id}/cancelar", response_model=AgendamentoResposta)
def cancelar(
    conexao: Conexao,
    agendamento_id: UUID,
    dados: CancelamentoCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    http: httpx.Client = Depends(obter_cliente_http),
):
    """Cancela. O evento sai do Google.

    Pelo paciente, só o psicólogo do atendimento, com `cobrar` obrigatório; com
    `cobrar` verdadeiro, cria a cobrança. Pelo profissional, nunca há cobrança.
    """
    agenda = _servico(conexao, usuario, request)
    agenda.cancelar(
        str(agendamento_id),
        dados.origem,
        cobrar=dados.cobrar,
        valor=dados.valor,
        data_vencimento=dados.data_vencimento,
    )
    return sincronizar_com_google(agenda, http, [str(agendamento_id)])[0]


@router.post("/{agendamento_id}/realizado", response_model=AgendamentoResposta)
def marcar_realizado(
    conexao: Conexao,
    agendamento_id: UUID,
    request: Request,
    dados: RealizadoCriar | None = None,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Marca o atendimento como realizado e cria a cobrança. Só o psicólogo do atendimento.

    Sem `valor`, vale o valor acordado do paciente. Nada muda no Google.
    """
    dados = dados or RealizadoCriar()
    return _servico(conexao, usuario, request).marcar_realizado(
        str(agendamento_id), valor=dados.valor, data_vencimento=dados.data_vencimento
    )


@router.post("/{agendamento_id}/falta", response_model=AgendamentoResposta)
def marcar_falta(
    conexao: Conexao,
    agendamento_id: UUID,
    dados: FaltaCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Marca falta do paciente, com a decisão de cobrança. Só o psicólogo do atendimento.

    Com `cobrar` falso, nenhuma cobrança é criada, nem depois (V1). Nada muda no Google.
    """
    return _servico(conexao, usuario, request).marcar_falta(
        str(agendamento_id),
        cobrar=dados.cobrar,
        valor=dados.valor,
        data_vencimento=dados.data_vencimento,
    )


@router_horarios_livres.get(
    "/usuarios/{psicologo_id}/horarios-livres", response_model=list[IntervaloLivre]
)
def listar_horarios_livres(
    conexao: Conexao,
    psicologo_id: UUID,
    data: date,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Intervalos livres do psicólogo na data, no fuso da clínica: a grade, menos os
    agendamentos não cancelados, menos o que já passou. O mesmo cálculo do assistente.
    Qualquer usuário logado lê. Sem dado de paciente."""
    return _servico(conexao, usuario, request).horarios_livres(str(psicologo_id), data)
