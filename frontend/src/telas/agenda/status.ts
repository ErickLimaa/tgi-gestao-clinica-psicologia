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
  fundo: string;
  texto: string;
  borda: string;
  /** Cancelados: borda tracejada e sem preenchimento. */
  tracejado: boolean;
}

// Texto branco com pelo menos 4,5:1 sobre cada fundo; os cancelados usam
// fundo claro e o texto escuro da marca.
const CANCELADO: CoresSituacao = { fundo: "#F1F3F4", texto: "#101D2B", borda: "#6B7280", tracejado: true };

export const CORES_SITUACAO: Record<Situacao, CoresSituacao> = {
  agendado: { fundo: "#207A71", texto: "#FFFFFF", borda: "#207A71", tracejado: false },
  confirmado: { fundo: "#1565C0", texto: "#FFFFFF", borda: "#1565C0", tracejado: false },
  realizado: { fundo: "#5F7A76", texto: "#FFFFFF", borda: "#5F7A76", tracejado: false },
  falta: { fundo: "#B85C00", texto: "#FFFFFF", borda: "#B85C00", tracejado: false },
  cancelado_paciente: CANCELADO,
  cancelado_profissional: CANCELADO,
};

export const ROTULO_MODALIDADE = { presencial: "Presencial", online: "Online" } as const;

/** agendado e confirmado podem mudar; os demais são finais (V8). */
export function emAberto(agendamento: Pick<Agendamento, "status">): boolean {
  return agendamento.status === "agendado" || agendamento.status === "confirmado";
}
