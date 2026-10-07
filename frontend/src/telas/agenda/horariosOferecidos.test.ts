import { describe, expect, it } from "vitest";

import { agendamento, GRADE, horario } from "../../testes/agenda";
import { diasOcultos } from "./diasOcultos";
import {
  blocosDoDia,
  comIntervaloProprio,
  diaDesativado,
  iniciosPossiveis,
  intervalosDoRelogio,
  porTurno,
} from "./horariosOferecidos";
import { cabecalhoDaColuna, diasVisiveis, tituloDoIntervalo, tituloDoPeriodo } from "./titulo";

const D = "2026-10-08";
const h = (hora: string) => `${D}T${hora}:00`;

describe("horários oferecidos (DF3.1-3)", () => {
  it("os intervalos da API viram hora de relógio da clínica", () => {
    expect(intervalosDoRelogio([{ inicio: "2026-10-08T11:00:00Z", fim: "2026-10-08T15:00:00Z" }])).toEqual([
      { inicio: h("08:00"), fim: h("12:00") },
    ]);
  });

  it("oferece inícios em :00 e :30 só onde a sessão inteira cabe", () => {
    const livres = [
      { inicio: h("08:00"), fim: h("10:00") },
      { inicio: h("10:50"), fim: h("12:00") },
    ];
    expect(iniciosPossiveis(livres, 60)).toEqual([h("08:00"), h("08:30"), h("09:00"), h("11:00")]);
    expect(iniciosPossiveis(livres, 30)).toEqual([h("08:00"), h("08:30"), h("09:00"), h("09:30"), h("11:00"), h("11:30")]);
  });

  it("um intervalo que começa quebrado arredonda para o próximo :00 ou :30", () => {
    // O backend começa o livre de hoje no minuto seguinte a agora.
    expect(iniciosPossiveis([{ inicio: h("12:01"), fim: h("14:00") }], 60)).toEqual([h("12:30"), h("13:00")]);
    expect(iniciosPossiveis([{ inicio: h("12:30"), fim: h("13:20") }], 50)).toEqual([h("12:30")]);
  });

  it("intervalo menor que a sessão não oferece nada", () => {
    expect(iniciosPossiveis([{ inicio: h("08:00"), fim: h("08:40") }], 50)).toEqual([]);
    expect(iniciosPossiveis([{ inicio: h("08:00"), fim: h("12:00") }], 0)).toEqual([]);
  });

  it("separa em manhã, tarde e noite", () => {
    expect(porTurno([h("11:30"), h("12:00"), h("17:30"), h("18:00"), h("19:00")])).toEqual({
      manha: [h("11:30")],
      tarde: [h("12:00"), h("17:30")],
      noite: [h("18:00"), h("19:00")],
    });
  });

  it("na edição, o intervalo atual volta para os livres, sem atravessar a divisa entre blocos", () => {
    const blocos = [
      { inicio: h("08:00"), fim: h("12:00") },
      { inicio: h("12:00"), fim: h("18:00") },
    ];
    const livres = [
      { inicio: h("08:00"), fim: h("11:00") },
      { inicio: h("12:00"), fim: h("18:00") },
    ];
    const proprio = { inicio: h("11:00"), fim: h("12:00") };
    const juntos = comIntervaloProprio(livres, proprio, blocos);
    expect(juntos).toEqual([
      { inicio: h("08:00"), fim: h("12:00") },
      { inicio: h("12:00"), fim: h("18:00") },
    ]);
    // 11:30 não é oferecido com 60 minutos: atravessaria a divisa das 12:00.
    expect(iniciosPossiveis(juntos, 60)).toContain(h("11:00"));
    expect(iniciosPossiveis(juntos, 60)).not.toContain(h("11:30"));
  });

  it("na edição, o horário atual fora da grade continua oferecido", () => {
    const proprio = { inicio: h("19:00"), fim: h("20:00") };
    expect(comIntervaloProprio([], proprio, [{ inicio: h("08:00"), fim: h("12:00") }])).toEqual([proprio]);
  });

  it("os blocos do dia saem da grade pelo dia da semana ISO", () => {
    expect(blocosDoDia([horario(4, "08:00", "12:00"), horario(4, "14:00", "18:00"), horario(1, "08:00", "09:00")], D)).toEqual([
      { inicio: h("08:00"), fim: h("12:00") },
      { inicio: h("14:00"), fim: h("18:00") },
    ]);
  });

  it("dia passado ou sem grade fica desativado", () => {
    expect(diaDesativado("2026-10-05", "2026-10-06", GRADE)).toBe(true);
    expect(diaDesativado("2026-10-06", "2026-10-06", GRADE)).toBe(false);
    expect(diaDesativado("2026-10-10", "2026-10-06", GRADE)).toBe(true);
    expect(diaDesativado("2026-10-11", "2026-10-06", [horario(7, "09:00", "12:00")])).toBe(false);
  });
});

describe("dias ocultos (DF3.1-2)", () => {
  it("sem grade no dia, o dia fica escondido", () => {
    expect(diasOcultos(GRADE, [])).toEqual([0, 6]);
  });

  it("dia sem grade com agendamento no período aparece", () => {
    const noSabado = agendamento({ inicio: "2026-10-10T09:00:00-03:00", fim: "2026-10-10T10:00:00-03:00" });
    expect(diasOcultos(GRADE, [noSabado])).toEqual([0]);
  });

  it("o dia do agendamento é o da clínica, mesmo perto da meia-noite em UTC", () => {
    // 10/10 às 23:30 na clínica são 11/10 às 02:30 em UTC: é sábado, e não domingo.
    const tarde = agendamento({ inicio: "2026-10-11T02:30:00Z", fim: "2026-10-11T03:00:00Z" });
    expect(diasOcultos(GRADE, [tarde])).toEqual([0]);
  });

  it("sem grade nenhuma, todos os dias aparecem", () => {
    expect(diasOcultos([], [])).toEqual([]);
  });
});

describe("título por extenso (DF3.1-1)", () => {
  it("semana sem o fim de semana", () => {
    expect(tituloDoPeriodo("timeGridWeek", "2026-10-05", "2026-10-12", [0, 6])).toBe("5 a 9 de outubro de 2026");
    expect(tituloDoPeriodo("timeGridWeek", "2026-10-05", "2026-10-12", [])).toBe("5 a 11 de outubro de 2026");
  });

  it("semana que cruza o mês e o ano", () => {
    expect(tituloDoIntervalo("2026-09-28", "2026-10-02")).toBe("28 de setembro a 2 de outubro de 2026");
    expect(tituloDoIntervalo("2026-12-28", "2027-01-01")).toBe("28 de dezembro de 2026 a 1 de janeiro de 2027");
  });

  it("dia e mês", () => {
    expect(tituloDoPeriodo("timeGridDay", "2026-10-07", "2026-10-08", [])).toBe("quarta-feira, 7 de outubro de 2026");
    expect(tituloDoPeriodo("dayGridMonth", "2026-10-01", "2026-11-01", [0, 6])).toBe("outubro de 2026");
  });

  it("dias visíveis pulam os ocultos", () => {
    expect(diasVisiveis("2026-10-05", "2026-10-12", [0, 6])).toEqual([
      "2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08", "2026-10-09",
    ]);
  });

  it("cabeçalho da coluna: seg 5", () => {
    expect(cabecalhoDaColuna(new Date("2026-10-05T00:00:00Z"))).toEqual({ semana: "seg", numero: "5" });
    expect(cabecalhoDaColuna(new Date("2026-10-10T00:00:00Z"))).toEqual({ semana: "sáb", numero: "10" });
  });
});
