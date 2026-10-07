// Quantidade de ocorrências de uma série, para o aviso antes de enviar. Soma 7
// ou 14 dias à data local do início até a data final, inclusiva (V12), como o
// recorrencia.py do backend. Quem cria e recusa a série é o backend.

import dayjs from "dayjs";

import type { Frequencia } from "../../api/tipos";

const PASSO: Record<Frequencia, number> = { semanal: 7, quinzenal: 14 };

/** `inicio` em hora de relógio; `dataFinal` como "2026-12-15". */
export function contarOcorrencias(inicio: string, frequencia: Frequencia, dataFinal: string): number {
  const primeira = dayjs.utc(inicio.slice(0, 10));
  const ultima = dayjs.utc(dataFinal);
  if (!primeira.isValid() || !ultima.isValid() || ultima.isBefore(primeira)) {
    return 0;
  }
  return Math.floor(ultima.diff(primeira, "day") / PASSO[frequencia]) + 1;
}
