// Rótulos e cores das situações da cobrança, das formas de pagamento e dos
// motivos de cancelamento. Os valores são os do banco. A cor nunca vem
// sozinha: o rótulo aparece sempre junto.

import type { Cobranca, FormaPagamento, MotivoCancelamentoCobranca, SituacaoCobranca } from "../../api/tipos";

export const ROTULO_SITUACAO_COBRANCA: Record<SituacaoCobranca, string> = {
  pendente: "Pendente",
  parcial: "Parcial",
  quitada: "Quitada",
  cancelada: "Cancelada",
};

/** Cores do rótulo, com texto a pelo menos 4,5:1 sobre o fundo (tema.test.ts). */
export const CORES_SITUACAO_COBRANCA: Record<SituacaoCobranca, { fundo: string; texto: string }> = {
  pendente: { fundo: "#B85C00", texto: "#FFFFFF" },
  parcial: { fundo: "#1565C0", texto: "#FFFFFF" },
  quitada: { fundo: "#207A71", texto: "#FFFFFF" },
  cancelada: { fundo: "#F1F3F4", texto: "#101D2B" },
};

export const CORES_VENCIDA = { fundo: "#C62828", texto: "#FFFFFF" };

export const FORMAS_PAGAMENTO: { valor: FormaPagamento; rotulo: string }[] = [
  { valor: "pix", rotulo: "Pix" },
  { valor: "dinheiro", rotulo: "Dinheiro" },
  { valor: "cartao_debito", rotulo: "Cartão de débito" },
  { valor: "cartao_credito", rotulo: "Cartão de crédito" },
  { valor: "transferencia", rotulo: "Transferência" },
];

export const ROTULO_FORMA = Object.fromEntries(
  FORMAS_PAGAMENTO.map(({ valor, rotulo }) => [valor, rotulo]),
) as Record<FormaPagamento, string>;

export const MOTIVOS_CANCELAMENTO_COBRANCA: { valor: MotivoCancelamentoCobranca; rotulo: string }[] = [
  { valor: "isencao", rotulo: "Isenção" },
  { valor: "cancelamento_no_prazo", rotulo: "Cancelamento no prazo" },
  { valor: "cancelamento_pelo_profissional", rotulo: "Cancelamento pelo profissional" },
  { valor: "erro_lancamento", rotulo: "Erro de lançamento" },
  { valor: "outro", rotulo: "Outro" },
];

export const ROTULO_MOTIVO_CANCELAMENTO = Object.fromEntries(
  MOTIVOS_CANCELAMENTO_COBRANCA.map(({ valor, rotulo }) => [valor, rotulo]),
) as Record<MotivoCancelamentoCobranca, string>;

/**
 * Vencida: vencimento antes de hoje (no fuso da clínica) e ainda com saldo,
 * a mesma condição do filtro `vencidas` do backend. `hoje` como "2026-10-06".
 */
export function estaVencida(cobranca: Pick<Cobranca, "data_vencimento" | "situacao">, hoje: string): boolean {
  return (
    cobranca.data_vencimento !== null &&
    cobranca.data_vencimento < hoje &&
    (cobranca.situacao === "pendente" || cobranca.situacao === "parcial")
  );
}
