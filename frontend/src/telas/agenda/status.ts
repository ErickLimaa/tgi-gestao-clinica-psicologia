// Rótulos e cores dos status do agendamento (DF3-10). A cor nunca vem sozinha:
// o texto do status aparece no detalhe e no rótulo acessível do evento.

import type { Agendamento } from "../../api/tipos";

export type Situacao =
  | "agendado"
  | "confirmado"
  | "realizado"
  | "falta"
  | "cancelado_paciente"
  | "cancelado_profissional";

export function situacaoDe(agendamento: Pick<Agendamento, "status" | "origem_cancelamento">): Situacao {
  if (agendamento.status === "cancelado") {
    return agendamento.origem_cancelamento === "paciente" ? "cancelado_paciente" : "cancelado_profissional";
  }
  return agendamento.status;
}

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  agendado: "Agendado",
  confirmado: "Confirmado",
  realizado: "Realizado",
  falta: "Falta",
  cancelado_paciente: "Cancelado pelo paciente",
  cancelado_profissional: "Cancelado pelo profissional",
};

export interface CoresSituacao {
  /** Cor forte do status: fundo do rótulo no detalhe, faixa do cartão e legenda. */
  fundo: string;
  /** Texto sobre a cor forte, no rótulo do detalhe. */
  texto: string;
  borda: string;
  /** Fundo claro do cartão no calendário (DF3.1-1). */
  claro: string;
  /** Cancelados: borda tracejada e sem preenchimento. */
  tracejado: boolean;
}

/**
 * Texto do cartão no calendário, sobre os fundos claros (DF3.1-1). A cor do
 * status fica só na faixa e na legenda: escrito na cor do status, o texto não
 * passa dos 4,5:1 sobre o fundo claro (cerca de 4,46:1 no agendado).
 */
export const TEXTO_CARTAO = "#101D2B";

/** Fundo do dia de hoje no calendário: verde-claro da marca (DF3.1-1). */
export const FUNDO_HOJE = "#E6F4F2";

// Texto branco com pelo menos 4,5:1 sobre cada cor forte; os cancelados usam
// fundo claro e o texto escuro da marca. O tema.test.ts confere tudo.
const CANCELADO: CoresSituacao = {
  fundo: "#F1F3F4",
  texto: "#101D2B",
  borda: "#6B7280",
  claro: "transparent",
  tracejado: true,
};

export const CORES_SITUACAO: Record<Situacao, CoresSituacao> = {
  agendado: { fundo: "#207A71", texto: "#FFFFFF", borda: "#207A71", claro: "#E3F2F0", tracejado: false },
  confirmado: { fundo: "#1565C0", texto: "#FFFFFF", borda: "#1565C0", claro: "#E3EEFA", tracejado: false },
  realizado: { fundo: "#5F7A76", texto: "#FFFFFF", borda: "#5F7A76", claro: "#ECF0EF", tracejado: false },
  falta: { fundo: "#B85C00", texto: "#FFFFFF", borda: "#B85C00", claro: "#FBEEDF", tracejado: false },
  cancelado_paciente: CANCELADO,
  cancelado_profissional: CANCELADO,
};

/** Itens da legenda, na ordem do desenho. Os dois cancelados viram um só. */
export const LEGENDA: { rotulo: string; cores: CoresSituacao }[] = [
  { rotulo: "Agendado", cores: CORES_SITUACAO.agendado },
  { rotulo: "Confirmado", cores: CORES_SITUACAO.confirmado },
  { rotulo: "Realizado", cores: CORES_SITUACAO.realizado },
  { rotulo: "Falta", cores: CORES_SITUACAO.falta },
  { rotulo: "Cancelado", cores: CANCELADO },
];

export const ROTULO_MODALIDADE = { presencial: "Presencial", online: "Online" } as const;

/** agendado e confirmado podem mudar; os demais são finais (V8). */
export function emAberto(agendamento: Pick<Agendamento, "status">): boolean {
  return agendamento.status === "agendado" || agendamento.status === "confirmado";
}
