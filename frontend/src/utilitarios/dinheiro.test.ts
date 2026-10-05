import { describe, expect, it } from "vitest";

import { formatarDinheiro } from "./dinheiro";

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
