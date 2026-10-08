import { describe, expect, it } from "vitest";

import { ADMIN, PSICOLOGA, SECRETARIA } from "../../testes/auxiliares";
import { agendamento, CONFIGURACAO, GRADE, horario, PASSADO, PSICOLOGO_BRUNO, sugestao } from "../../testes/agenda";
import type { Botao } from "./permissoesAgenda";
import { botoesDoDetalhe, podeArrastar } from "./permissoesAgenda";
import {
  eventosVisiveis,
  FAIXA_SEM_GRADE,
  faixaDeHoras,
  paraEvento,
  paraExpediente,
  remarcacaoDoArraste,
  rotuloDoEvento,
  selecaoPermitida,
} from "./eventos";
import { contarOcorrencias } from "./recorrencia";
import { motivoDaFalta, motivoDoCancelamento } from "./sugestao";
import { ROTULO_SITUACAO, situacaoDe } from "./status";

const AGORA = "2026-10-06T12:00:00";
const PSICOLOGO_ADMINISTRATIVO = { ...PSICOLOGA, acesso_administrativo: true };
// Desde a migração 003 todo psicólogo tem acesso administrativo, mas a regra da
// tela continua lendo a flag: estes casos conferem essa leitura.
const OUTRO_PSICOLOGO = {
  ...PSICOLOGA,
  id: PSICOLOGO_BRUNO.id,
  nome: PSICOLOGO_BRUNO.nome,
  acesso_administrativo: false,
};
const DA_SECRETARIA: Botao[] = ["editar", "confirmar", "cancelar_profissional"];
const TODOS: Botao[] = ["editar", "confirmar", "realizado", "falta", "cancelar_paciente", "cancelar_profissional"];

describe("matriz de botões do detalhe", () => {
  const futuro = agendamento();
  const confirmadoPassado = { ...PASSADO, status: "confirmado" as const };

  it.each([
    ["secretária, futuro", SECRETARIA, futuro, DA_SECRETARIA],
    ["secretária, já começou: sem Falta, Realizado e Cancelar pelo paciente", SECRETARIA, PASSADO, DA_SECRETARIA],
    ["administrador, já começou", ADMIN, PASSADO, DA_SECRETARIA],
    ["psicólogo do atendimento, futuro", PSICOLOGA, futuro,
      ["editar", "confirmar", "cancelar_paciente", "cancelar_profissional"]],
    ["psicólogo do atendimento, já começou", PSICOLOGA, PASSADO, TODOS],
    ["psicólogo do atendimento, confirmado e já começou", PSICOLOGA, confirmadoPassado,
      ["editar", "realizado", "falta", "cancelar_paciente", "cancelar_profissional"]],
    ["outro psicólogo, sem acesso administrativo", OUTRO_PSICOLOGO, PASSADO, []],
    ["outro psicólogo, com acesso administrativo: os da secretária (DF3-9)",
      { ...OUTRO_PSICOLOGO, acesso_administrativo: true }, PASSADO, DA_SECRETARIA],
    ["psicólogo do atendimento com acesso administrativo", PSICOLOGO_ADMINISTRATIVO, PASSADO, TODOS],
  ])("%s", (_, usuario, item, esperados) => {
    expect(botoesDoDetalhe(usuario, item, AGORA)).toEqual(esperados);
  });

  it.each(["realizado", "falta", "cancelado"] as const)("status final %s não tem botões", (status) => {
    expect(botoesDoDetalhe(PSICOLOGA, { ...PASSADO, status }, AGORA)).toEqual([]);
    expect(botoesDoDetalhe(SECRETARIA, { ...futuro, status }, AGORA)).toEqual([]);
  });
});

describe("quem arrasta (DF3-3)", () => {
  it("a secretária e o psicólogo da agenda arrastam o futuro em aberto", () => {
    expect(podeArrastar(SECRETARIA, agendamento(), AGORA)).toBe(true);
    expect(podeArrastar(PSICOLOGA, agendamento({ status: "confirmado" }), AGORA)).toBe(true);
  });

  it("não arrasta estado final, passado nem a agenda de outro psicólogo", () => {
    expect(podeArrastar(SECRETARIA, agendamento({ status: "realizado" }), AGORA)).toBe(false);
    expect(podeArrastar(SECRETARIA, agendamento({ status: "cancelado" }), AGORA)).toBe(false);
    expect(podeArrastar(SECRETARIA, PASSADO, AGORA)).toBe(false);
    expect(podeArrastar(OUTRO_PSICOLOGO, agendamento(), AGORA)).toBe(false);
  });

  it("o evento leva a permissão de arrastar e nunca a de mudar a duração", () => {
    expect(paraEvento(agendamento(), SECRETARIA, AGORA)).toMatchObject({ startEditable: true, durationEditable: false });
    expect(paraEvento(PASSADO, SECRETARIA, AGORA)).toMatchObject({ startEditable: false, durationEditable: false });
  });
});

describe("eventos do calendário", () => {
  it("vão em hora de relógio da clínica, com o nome social em destaque", () => {
    const evento = paraEvento(agendamento({ paciente_nome_social: "Alex Lima" }), SECRETARIA, AGORA);
    expect(evento.start).toBe("2026-10-07T14:00:00");
    expect(evento.end).toBe("2026-10-07T15:00:00");
    expect(evento.title).toBe("Alex Lima");
  });

  it("o rótulo acessível traz o status em texto", () => {
    expect(rotuloDoEvento(agendamento())).toBe("Maria Souza, 07/10/2026 14:00 às 15:00, Presencial, Agendado");
    expect(rotuloDoEvento(agendamento({ status: "cancelado", origem_cancelamento: "paciente", modalidade: "online" })))
      .toBe("Maria Souza, 07/10/2026 14:00 às 15:00, Online, Cancelado pelo paciente");
  });

  it("cancelados ficam escondidos, a não ser com a caixa marcada", () => {
    const lista = [agendamento(), agendamento({ id: "x", status: "cancelado", origem_cancelamento: "profissional" })];
    expect(eventosVisiveis(lista, false, SECRETARIA, AGORA).map((e) => e.id)).toEqual([lista[0].id]);
    expect(eventosVisiveis(lista, true, SECRETARIA, AGORA)).toHaveLength(2);
  });

  it("rótulos de status", () => {
    expect(ROTULO_SITUACAO[situacaoDe({ status: "cancelado", origem_cancelamento: "profissional" })])
      .toBe("Cancelado pelo profissional");
    expect(ROTULO_SITUACAO[situacaoDe({ status: "falta", origem_cancelamento: null })]).toBe("Falta");
  });
});

describe("grade como expediente", () => {
  it("o dia ISO vira o dia do FullCalendar, com domingo 0", () => {
    expect(paraExpediente([horario(1, "08:00", "12:00"), horario(7, "09:00", "13:00")])).toEqual([
      { daysOfWeek: [1], startTime: "08:00", endTime: "12:00" },
      { daysOfWeek: [0], startTime: "09:00", endTime: "13:00" },
    ]);
  });

  it("a faixa vai do primeiro início ao último fim, com uma hora de margem", () => {
    expect(faixaDeHoras(GRADE)).toEqual({ slotMinTime: "07:00:00", slotMaxTime: "19:00:00" });
    expect(faixaDeHoras([horario(2, "07:30", "12:00"), horario(4, "13:00", "20:15")]))
      .toEqual({ slotMinTime: "06:30:00", slotMaxTime: "21:15:00" });
    expect(faixaDeHoras([horario(1, "00:30", "23:30")])).toEqual({ slotMinTime: "00:00:00", slotMaxTime: "24:00:00" });
  });

  it("sem grade, das 07h às 21h", () => {
    expect(faixaDeHoras([])).toEqual(FAIXA_SEM_GRADE);
  });
});

describe("seleção e arraste", () => {
  it("seleção só no futuro; no mês, a partir de hoje", () => {
    expect(selecaoPermitida("2026-10-06T13:00:00", false, AGORA)).toBe(true);
    expect(selecaoPermitida("2026-10-06T11:30:00", false, AGORA)).toBe(false);
    expect(selecaoPermitida("2026-10-06T00:00:00", true, AGORA)).toBe(true);
    expect(selecaoPermitida("2026-10-05T00:00:00", true, AGORA)).toBe(false);
  });

  it("o arraste vira De e Para em hora de relógio, mantendo a duração", () => {
    const item = agendamento();
    const reverter = () => undefined;
    const remarcacao = remarcacaoDoArraste({
      event: {
        start: new Date("2026-10-08T09:00:00Z"),
        end: new Date("2026-10-08T10:00:00Z"),
        extendedProps: { agendamento: item, rotuloAcessivel: "" },
      },
      oldEvent: { start: new Date("2026-10-07T14:00:00Z"), end: new Date("2026-10-07T15:00:00Z") },
      revert: reverter,
    });
    expect(remarcacao).toEqual({
      agendamento: item,
      deInicio: "2026-10-07T14:00:00",
      deFim: "2026-10-07T15:00:00",
      paraInicio: "2026-10-08T09:00:00",
      paraFim: "2026-10-08T10:00:00",
      reverter,
    });
  });
});

describe("ocorrências da série", () => {
  it("conta semanal e quinzenal com a data final inclusiva", () => {
    expect(contarOcorrencias("2026-10-07T14:00:00", "semanal", "2026-10-28")).toBe(4);
    expect(contarOcorrencias("2026-10-07T14:00:00", "semanal", "2026-10-27")).toBe(3);
    expect(contarOcorrencias("2026-10-07T14:00:00", "quinzenal", "2026-11-04")).toBe(3);
    expect(contarOcorrencias("2026-10-07T14:00:00", "semanal", "2026-10-07")).toBe(1);
  });

  it("data final antes do início dá zero", () => {
    expect(contarOcorrencias("2026-10-07T14:00:00", "semanal", "2026-10-06")).toBe(0);
  });
});

describe("motivo da sugestão de cobrança", () => {
  it("falta", () => {
    expect(motivoDaFalta(sugestao())).toBe("A configuração prevê cobrança de falta.");
    expect(motivoDaFalta(sugestao({ cobra_falta: false }))).toBe("A configuração não prevê cobrança de falta.");
    expect(motivoDaFalta(sugestao({ cobra_falta: null }))).toBe("O psicólogo não tem configuração de atendimento.");
  });

  it("cancelamento pelo paciente", () => {
    expect(motivoDoCancelamento(sugestao())).toBe("Cancelamento com menos de 24 horas de antecedência.");
    expect(motivoDoCancelamento(sugestao({ cancelamento_pelo_paciente: { tardio: false, cobrar: false } })))
      .toBe("Cancelamento com 24 horas ou mais de antecedência.");
    expect(motivoDoCancelamento(sugestao({ cobra_cancelamento_tardio: false, antecedencia_cancelamento_horas: 1 })))
      .toBe(
        "Cancelamento com menos de 1 hora de antecedência, " +
          "e a configuração não prevê cobrança de cancelamento tardio.",
      );
    expect(
      motivoDoCancelamento(
        sugestao({ antecedencia_cancelamento_horas: null, cancelamento_pelo_paciente: { tardio: null, cobrar: false } }),
      ),
    ).toBe("O psicólogo não tem configuração de atendimento.");
  });

  it("a configuração de exemplo é coerente com a sugestão", () => {
    expect(CONFIGURACAO.antecedencia_cancelamento_horas).toBe(sugestao().antecedencia_cancelamento_horas);
  });
});
