// Atraso de digitação para a busca (DF2-2): o valor só muda depois que a pessoa
// para de digitar, para a tela não consultar a API a cada tecla.

import { useEffect, useState } from "react";

export const ATRASO_BUSCA_MS = 400;

/** Devolve o valor recebido só depois de `atraso` ms sem mudança. */
export function useValorComAtraso<T>(valor: T, atraso = ATRASO_BUSCA_MS): T {
  const [atrasado, setAtrasado] = useState(valor);

  useEffect(() => {
    const espera = setTimeout(() => setAtrasado(valor), atraso);
    return () => clearTimeout(espera);
  }, [valor, atraso]);

  return atrasado;
}
