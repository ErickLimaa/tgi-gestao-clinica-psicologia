// Datas e horários sempre no fuso da clínica e no formato brasileiro (regra 8).

import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import "dayjs/locale/pt-br";

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.locale("pt-br");

// Igual ao FUSO_HORARIO do backend. Nenhuma rota informa o fuso, então ele fica
// fixo aqui, como na tabela de decisões do CLAUDE.md.
export const FUSO_CLINICA = "America/Sao_Paulo";

dayjs.tz.setDefault(FUSO_CLINICA);

// Data pura, como data_nascimento e data_vencimento: não tem fuso e não pode
// mudar de dia na conversão.
const DATA_PURA = /^(\d{4})-(\d{2})-(\d{2})$/;

function noFusoDaClinica(valor: string) {
  const data = dayjs(valor);
  if (!data.isValid()) {
    throw new Error(`Data em formato inesperado: ${valor}`);
  }
  return data.tz(FUSO_CLINICA);
}

/** "2026-10-05" ou "2026-10-06T02:30:00Z" viram "05/10/2026". */
export function formatarData(valor: string): string {
  const pura = DATA_PURA.exec(valor);
  if (pura) {
    const [, ano, mes, dia] = pura;
    return `${dia}/${mes}/${ano}`;
  }
  return noFusoDaClinica(valor).format("DD/MM/YYYY");
}

/** "2026-10-06T02:30:00Z" vira "05/10/2026 23:30". */
export function formatarDataHora(valor: string): string {
  return noFusoDaClinica(valor).format("DD/MM/YYYY HH:mm");
}

/** "2026-10-06T02:30:00Z" vira "23:30". */
export function formatarHora(valor: string): string {
  return noFusoDaClinica(valor).format("HH:mm");
}
