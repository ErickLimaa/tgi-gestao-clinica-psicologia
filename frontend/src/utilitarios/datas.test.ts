import { describe, expect, it } from "vitest";

import { formatarData, formatarDataHora, formatarHora } from "./datas";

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
