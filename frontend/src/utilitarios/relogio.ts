// Conversão entre o horário da API e a "hora de relógio" do calendário (DF3-1).
//
// O FullCalendar só converte fusos com nome usando um plugin com outra
// biblioteca de datas. Em vez disso, o calendário roda com timeZone "UTC" e
// recebe a hora de relógio de São Paulo sem deslocamento, como
// "2026-10-13T14:00:00": ele mostra esses números como vieram, qualquer que
// seja o fuso do computador. Na volta, a hora de relógio é lida no fuso da
// clínica e vai para a API com o deslocamento.

import dayjs from "dayjs";

import { FUSO_CLINICA } from "./datas";

/** "2026-10-13T14:00:00": hora de relógio, sem fuso. */
const FORMATO_RELOGIO = "YYYY-MM-DDTHH:mm:ss";

/** Horário da API, com qualquer deslocamento, para a hora de relógio da clínica. */
export function paraRelogio(instante: string): string {
  return dayjs(instante).tz(FUSO_CLINICA).format(FORMATO_RELOGIO);
}

/** Hora de relógio da clínica para a API, com o deslocamento: "2026-10-13T14:00:00-03:00". */
export function doRelogio(relogio: string): string {
  return dayjs.tz(relogio, FUSO_CLINICA).format();
}

/**
 * Data que o calendário devolve (seleção, arraste, período visível). Com o
 * timeZone "UTC", os campos UTC da Date são a hora de relógio.
 */
export function relogioDaData(data: Date): string {
  return dayjs.utc(data).format(FORMATO_RELOGIO);
}

/** Hora de relógio para a Date que o calendário espera, como no "agora". */
export function dataDoRelogio(relogio: string): Date {
  return dayjs.utc(relogio).toDate();
}

/** Agora, em hora de relógio da clínica. Textos nesse formato se comparam em ordem. */
export function agoraNoRelogio(): string {
  return dayjs().tz(FUSO_CLINICA).format(FORMATO_RELOGIO);
}

/** Soma minutos à hora de relógio, sem passar por fuso. */
export function somarMinutos(relogio: string, minutos: number): string {
  return dayjs.utc(relogio).add(minutos, "minute").format(FORMATO_RELOGIO);
}

/** "2026-10-13T14:00:00" vira "13/10/2026 14:00". */
export function formatarRelogio(relogio: string): string {
  return dayjs.utc(relogio).format("DD/MM/YYYY HH:mm");
}
