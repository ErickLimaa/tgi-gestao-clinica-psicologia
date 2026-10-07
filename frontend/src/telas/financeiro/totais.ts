// Os três totais do que está filtrado (DF5-1), sem contar as canceladas,
// somados em centavos inteiros (DF5-2).

import type { Cobranca } from "../../api/tipos";
import { somarValores } from "../../utilitarios/dinheiro";

export interface Totais {
  cobrado: string;
  recebido: string;
  emAberto: string;
}

export function totaisDasCobrancas(cobrancas: Cobranca[]): Totais {
  const ativas = cobrancas.filter((cobranca) => !cobranca.cancelada);
  return {
    cobrado: somarValores(ativas.map((cobranca) => cobranca.valor)),
    recebido: somarValores(ativas.map((cobranca) => cobranca.total_pago)),
    emAberto: somarValores(ativas.map((cobranca) => cobranca.saldo)),
  };
}
