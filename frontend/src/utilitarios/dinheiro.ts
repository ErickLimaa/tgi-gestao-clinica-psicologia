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

// Valor digitado no formato brasileiro ("150", "150,50" ou "1.234,56") para o
// texto da API ("1234.56"). Também só manipula texto, sem ponto flutuante. O
// limite é o do numeric(10,2): até 8 dígitos antes da vírgula e 2 depois.

export type ConversaoValor = { ok: true; valor: string | null } | { ok: false; mensagem: string };

const DIGITOS_INTEIROS = 8;
// Ponto só como separador de milhar bem formado: 1.234 ou 12.345.678 (DF2-8).
const VALOR_BRASILEIRO = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?$/;

export const MENSAGEM_VALOR_NEGATIVO = "O valor não pode ser negativo.";
export const MENSAGEM_VALOR_INVALIDO = "Informe o valor só com números, como 150 ou 150,50.";
export const MENSAGEM_VALOR_PONTO = "Use vírgula para separar os centavos.";
export const MENSAGEM_VALOR_CASAS = "O valor pode ter no máximo 2 casas decimais.";
export const MENSAGEM_VALOR_MAXIMO = "O valor pode ser no máximo 99.999.999,99.";

export function valorParaApi(texto: string): ConversaoValor {
  const valor = texto.trim();
  if (!valor) {
    return { ok: true, valor: null };
  }
  if (valor.startsWith("-")) {
    return { ok: false, mensagem: MENSAGEM_VALOR_NEGATIVO };
  }
  if (/[^\d.,]/.test(valor) || (valor.match(/,/g)?.length ?? 0) > 1) {
    return { ok: false, mensagem: MENSAGEM_VALOR_INVALIDO };
  }
  const partes = VALOR_BRASILEIRO.exec(valor);
  if (!partes) {
    return { ok: false, mensagem: valor.includes(".") ? MENSAGEM_VALOR_PONTO : MENSAGEM_VALOR_INVALIDO };
  }
  const [, inteiroComPontos, centavos = ""] = partes;
  if (centavos.length > 2) {
    return { ok: false, mensagem: MENSAGEM_VALOR_CASAS };
  }
  const inteiro = inteiroComPontos.replace(/\./g, "").replace(/^0+(?=\d)/, "");
  if (inteiro.length > DIGITOS_INTEIROS) {
    return { ok: false, mensagem: MENSAGEM_VALOR_MAXIMO };
  }
  return { ok: true, valor: `${inteiro}.${centavos.padEnd(2, "0")}` };
}

/** Texto da API para o campo de edição: "150.50" vira "150,50". */
export function valorParaCampo(valor: string | null): string {
  return valor === null ? "" : valor.replace(".", ",");
}

// Somas de dinheiro (DF5-2): o texto da API vira centavos inteiros, por
// manipulação de texto, e a soma volta a texto. Nenhum valor passa por número
// decimal; os centavos ficam exatos como inteiros até 2^53, muito acima de
// qualquer soma do sistema.

/** "150.50" vira 15050; "-0.10" vira -10. */
export function paraCentavos(valor: string): number {
  const partes = VALOR.exec(valor.trim());
  if (!partes) {
    throw new Error(`Valor em formato inesperado: ${valor}`);
  }
  const [, sinal, inteiro, centavos = ""] = partes;
  const total = Number(inteiro) * 100 + Number(centavos.padEnd(2, "0"));
  return sinal ? -total : total;
}

/** 15050 vira "150.50", no formato da API, para o formatarDinheiro. */
export function deCentavos(centavos: number): string {
  const sinal = centavos < 0 ? "-" : "";
  const absoluto = Math.abs(centavos);
  const resto = absoluto % 100;
  return `${sinal}${(absoluto - resto) / 100}.${String(resto).padStart(2, "0")}`;
}

/** Soma valores em texto da API e devolve o total no mesmo formato. */
export function somarValores(valores: string[]): string {
  return deCentavos(valores.reduce((total, valor) => total + paraCentavos(valor), 0));
}
