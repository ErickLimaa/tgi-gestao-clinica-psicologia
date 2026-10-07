// Dias escondidos na semana e no mês (DF3.1-2): os dias da semana sem nenhum
// bloco na grade. Exceção: um dia com agendamento no período carregado
// aparece, como o marcado antes de mudar a grade. Sem grade nenhuma, nenhum dia
// fica escondido.

import type { AgendamentoListado, HorarioAtendimento } from "../../api/tipos";
import { paraRelogio } from "../../utilitarios/relogio";

/** Dia da semana do FullCalendar (0 = domingo) da hora de relógio. */
function diaDaSemana(relogio: string): number {
  const [ano, mes, dia] = relogio.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay();
}

export function diasOcultos(horarios: HorarioAtendimento[], agendamentos: AgendamentoListado[]): number[] {
  if (horarios.length === 0) {
    return [];
  }
  const comGrade = new Set(horarios.map((horario) => horario.dia_semana % 7));
  const comAgendamento = new Set(agendamentos.map((agendamento) => diaDaSemana(paraRelogio(agendamento.inicio))));
  return [0, 1, 2, 3, 4, 5, 6].filter((dia) => !comGrade.has(dia) && !comAgendamento.has(dia));
}
