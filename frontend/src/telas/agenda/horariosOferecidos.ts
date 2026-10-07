// Horários de início oferecidos no formulário (DF3.1-3), a partir dos
// intervalos livres que o backend calcula (o mesmo cálculo do assistente).
// Só os inícios em :00 e :30 em que a sessão inteira, com a duração em uso,
// cabe num intervalo livre. Tudo em hora de relógio da clínica (DF3-1). É só
// ajuda: quem confere grade e sobreposição é o backend.

import type { HorarioAtendimento, IntervaloLivre } from "../../api/tipos";
import { paraRelogio, somarMinutos } from "../../utilitarios/relogio";

/** Intervalo [inicio, fim) em hora de relógio, como "2026-10-08T08:00:00". */
export interface Intervalo {
  inicio: string;
  fim: string;
}

export const PASSO_MINUTOS = 30;

export function intervalosDoRelogio(livres: IntervaloLivre[]): Intervalo[] {
  return livres.map((livre) => ({ inicio: paraRelogio(livre.inicio), fim: paraRelogio(livre.fim) }));
}

/** Dia da semana ISO (1 = segunda) de uma data pura. */
export function diaIso(data: string): number {
  const [ano, mes, dia] = data.split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay() || 7;
}

/** Os blocos da grade naquela data, em hora de relógio. */
export function blocosDoDia(horarios: HorarioAtendimento[], data: string): Intervalo[] {
  return horarios
    .filter((horario) => horario.dia_semana === diaIso(data))
    .map((horario) => ({ inicio: `${data}T${horario.hora_inicio}`, fim: `${data}T${horario.hora_fim}` }))
    .sort((a, b) => a.inicio.localeCompare(b.inicio));
}

function juntar(intervalos: Intervalo[]): Intervalo[] {
  const ordenados = [...intervalos].sort((a, b) => a.inicio.localeCompare(b.inicio));
  const resultado: Intervalo[] = [];
  for (const atual of ordenados) {
    const ultimo = resultado[resultado.length - 1];
    if (ultimo && atual.inicio <= ultimo.fim) {
      ultimo.fim = atual.fim > ultimo.fim ? atual.fim : ultimo.fim;
    } else {
      resultado.push({ ...atual });
    }
  }
  return resultado;
}

/**
 * Na edição, o próprio agendamento não bloqueia a si mesmo: o intervalo atual
 * dele volta para os livres. A junção respeita a divisa entre blocos, porque o
 * atendimento precisa caber num bloco só (D-E6-1).
 */
export function comIntervaloProprio(livres: Intervalo[], proprio: Intervalo, blocos: Intervalo[]): Intervalo[] {
  const todos = [...livres, proprio];
  const resultado: Intervalo[] = [];
  for (const bloco of blocos) {
    const dentro = todos
      .map((item) => ({
        inicio: item.inicio > bloco.inicio ? item.inicio : bloco.inicio,
        fim: item.fim < bloco.fim ? item.fim : bloco.fim,
      }))
      .filter((item) => item.inicio < item.fim);
    resultado.push(...juntar(dentro));
  }
  // Fora de qualquer bloco (a grade mudou depois do agendamento), o horário
  // atual continua oferecido como está.
  const foraDaGrade = !blocos.some((bloco) => proprio.inicio >= bloco.inicio && proprio.fim <= bloco.fim);
  if (foraDaGrade) {
    resultado.push({ ...proprio });
  }
  return resultado.sort((a, b) => a.inicio.localeCompare(b.inicio));
}

/** Primeiro múltiplo de 30 minutos igual ou depois do horário. */
function arredondarParaCima(relogio: string): string {
  const minutos = Number(relogio.slice(14, 16));
  const segundos = Number(relogio.slice(17, 19));
  const resto = minutos % PASSO_MINUTOS;
  const base = `${relogio.slice(0, 16)}:00`;
  if (resto === 0 && segundos === 0) {
    return base;
  }
  return somarMinutos(base, PASSO_MINUTOS - resto);
}

export function iniciosPossiveis(intervalos: Intervalo[], duracaoMinutos: number): string[] {
  if (duracaoMinutos <= 0) {
    return [];
  }
  const inicios = new Set<string>();
  for (const intervalo of intervalos) {
    for (let inicio = arredondarParaCima(intervalo.inicio); somarMinutos(inicio, duracaoMinutos) <= intervalo.fim; inicio = somarMinutos(inicio, PASSO_MINUTOS)) {
      inicios.add(inicio);
    }
  }
  return [...inicios].sort();
}

export interface Turnos {
  manha: string[];
  tarde: string[];
  noite: string[];
}

/** Manhã antes das 12h, tarde das 12h às 18h e noite a partir das 18h. */
export function porTurno(inicios: string[]): Turnos {
  const turnos: Turnos = { manha: [], tarde: [], noite: [] };
  for (const inicio of inicios) {
    const hora = Number(inicio.slice(11, 13));
    (hora < 12 ? turnos.manha : hora < 18 ? turnos.tarde : turnos.noite).push(inicio);
  }
  return turnos;
}

/** Dia passado ou sem nenhum bloco na grade fica desativado no calendário do mês. */
export function diaDesativado(data: string, hoje: string, horarios: HorarioAtendimento[]): boolean {
  return data < hoje || !horarios.some((horario) => horario.dia_semana === diaIso(data));
}
