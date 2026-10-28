// Título do período por extenso, no cabeçalho próprio da agenda (DF3.1-1):
// "5 a 9 de outubro de 2026" na semana, "Quarta-feira, 7 de outubro de 2026"
// no dia e "Outubro de 2026" no mês. As datas são puras ("2026-10-05"), em
// hora de relógio da clínica (DF3-1).

import dayjs from "dayjs";

import { comPrimeiraMaiuscula, mesPorExtenso } from "../../utilitarios/datas";

export type TipoDeVisao = "timeGridDay" | "timeGridWeek" | "dayGridMonth";

function data(dia: string) {
  return dayjs.utc(dia).locale("pt-br");
}

/** Do primeiro ao último dia visível, sem repetir mês e ano iguais. */
export function tituloDoIntervalo(primeiro: string, ultimo: string): string {
  const de = data(primeiro);
  const ate = data(ultimo);
  if (primeiro === ultimo) {
    return de.format("D [de] MMMM [de] YYYY");
  }
  if (de.year() !== ate.year()) {
    return `${de.format("D [de] MMMM [de] YYYY")} a ${ate.format("D [de] MMMM [de] YYYY")}`;
  }
  if (de.month() !== ate.month()) {
    return `${de.format("D [de] MMMM")} a ${ate.format("D [de] MMMM [de] YYYY")}`;
  }
  return `${de.format("D")} a ${ate.format("D [de] MMMM [de] YYYY")}`;
}

/** Dias visíveis de [inicio, fim), sem os dias ocultos (0 = domingo). */
export function diasVisiveis(inicio: string, fim: string, ocultos: number[]): string[] {
  const dias: string[] = [];
  for (let dia = data(inicio); dia.isBefore(data(fim)); dia = dia.add(1, "day")) {
    if (!ocultos.includes(dia.day())) {
      dias.push(dia.format("YYYY-MM-DD"));
    }
  }
  return dias;
}

/** `inicio` e `fim` são o período da visão: a semana inteira, o dia ou o mês. */
export function tituloDoPeriodo(tipo: TipoDeVisao, inicio: string, fim: string, ocultos: number[]): string {
  if (tipo === "dayGridMonth") {
    return mesPorExtenso(inicio);
  }
  if (tipo === "timeGridDay") {
    return comPrimeiraMaiuscula(data(inicio).format("dddd, D [de] MMMM [de] YYYY"));
  }
  const visiveis = diasVisiveis(inicio, fim, ocultos);
  if (visiveis.length === 0) {
    return tituloDoIntervalo(inicio, data(fim).subtract(1, "day").format("YYYY-MM-DD"));
  }
  return tituloDoIntervalo(visiveis[0], visiveis[visiveis.length - 1]);
}

/** Cabeçalho da coluna: "seg" e "5". */
export function cabecalhoDaColuna(dia: Date): { semana: string; numero: string } {
  const valor = dayjs.utc(dia).locale("pt-br");
  return { semana: valor.format("ddd"), numero: valor.format("D") };
}
