import { describe, expect, it } from "vitest";

import { cpfIncompleto, cpfParaApi, formatarCpf, mascararCpf, soDigitosCpf } from "./cpf";

describe("CPF", () => {
  it("a máscara acompanha a digitação", () => {
    expect(mascararCpf("1")).toBe("1");
    expect(mascararCpf("123")).toBe("123");
    expect(mascararCpf("1234")).toBe("123.4");
    expect(mascararCpf("1234567")).toBe("123.456.7");
    expect(mascararCpf("1234567890")).toBe("123.456.789-0");
    expect(mascararCpf("12345678909")).toBe("123.456.789-09");
  });

  it("a máscara ignora o que não é dígito e o que passa de 11", () => {
    expect(mascararCpf("123.456.789-09")).toBe("123.456.789-09");
    expect(mascararCpf("123a456")).toBe("123.456");
    expect(mascararCpf("123456789091234")).toBe("123.456.789-09");
  });

  it("a limpeza deixa só os dígitos", () => {
    expect(soDigitosCpf("123.456.789-09")).toBe("12345678909");
    expect(cpfParaApi("123.456.789-09")).toBe("12345678909");
  });

  it("vazio vai como null", () => {
    expect(cpfParaApi("")).toBeNull();
    expect(cpfParaApi("..-")).toBeNull();
  });

  it("formata o CPF que vem da API", () => {
    expect(formatarCpf("12345678909")).toBe("123.456.789-09");
    expect(formatarCpf("123")).toBe("123");
  });

  it("acusa CPF incompleto, mas não o vazio", () => {
    expect(cpfIncompleto("123.456")).toBe(true);
    expect(cpfIncompleto("")).toBe(false);
    expect(cpfIncompleto("123.456.789-09")).toBe(false);
  });
});
