"""Rotas do financeiro. Apenas recebem a requisição e chamam o ServicoFinanceiro.

Não existe rota para criar cobrança: ela nasce só pelas transições da agenda.
A sugestão de cobrança fica aqui, com o caminho do agendamento, porque é uma
consulta do financeiro sobre ele (D-E8-3).
"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Request, status

from app.base.servico import UsuarioLogado
from app.db import Conexao
from app.modulos.financeiro.schemas import (
    CobrancaAlterar,
    CobrancaCancelar,
    CobrancaDetalhe,
    CobrancaResposta,
    PagamentoAlterar,
    PagamentoCriar,
    PagamentoResposta,
    Situacao,
    SugestaoResposta,
)
from app.modulos.financeiro.servico import ServicoFinanceiro
from app.seguranca.acesso import ip_da_requisicao, usuario_atual

router = APIRouter(prefix="/api", tags=["financeiro"])


def _servico(conexao, usuario: UsuarioLogado, request: Request) -> ServicoFinanceiro:
    return ServicoFinanceiro(conexao, usuario, ip_da_requisicao(request))


@router.get("/agendamentos/{agendamento_id}/sugestao-cobranca", response_model=SugestaoResposta)
def sugerir_cobranca(
    conexao: Conexao,
    agendamento_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Sugestão para a falta e para o cancelamento pelo paciente. Nunca decide nada."""
    return _servico(conexao, usuario, request).sugerir(str(agendamento_id))


# --------------------------------------------------------------------------
# Cobranças
# --------------------------------------------------------------------------


@router.get("/cobrancas", response_model=list[CobrancaResposta])
def listar_cobrancas(
    conexao: Conexao,
    request: Request,
    paciente_id: UUID | None = None,
    psicologo_id: UUID | None = None,
    situacao: Situacao | None = None,
    vencidas: bool | None = None,
    de: datetime | None = None,
    ate: datetime | None = None,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Lista pela data do atendimento. O período do atendimento é semiaberto.

    `vencidas=true` traz só as pendentes ou parciais com vencimento antes de hoje.
    O psicólogo vê só as próprias, mesmo enviando outro `psicologo_id`.
    """
    return _servico(conexao, usuario, request).listar(
        paciente_id=str(paciente_id) if paciente_id else None,
        psicologo_id=str(psicologo_id) if psicologo_id else None,
        situacao=situacao,
        vencidas=vencidas,
        de=de,
        ate=ate,
    )


@router.get("/cobrancas/{cobranca_id}", response_model=CobrancaDetalhe)
def obter_cobranca(
    conexao: Conexao,
    cobranca_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Cobrança com a situação calculada e a lista de pagamentos."""
    return _servico(conexao, usuario, request).obter(str(cobranca_id))


@router.patch("/cobrancas/{cobranca_id}", response_model=CobrancaDetalhe)
def alterar_cobranca(
    conexao: Conexao,
    cobranca_id: UUID,
    dados: CobrancaAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Valor (só o psicólogo do atendimento) e data de vencimento."""
    return _servico(conexao, usuario, request).alterar(str(cobranca_id), dados)


@router.post("/cobrancas/{cobranca_id}/cancelar", response_model=CobrancaDetalhe)
def cancelar_cobranca(
    conexao: Conexao,
    cobranca_id: UUID,
    dados: CobrancaCancelar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Cancela, de forma definitiva. Só o psicólogo do atendimento, e só sem pagamentos."""
    return _servico(conexao, usuario, request).cancelar(str(cobranca_id), dados.motivo)


# --------------------------------------------------------------------------
# Pagamentos
# --------------------------------------------------------------------------


@router.post(
    "/cobrancas/{cobranca_id}/pagamentos",
    response_model=PagamentoResposta,
    status_code=status.HTTP_201_CREATED,
)
def registrar_pagamento(
    conexao: Conexao,
    cobranca_id: UUID,
    dados: PagamentoCriar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Registra um pagamento, parcial ou total, sem passar do saldo."""
    return _servico(conexao, usuario, request).registrar_pagamento(str(cobranca_id), dados)


@router.patch("/pagamentos/{pagamento_id}", response_model=PagamentoResposta)
def alterar_pagamento(
    conexao: Conexao,
    pagamento_id: UUID,
    dados: PagamentoAlterar,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Corrige data e forma. O valor não muda: exclua e registre de novo."""
    return _servico(conexao, usuario, request).alterar_pagamento(str(pagamento_id), dados)


@router.delete("/pagamentos/{pagamento_id}", status_code=status.HTTP_204_NO_CONTENT)
def excluir_pagamento(
    conexao: Conexao,
    pagamento_id: UUID,
    request: Request,
    usuario: UsuarioLogado = Depends(usuario_atual),
):
    """Exclui o pagamento de verdade, com registro na auditoria."""
    _servico(conexao, usuario, request).excluir_pagamento(str(pagamento_id))
