import { afterEach, describe, expect, it, vi } from "vitest";
import dayjs from "dayjs";

import {
  dataParaApi,
  formatarData,
  formatarDataHora,
  formatarHora,
  hojeNaClinica,
  idadeEm,
  idadeHoje,
} from "./datas";

describe("datas no fuso da clínica", () => {
  it("o teste roda com a máquina em UTC", () => {
    // Garante que os casos abaixo provam a conversão, e não o fuso local.
    expect(new Date("2026-10-06T02:30:00Z").getHours()).toBe(2);
  });

  it("às 02:30 em UTC ainda é o dia anterior na clínica", () => {
    expect(formatarDataHora("2026-10-06T02:30:00Z")).toBe("05/10/2026 23:30");
    expect(formatarData("2026-10-06T02:30:00Z")).toBe("05/10/2026");
    expect(formatarHora("2026-10-06T02:30:00Z")).toBe("23:30");
  });

  it("às 03:00 em UTC é meia-noite na clínica", () => {
    expect(formatarDataHora("2026-10-06T03:00:00Z")).toBe("06/10/2026 00:00");
  });

  it("aceita o deslocamento que o backend devolve", () => {
    expect(formatarDataHora("2026-10-05T23:59:00-03:00")).toBe("05/10/2026 23:59");
    expect(formatarDataHora("2026-10-05T14:05:00.123456-03:00")).toBe("05/10/2026 14:05");
  });

  it("usa 24 horas", () => {
    expect(formatarHora("2026-10-05T18:15:00-03:00")).toBe("18:15");
  });

  it("data pura não muda de dia", () => {
    expect(formatarData("2026-10-05")).toBe("05/10/2026");
    expect(formatarData("2026-01-01")).toBe("01/01/2026");
  });

  it("recusa texto que não é data", () => {
    expect(() => formatarDataHora("ontem")).toThrow();
  });
});

describe("idade no fuso da clínica", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("conta anos completos", () => {
    expect(idadeEm("2008-10-06", "2026-10-05")).toBe(17);
    expect(idadeEm("2008-10-06", "2026-10-06")).toBe(18);
    expect(idadeEm("2008-10-06", "2026-10-07")).toBe(18);
    expect(idadeEm("2008-12-31", "2026-01-01")).toBe(17);
  });

  it("nascido em 29 de fevereiro faz aniversário em 1º de março", () => {
    expect(idadeEm("2008-02-29", "2026-02-28")).toBe(17);
    expect(idadeEm("2008-02-29", "2026-03-01")).toBe(18);
  });

  it("às 02:30 em UTC, véspera dos 18 anos na clínica, ainda é menor", () => {
    // 06/10 às 02:30 em UTC são 05/10 às 23:30 na clínica.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-06T02:30:00Z"));
    expect(hojeNaClinica()).toBe("2026-10-05");
    expect(idadeHoje("2008-10-06")).toBe(17);
  });

  it("às 03:00 em UTC, dia dos 18 anos na clínica, já é maior", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-06T03:00:00Z"));
    expect(hojeNaClinica()).toBe("2026-10-06");
    expect(idadeHoje("2008-10-06")).toBe(18);
  });

  it("a data do seletor vai como AAAA-MM-DD", () => {
    expect(dataParaApi(dayjs("2010-05-03"))).toBe("2010-05-03");
  });
});
