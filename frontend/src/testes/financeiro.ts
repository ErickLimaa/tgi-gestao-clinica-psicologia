// Cobranças de exemplo para os testes do financeiro. Os dados são inventados.

import type { Cobranca, CobrancaDetalhe, PagamentoDetalhado } from "../api/tipos";
import { PSICOLOGA, SECRETARIA } from "./auxiliares";
import { ADULTO } from "./pacientes";

export const PSICOLOGO_OUTRO = { id: "00000000-0000-0000-0000-000000000004", nome: "Bruno Psicólogo" };

export function cobranca(dados: Partial<Cobranca> = {}): Cobranca {
  return {
    id: "77777777-0000-0000-0000-000000000001",
    agendamento_id: "cccccccc-0000-0000-0000-000000000002",
    atendimento_inicio: "2026-10-06T10:00:00-03:00",
    status_agendamento: "realizado",
    paciente: { id: ADULTO.id, nome: ADULTO.nome_completo, nome_social: null },
    psicologo: { id: PSICOLOGA.id, nome: PSICOLOGA.nome },
    valor: "150.00",
    total_pago: "0.00",
    saldo: "150.00",
    situacao: "pendente",
    data_vencimento: "2026-10-20",
    cancelada: false,
    motivo_cancelamento: null,
    criado_em: "2026-10-06T11:00:00-03:00",
    atualizado_em: "2026-10-06T11:00:00-03:00",
    ...dados,
  };
}

export function pagamento(dados: Partial<PagamentoDetalhado> = {}): PagamentoDetalhado {
  return {
    id: "66666666-0000-0000-0000-000000000001",
    cobranca_id: "77777777-0000-0000-0000-000000000001",
    valor: "50.00",
    data_pagamento: "2026-10-06",
    forma_pagamento: "pix",
    registrado_por: SECRETARIA.id,
    registrado_por_nome: SECRETARIA.nome,
    criado_em: "2026-10-06T12:00:00-03:00",
    atualizado_em: "2026-10-06T12:00:00-03:00",
    ...dados,
  };
}

export function detalhe(dados: Partial<Cobranca> = {}, pagamentos: PagamentoDetalhado[] = []): CobrancaDetalhe {
  return { ...cobranca(dados), pagamentos };
}

/** Parcial: 50,00 pagos de 150,00. */
export const PARCIAL = detalhe({ total_pago: "50.00", saldo: "100.00", situacao: "parcial" }, [pagamento()]);
