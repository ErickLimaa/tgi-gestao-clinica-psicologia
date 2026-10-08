// Funções puras da grade de horários (DF6-2). Dia da semana ISO 8601:
// 1 = segunda, 7 = domingo, como no backend.

import type { HorarioAtendimento } from "../../api/tipos";

export const DIAS_DA_SEMANA = [
  { numero: 1, nome: "Segunda-feira" },
  { numero: 2, nome: "Terça-feira" },
  { numero: 3, nome: "Quarta-feira" },
  { numero: 4, nome: "Quinta-feira" },
  { numero: 5, nome: "Sexta-feira" },
  { numero: 6, nome: "Sábado" },
  { numero: 7, nome: "Domingo" },
] as const;

/** "08:00:00" vira "08:00". */
export function horaCurta(hora: string): string {
  return hora.slice(0, 5);
}

export function nomeDoDia(numero: number): string {
  return DIAS_DA_SEMANA.find((dia) => dia.numero === numero)?.nome ?? "";
}

/** "Segunda-feira, 08:00 às 12:00". */
export function textoDoBloco(bloco: Pick<HorarioAtendimento, "dia_semana" | "hora_inicio" | "hora_fim">): string {
  return `${nomeDoDia(bloco.dia_semana)}, ${horaCurta(bloco.hora_inicio)} às ${horaCurta(bloco.hora_fim)}`;
}

/** Os blocos de cada dia, de 1 a 7, em ordem de início. */
export function agruparPorDia(blocos: HorarioAtendimento[]): Map<number, HorarioAtendimento[]> {
  const grupos = new Map<number, HorarioAtendimento[]>(DIAS_DA_SEMANA.map(({ numero }) => [numero, []]));
  for (const bloco of blocos) {
    grupos.get(bloco.dia_semana)?.push(bloco);
  }
  for (const lista of grupos.values()) {
    lista.sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));
  }
  return grupos;
}
