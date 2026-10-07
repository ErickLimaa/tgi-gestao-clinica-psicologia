import { afterEach, describe, expect, it, vi } from "vitest";

import {
  agoraNoRelogio,
  dataDoRelogio,
  doRelogio,
  formatarRelogio,
  paraRelogio,
  relogioDaData,
  somarMinutos,
} from "./relogio";

describe("hora de relógio do calendário (DF3-1)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("o ambiente de teste está em UTC, outro fuso que o da clínica", () => {
    expect(new Date("2026-10-13T17:00:00Z").getHours()).toBe(17);
  });

  it("horário da API vira a hora de relógio de São Paulo", () => {
    expect(paraRelogio("2026-10-13T14:00:00-03:00")).toBe("2026-10-13T14:00:00");
    expect(paraRelogio("2026-10-13T17:00:00Z")).toBe("2026-10-13T14:00:00");
    expect(paraRelogio("2026-10-13T17:00:00.123456+00:00")).toBe("2026-10-13T14:00:00");
  });

  it("perto da meia-noite em UTC, o dia da clínica é o anterior", () => {
    expect(paraRelogio("2026-10-14T02:30:00Z")).toBe("2026-10-13T23:30:00");
    expect(paraRelogio("2026-10-14T03:00:00Z")).toBe("2026-10-14T00:00:00");
  });

  it("a volta leva o deslocamento da clínica e gera o mesmo instante", () => {
    expect(doRelogio("2026-10-13T14:00:00")).toBe("2026-10-13T14:00:00-03:00");
    expect(doRelogio("2026-10-13T23:30:00")).toBe("2026-10-13T23:30:00-03:00");
    for (const instante of ["2026-10-13T17:00:00Z", "2026-10-14T02:30:00Z", "2026-12-31T23:59:00-03:00"]) {
      expect(new Date(doRelogio(paraRelogio(instante))).getTime()).toBe(new Date(instante).getTime());
    }
  });

  it("a Date do calendário, em UTC, é lida como hora de relógio", () => {
    const doCalendario = dataDoRelogio("2026-10-13T14:00:00");
    expect(doCalendario.toISOString()).toBe("2026-10-13T14:00:00.000Z");
    expect(relogioDaData(doCalendario)).toBe("2026-10-13T14:00:00");
    expect(doRelogio(relogioDaData(doCalendario))).toBe("2026-10-13T14:00:00-03:00");
  });

  it("agora é a hora de relógio da clínica, e não a do computador", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-14T02:30:00Z"));
    expect(agoraNoRelogio()).toBe("2026-10-13T23:30:00");
  });

  it("soma minutos e formata sem passar por fuso", () => {
    expect(somarMinutos("2026-10-13T23:30:00", 60)).toBe("2026-10-14T00:30:00");
    expect(formatarRelogio("2026-10-13T14:00:00")).toBe("13/10/2026 14:00");
  });
});
