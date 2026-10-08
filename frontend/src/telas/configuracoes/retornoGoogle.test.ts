import { describe, expect, it } from "vitest";

import type { HorarioAtendimento } from "../../api/tipos";
import { agruparPorDia, textoDoBloco } from "./grade";
import { avisoDeFalhas, lerRetornoGoogle, mensagemDeConexao } from "./retornoGoogle";

describe("lerRetornoGoogle", () => {
  it("lê o sucesso com os números do envio", () => {
    expect(lerRetornoGoogle("#google=conectado&enviados=3&falhas=1")).toEqual({
      resultado: "conectado",
      enviados: 3,
      falhas: 1,
    });
  });

  it("traduz cada motivo de erro por código, nunca pelo texto do endereço", () => {
    expect(lerRetornoGoogle("#google=erro&motivo=recusado")).toEqual({
      resultado: "erro",
      mensagem: "A autorização foi cancelada no Google. O Google Calendar não foi conectado.",
    });
    const estranho = lerRetornoGoogle("#google=erro&motivo=<script>alert(1)</script>");
    expect(estranho?.resultado).toBe("erro");
    expect(JSON.stringify(estranho)).not.toContain("script");
  });

  it("sem google= no fragmento, não é a volta do Google", () => {
    expect(lerRetornoGoogle("")).toBeNull();
    expect(lerRetornoGoogle("#token=abc")).toBeNull();
  });

  it("números fora do formato viram zero", () => {
    expect(lerRetornoGoogle("#google=conectado&enviados=-2&falhas=x")).toEqual({
      resultado: "conectado",
      enviados: 0,
      falhas: 0,
    });
  });

  it("frases do sucesso e das falhas", () => {
    expect(mensagemDeConexao(0)).toBe("Google Calendar conectado.");
    expect(mensagemDeConexao(1)).toBe("Google Calendar conectado. 1 agendamento enviado ao Google.");
    expect(mensagemDeConexao(4)).toBe("Google Calendar conectado. 4 agendamentos enviados ao Google.");
    expect(avisoDeFalhas(2)).toBe(
      '2 agendamentos não foram enviados ao Google. Use "Reenviar pendentes" para tentar de novo.',
    );
  });
});

function bloco(id: string, dia: number, inicio: string, fim: string): HorarioAtendimento {
  return {
    id,
    psicologo_id: "p",
    dia_semana: dia,
    hora_inicio: inicio,
    hora_fim: fim,
    criado_em: "2026-10-01T12:00:00-03:00",
    atualizado_em: "2026-10-01T12:00:00-03:00",
  };
}

describe("grade de horários", () => {
  it("agrupa por dia, de segunda a domingo, em ordem de início", () => {
    const grupos = agruparPorDia([
      bloco("b", 1, "13:00:00", "18:00:00"),
      bloco("a", 1, "08:00:00", "12:00:00"),
      bloco("c", 7, "09:00:00", "10:00:00"),
    ]);

    expect([...grupos.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(grupos.get(1)?.map((item) => item.id)).toEqual(["a", "b"]);
    expect(grupos.get(3)).toEqual([]);
    expect(grupos.get(7)?.map((item) => item.id)).toEqual(["c"]);
  });

  it("texto do bloco com o dia e as horas curtas", () => {
    expect(textoDoBloco(bloco("a", 6, "08:00:00", "12:30:00"))).toBe("Sábado, 08:00 às 12:30");
  });
});
