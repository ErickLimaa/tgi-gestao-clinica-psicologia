// Conversões entre os dados da API e o que o FullCalendar recebe. Tudo em hora
// de relógio da clínica (DF3-1), sem regra de negócio: quem recusa é o backend.

import type { AgendamentoListado, HorarioAtendimento, Usuario } from "../../api/tipos";
import { formatarRelogio, paraRelogio, relogioDaData } from "../../utilitarios/relogio";
import { podeArrastar } from "./permissoesAgenda";
import { CORES_SITUACAO, ROTULO_MODALIDADE, ROTULO_SITUACAO, situacaoDe, TEXTO_CARTAO } from "./status";

/** O que vai em extendedProps de cada evento. */
export interface DadosDoEvento {
  agendamento: AgendamentoListado;
  rotuloAcessivel: string;
}

export interface EventoDoCalendario {
  id: string;
  start: string;
  end: string;
  title: string;
  startEditable: boolean;
  durationEditable: false;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  classNames: string[];
  extendedProps: DadosDoEvento;
}

/** Nome principal do paciente: o social, quando houver (DF2-4). */
export function nomePrincipal(agendamento: Pick<AgendamentoListado, "paciente_nome_completo" | "paciente_nome_social">) {
  return agendamento.paciente_nome_social ?? agendamento.paciente_nome_completo;
}

function hora(relogio: string): string {
  return relogio.slice(11, 16);
}

/** Texto para leitor de tela: a cor do evento nunca é a única informação. */
export function rotuloDoEvento(agendamento: AgendamentoListado): string {
  const inicio = paraRelogio(agendamento.inicio);
  const fim = paraRelogio(agendamento.fim);
  return [
    nomePrincipal(agendamento),
    `${formatarRelogio(inicio)} às ${hora(fim)}`,
    ROTULO_MODALIDADE[agendamento.modalidade],
    ROTULO_SITUACAO[situacaoDe(agendamento)],
  ].join(", ");
}

export function paraEvento(agendamento: AgendamentoListado, usuario: Usuario, agora: string): EventoDoCalendario {
  const situacao = situacaoDe(agendamento);
  const cores = CORES_SITUACAO[situacao];
  return {
    id: agendamento.id,
    start: paraRelogio(agendamento.inicio),
    end: paraRelogio(agendamento.fim),
    title: nomePrincipal(agendamento),
    startEditable: podeArrastar(usuario, agendamento, agora),
    // A duração muda só pelo botão "Editar" (DF3-3).
    durationEditable: false,
    // Cartão claro com texto escuro; a faixa na cor do status vem do conteúdo
    // do evento (DF3.1-1). Só o cancelado mostra borda, tracejada.
    backgroundColor: cores.claro,
    borderColor: cores.tracejado ? cores.borda : cores.claro,
    textColor: TEXTO_CARTAO,
    classNames: cores.tracejado ? ["evento-cancelado"] : [],
    extendedProps: { agendamento, rotuloAcessivel: rotuloDoEvento(agendamento) },
  };
}

/** Cancelados ficam de fora, a não ser com a caixa marcada (DF3-4). */
export function eventosVisiveis(
  agendamentos: AgendamentoListado[],
  mostrarCancelados: boolean,
  usuario: Usuario,
  agora: string,
): EventoDoCalendario[] {
  return agendamentos
    .filter((agendamento) => mostrarCancelados || agendamento.status !== "cancelado")
    .map((agendamento) => paraEvento(agendamento, usuario, agora));
}

export interface BlocoDeExpediente {
  /** Dia do FullCalendar: 0 = domingo. O da API é ISO, 7 = domingo. */
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
}

export function paraExpediente(horarios: HorarioAtendimento[]): BlocoDeExpediente[] {
  return horarios.map((horario) => ({
    daysOfWeek: [horario.dia_semana % 7],
    startTime: horario.hora_inicio.slice(0, 5),
    endTime: horario.hora_fim.slice(0, 5),
  }));
}

export interface FaixaDeHoras {
  slotMinTime: string;
  slotMaxTime: string;
}

export const FAIXA_SEM_GRADE: FaixaDeHoras = { slotMinTime: "07:00:00", slotMaxTime: "21:00:00" };

function minutos(texto: string): number {
  const [horas, mins] = texto.split(":").map(Number);
  return horas * 60 + mins;
}

function textoDeMinutos(total: number): string {
  const horas = Math.floor(total / 60);
  const mins = total % 60;
  return `${String(horas).padStart(2, "0")}:${String(mins).padStart(2, "0")}:00`;
}

/** Do início do primeiro bloco ao fim do último, com uma hora de margem. */
export function faixaDeHoras(horarios: HorarioAtendimento[]): FaixaDeHoras {
  if (horarios.length === 0) {
    return FAIXA_SEM_GRADE;
  }
  const inicio = Math.min(...horarios.map((h) => minutos(h.hora_inicio)));
  const fim = Math.max(...horarios.map((h) => minutos(h.hora_fim)));
  return {
    slotMinTime: textoDeMinutos(Math.max(0, inicio - 60)),
    slotMaxTime: textoDeMinutos(Math.min(24 * 60, fim + 60)),
  };
}

/** Seleção de horário livre: só no futuro. No mês, o dia inteiro conta a partir de hoje. */
export function selecaoPermitida(inicio: string, diaInteiro: boolean, agora: string): boolean {
  return diaInteiro ? inicio.slice(0, 10) >= agora.slice(0, 10) : inicio >= agora;
}

/** Arraste pendente de confirmação (DF3-3). Horários em hora de relógio. */
export interface Remarcacao {
  agendamento: AgendamentoListado;
  deInicio: string;
  deFim: string;
  paraInicio: string;
  paraFim: string;
  /** Devolve o evento ao lugar original no calendário. */
  reverter: () => void;
}

/** O pedaço do eventDrop do FullCalendar que a tela usa. */
export interface SoltarEvento {
  event: { start: Date | null; end: Date | null; extendedProps: Record<string, unknown> };
  oldEvent: { start: Date | null; end: Date | null };
  revert: () => void;
}

export function remarcacaoDoArraste(info: SoltarEvento): Remarcacao | null {
  const { event, oldEvent } = info;
  if (!event.start || !event.end || !oldEvent.start || !oldEvent.end) {
    return null;
  }
  const { agendamento } = event.extendedProps as unknown as DadosDoEvento;
  return {
    agendamento,
    deInicio: relogioDaData(oldEvent.start),
    deFim: relogioDaData(oldEvent.end),
    paraInicio: relogioDaData(event.start),
    paraFim: relogioDaData(event.end),
    reverter: info.revert,
  };
}
