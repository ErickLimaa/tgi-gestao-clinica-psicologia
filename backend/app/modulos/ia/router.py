"""Rotas do assistente de IA.

A pergunta é toda do ServicoAssistente, inclusive as chamadas ao Groq, cada
uma com a transação já efetivada.

A aprovação de uma sugestão é orquestrada aqui, como na Etapa 10 (D-E10-6),
porque o serviço da IA não pode importar o serviço da agenda. Os três passos
usam a mesma conexão e, portanto, a mesma transação:

1. o ServicoAssistente bloqueia a sugestão (FOR UPDATE), confere o autor, o
   resultado pendente e o token, e decide entre aprovado e aprovado com edição;
2. o ServicoAgenda, o mesmo do formulário, cria ou cancela o agendamento, com
   as mesmas validações e permissões e com origem assistente_ia na auditoria;
3. o ServicoAssistente grava a decisão e a auditoria dela.

Se a agenda recusar, por exemplo por horário ocupado, o erro desfaz a
transação inteira, e a sugestão continua pendente. Depois do commit, o envio
ao Google segue o mesmo caminho do formulário.
"""

from __future__ import annotations

from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, Request

from app.base.servico import UsuarioLogado
from app.db import Conexao
from app.modulos.agenda.router import sincronizar_com_google
from app.modulos.agenda.schemas import AgendamentoCriar
from app.modulos.agenda.servico import ServicoAgenda
from app.modulos.ia.groq import ClienteIa, obter_cliente_http_ia
from app.modulos.ia.schemas import (
    Aprovacao,
    PerguntaCriar,
    RespostaAprovacao,
    RespostaDescarte,
    RespostaPergunta,
)
from app.modulos.ia.servico import ServicoAssistente
from app.modulos.integracoes.google import obter_cliente_http
from app.seguranca.acesso import ip_da_requisicao, usuario_atual

router = APIRouter(prefix="/api/ia", tags=["assistente de IA"])


@router.post("/perguntas", response_model=RespostaPergunta)
def perguntar(
    conexao: Conexao,
    dados: PerguntaCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    http: httpx.Client = Depends(obter_cliente_http_ia),
):
    """Uma pergunta sobre agenda ou finanças, com os pacientes mencionados como @P1 e o
    mapa `mencoes`. Só o psicólogo. Nada da pergunta nem da resposta é guardado."""
    servico = ServicoAssistente(
        conexao, usuario, ip_da_requisicao(request), ia=ClienteIa.da_configuracao(http)
    )
    return servico.perguntar(dados)


@router.post("/sugestoes/{interacao_id}/aprovar", response_model=RespostaAprovacao)
def aprovar(
    conexao: Conexao,
    interacao_id: UUID,
    dados: Aprovacao,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
    http: httpx.Client = Depends(obter_cliente_http),
):
    """Aprova a sugestão, com ou sem edição, pelo mesmo caminho do formulário da agenda.
    No cancelamento pelo paciente, `cobrar` é obrigatório: a IA nunca decide cobrança."""
    ip = ip_da_requisicao(request)
    assistente = ServicoAssistente(conexao, usuario, ip)
    resultado = assistente.conferir_aprovacao(str(interacao_id), dados)

    agenda = ServicoAgenda(conexao, usuario, ip, origem="assistente_ia")
    if dados.tipo == "agendamento":
        criado = agenda.criar(AgendamentoCriar(
            paciente_id=dados.paciente_id,
            psicologo_id=UUID(usuario.id),
            inicio=dados.inicio,
            fim=dados.fim,
            modalidade=dados.modalidade,
        ))
        agendamento_id = str(criado["id"])
    else:
        agendamento_id = str(dados.agendamento_id)
        agenda.cancelar(
            agendamento_id,
            dados.origem,
            cobrar=dados.cobrar,
            valor=dados.valor,
            data_vencimento=dados.data_vencimento,
        )

    assistente.registrar_decisao(str(interacao_id), resultado)
    agendamento = sincronizar_com_google(agenda, http, [agendamento_id])[0]
    return {"interacao_id": interacao_id, "resultado": resultado, "agendamento": agendamento}


@router.post("/sugestoes/{interacao_id}/descartar", response_model=RespostaDescarte)
def descartar(
    conexao: Conexao,
    interacao_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Descarta a sugestão. Só quem pediu, só enquanto pendente, mesmo com o token vencido."""
    decidida = ServicoAssistente(conexao, usuario, ip_da_requisicao(request)).descartar(
        str(interacao_id)
    )
    return {"interacao_id": decidida["id"], "resultado": decidida["resultado"]}
