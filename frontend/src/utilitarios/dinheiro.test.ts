import { describe, expect, it } from "vitest";

import {
  formatarDinheiro,
  MENSAGEM_VALOR_CASAS,
  MENSAGEM_VALOR_INVALIDO,
  MENSAGEM_VALOR_MAXIMO,
  MENSAGEM_VALOR_NEGATIVO,
  MENSAGEM_VALOR_PONTO,
  deCentavos,
  paraCentavos,
  somarValores,
  valorParaApi,
  valorParaCampo,
} from "./dinheiro";

describe("formatarDinheiro", () => {
  it("coloca separador de milhar e centavos", () => {
    expect(formatarDinheiro("1234.56")).toBe("R$ 1.234,56");
    expect(formatarDinheiro("1234567.89")).toBe("R$ 1.234.567,89");
  });

  it("aceita o maior valor da cobrança", () => {
    expect(formatarDinheiro("99999999.99")).toBe("R$ 99.999.999,99");
  });

  it("valor zero", () => {
    expect(formatarDinheiro("0")).toBe("R$ 0,00");
    expect(formatarDinheiro("0.00")).toBe("R$ 0,00");
  });

  it("completa os centavos", () => {
    expect(formatarDinheiro("5")).toBe("R$ 5,00");
    expect(formatarDinheiro("10.5")).toBe("R$ 10,50");
    expect(formatarDinheiro("150.00")).toBe("R$ 150,00");
  });

  it("não perde centavos como o ponto flutuante perderia", () => {
    // 0.1 + 0.2 em ponto flutuante dá 0.30000000000000004.
    expect(formatarDinheiro("0.30")).toBe("R$ 0,30");
    expect(formatarDinheiro("1000.01")).toBe("R$ 1.000,01");
  });

  it("recusa texto que não é valor", () => {
    expect(() => formatarDinheiro("1,50")).toThrow();
    expect(() => formatarDinheiro("abc")).toThrow();
  });
});

describe("valorParaApi", () => {
  const aceito = (texto: string) => {
    const resultado = valorParaApi(texto);
    return resultado.ok ? resultado.valor : `recusado: ${resultado.mensagem}`;
  };
  const recusa = (texto: string) => {
    const resultado = valorParaApi(texto);
    return resultado.ok ? `aceito: ${resultado.valor}` : resultado.mensagem;
  };

  it("converte o formato brasileiro para o texto da API", () => {
    expect(aceito("150")).toBe("150.00");
    expect(aceito("150,5")).toBe("150.50");
    expect(aceito("150,50")).toBe("150.50");
    expect(aceito("1.234,56")).toBe("1234.56");
    expect(aceito("12.345.678,90")).toBe("12345678.90");
    expect(aceito(" 0,30 ")).toBe("0.30");
    expect(aceito("0")).toBe("0.00");
    expect(aceito("007")).toBe("7.00");
  });

  it("vazio vira null", () => {
    expect(aceito("")).toBeNull();
    expect(aceito("   ")).toBeNull();
  });

  it("recusa três casas decimais", () => {
    expect(recusa("150,505")).toBe(MENSAGEM_VALOR_CASAS);
  });

  it("recusa letras e símbolos", () => {
    expect(recusa("abc")).toBe(MENSAGEM_VALOR_INVALIDO);
    expect(recusa("R$ 150")).toBe(MENSAGEM_VALOR_INVALIDO);
    expect(recusa("15o")).toBe(MENSAGEM_VALOR_INVALIDO);
    expect(recusa("1,2,3")).toBe(MENSAGEM_VALOR_INVALIDO);
    expect(recusa(",50")).toBe(MENSAGEM_VALOR_INVALIDO);
  });

  it("recusa negativo", () => {
    expect(recusa("-150")).toBe(MENSAGEM_VALOR_NEGATIVO);
  });

  it("ponto só como separador de milhar bem formado", () => {
    expect(recusa("150.50")).toBe(MENSAGEM_VALOR_PONTO);
    expect(recusa("1.23")).toBe(MENSAGEM_VALOR_PONTO);
    expect(recusa("1234.567")).toBe(MENSAGEM_VALOR_PONTO);
    expect(recusa("1,234.56")).toBe(MENSAGEM_VALOR_PONTO);
  });

  it("respeita o limite do numeric(10,2)", () => {
    expect(aceito("99.999.999,99")).toBe("99999999.99");
    expect(recusa("100.000.000")).toBe(MENSAGEM_VALOR_MAXIMO);
  });
});

describe("valorParaCampo", () => {
  it("troca o ponto da API pela vírgula", () => {
    expect(valorParaCampo("150.50")).toBe("150,50");
    expect(valorParaCampo("1234.56")).toBe("1234,56");
    expect(valorParaCampo(null)).toBe("");
  });

  it("o texto do campo volta igual para a API", () => {
    expect(valorParaApi(valorParaCampo("1234.56"))).toEqual({ ok: true, valor: "1234.56" });
  });
});

describe("somas em centavos inteiros (DF5-2)", () => {
  it("o texto da API vira centavos inteiros e volta igual", () => {
    expect(paraCentavos("150.50")).toBe(15050);
    expect(paraCentavos("150.5")).toBe(15050);
    expect(paraCentavos("150")).toBe(15000);
    expect(paraCentavos("0.01")).toBe(1);
    expect(paraCentavos("-0.10")).toBe(-10);
    expect(deCentavos(15050)).toBe("150.50");
    expect(deCentavos(5)).toBe("0.05");
    expect(deCentavos(0)).toBe("0.00");
    expect(deCentavos(-10)).toBe("-0.10");
  });

  it("0,10 + 0,20 dá 0,30 exato", () => {
    // Em ponto flutuante, 0.1 + 0.2 dá 0.30000000000000004.
    expect(somarValores(["0.10", "0.20"])).toBe("0.30");
    expect(formatarDinheiro(somarValores(["0.10", "0.20"]))).toBe("R$ 0,30");
  });

  it("somas grandes continuam exatas", () => {
    const muitos = Array.from({ length: 1000 }, () => "99999999.99");
    expect(somarValores(muitos)).toBe("99999999990.00");
    expect(formatarDinheiro(somarValores(["99999999.99", "0.01"]))).toBe("R$ 100.000.000,00");
  });

  it("valor zero e lista vazia", () => {
    expect(somarValores(["0.00", "0"])).toBe("0.00");
    expect(somarValores([])).toBe("0.00");
  });

  it("recusa texto que não é valor", () => {
    expect(() => paraCentavos("1,50")).toThrow();
  });
});
