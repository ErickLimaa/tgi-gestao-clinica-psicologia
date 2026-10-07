// Rotas do financeiro (Etapa 8). Valores sempre em texto, como "150.50", sem
// passar por número decimal (regra 8 e DF5-2).

import { requisicao } from "./cliente";
import type {
  Cobranca,
  CobrancaDetalhe,
  FormaPagamento,
  MotivoCancelamentoCobranca,
  Pagamento,
  SituacaoCobranca,
} from "./tipos";

export interface FiltroCobrancas {
  paciente_id?: string;
  /** Para a secretária; o psicólogo recebe só as próprias, de qualquer jeito. */
  psicologo_id?: string;
  situacao?: SituacaoCobranca;
  /** Pendentes e parciais com vencimento antes de hoje. */
  vencidas?: boolean;
  /** Período do atendimento, semiaberto, com deslocamento (D-E6-8). */
  de?: string;
  ate?: string;
}

export function listarCobrancas(filtro: FiltroCobrancas, sinal?: AbortSignal): Promise<Cobranca[]> {
  const parametros = new URLSearchParams();
  for (const [chave, valor] of Object.entries(filtro)) {
    if (valor !== undefined) {
      parametros.set(chave, String(valor));
    }
  }
  const consulta = parametros.toString();
  return requisicao<Cobranca[]>("GET", `/api/cobrancas${consulta ? `?${consulta}` : ""}`, { sinal });
}

export function obterCobranca(id: string, sinal?: AbortSignal): Promise<CobrancaDetalhe> {
  return requisicao<CobrancaDetalhe>("GET", `/api/cobrancas/${id}`, { sinal });
}

/** Valor (só o psicólogo do atendimento) ou vencimento, com o atualizado_em lido. */
export function alterarCobranca(
  id: string,
  dados: { valor?: string; data_vencimento?: string | null; atualizado_em: string },
): Promise<CobrancaDetalhe> {
  return requisicao<CobrancaDetalhe>("PATCH", `/api/cobrancas/${id}`, { corpo: dados });
}

/** Definitivo. Só o psicólogo do atendimento, e só sem pagamentos. */
export function cancelarCobranca(id: string, motivo: MotivoCancelamentoCobranca): Promise<CobrancaDetalhe> {
  return requisicao<CobrancaDetalhe>("POST", `/api/cobrancas/${id}/cancelar`, { corpo: { motivo } });
}

export function registrarPagamento(
  cobrancaId: string,
  dados: { valor: string; data_pagamento: string; forma_pagamento: FormaPagamento },
): Promise<Pagamento> {
  return requisicao<Pagamento>("POST", `/api/cobrancas/${cobrancaId}/pagamentos`, { corpo: dados });
}

/** Só data e forma (V3). Valor errado se corrige excluindo e lançando de novo. */
export function corrigirPagamento(
  id: string,
  dados: { data_pagamento: string; forma_pagamento: FormaPagamento; atualizado_em: string },
): Promise<Pagamento> {
  return requisicao<Pagamento>("PATCH", `/api/pagamentos/${id}`, { corpo: dados });
}

/** Responde 204. */
export function excluirPagamento(id: string): Promise<void> {
  return requisicao<void>("DELETE", `/api/pagamentos/${id}`);
}
