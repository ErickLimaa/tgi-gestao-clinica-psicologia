// Dinheiro a partir do texto devolvido pela API ("1234.56"). O valor nunca passa
// por número de ponto flutuante: só o texto é reorganizado (regra 8).

const VALOR = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

/** "1234.56" vira "R$ 1.234,56"; "0" vira "R$ 0,00". */
export function formatarDinheiro(valor: string): string {
  const partes = VALOR.exec(valor.trim());
  if (!partes) {
    throw new Error(`Valor em formato inesperado: ${valor}`);
  }
  const [, sinal, inteiro, centavos = ""] = partes;
  const semZerosAEsquerda = inteiro.replace(/^0+(?=\d)/, "");
  const comMilhar = semZerosAEsquerda.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sinal}R$ ${comMilhar},${centavos.padEnd(2, "0")}`;
}
