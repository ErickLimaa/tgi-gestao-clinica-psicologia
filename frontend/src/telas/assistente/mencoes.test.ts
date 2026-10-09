import { describe, expect, it } from "vitest";

import type { Mencao, PacienteMencionado } from "./mencoes";
import {
  aplicarEdicao,
  buscaEmAndamento,
  inserirMencao,
  montarEnvio,
  trocarMarcadores,
} from "./mencoes";

const MARIA: PacienteMencionado = { id: "id-maria", nome_completo: "Maria Souza", nome_social: null };
const ALEX: PacienteMencionado = { id: "id-alex", nome_completo: "Alexandre Lima", nome_social: "Alex Lima" };

/** "Agende @Maria Souza amanhã" com a menção nas posições certas. */
function comMaria() {
  return inserirMencao("Agende @Ma amanhã", [], 7, 10, MARIA);
}

describe("inserir menção", () => {
  it("troca o @termo pelo nome e guarda a posição", () => {
    const estado = comMaria();
    expect(estado.texto).toBe("Agende @Maria Souza amanhã");
    expect(estado.mencoes).toEqual([{ inicio: 7, fim: 19, paciente: MARIA }]);
    expect(estado.cursor).toBe(20);
  });

  it("usa o nome social em destaque", () => {
    const estado = inserirMencao("@Al", [], 0, 3, ALEX);
    expect(estado.texto).toBe("@Alex Lima ");
  });
});

describe("busca em andamento", () => {
  it("acha o termo depois do @ no começo de uma palavra", () => {
    expect(buscaEmAndamento("Agende @Mar", 11, [])).toEqual({ inicio: 7, termo: "Mar" });
    expect(buscaEmAndamento("@", 1, [])).toEqual({ inicio: 0, termo: "" });
  });

  it("não abre em e-mail, dentro de menção nem depois de quebra de linha", () => {
    expect(buscaEmAndamento("ana@clinica", 11, [])).toBeNull();
    const { texto, mencoes } = comMaria();
    expect(buscaEmAndamento(texto, 12, mencoes)).toBeNull();
    expect(buscaEmAndamento("@Ma\nb", 5, [])).toBeNull();
  });
});

describe("edição do texto", () => {
  it("digitar fora da menção desloca a posição dela", () => {
    const { texto, mencoes } = comMaria();
    const novo = `Por favor, ${texto}`;
    const estado = aplicarEdicao(texto, novo, mencoes);
    expect(estado.texto).toBe(novo);
    expect(estado.mencoes[0]).toMatchObject({ inicio: 18, fim: 30 });
  });

  it("digitar logo depois da menção não a desfaz", () => {
    const { texto, mencoes } = comMaria();
    const novo = texto.slice(0, 19) + "!" + texto.slice(19);
    expect(aplicarEdicao(texto, novo, mencoes).mencoes).toHaveLength(1);
  });

  it("Backspace no fim da menção remove a menção inteira", () => {
    const { texto, mencoes } = comMaria();
    const novo = texto.slice(0, 18) + texto.slice(19); // apaga o "a" final
    const estado = aplicarEdicao(texto, novo, mencoes);
    expect(estado.texto).toBe("Agende  amanhã");
    expect(estado.mencoes).toEqual([]);
    expect(estado.cursor).toBe(7);
  });

  it("digitar dentro da menção remove a menção inteira e mantém o que foi digitado", () => {
    const { texto, mencoes } = comMaria();
    const novo = texto.slice(0, 12) + "x" + texto.slice(12);
    const estado = aplicarEdicao(texto, novo, mencoes);
    expect(estado.texto).toBe("Agende x amanhã");
    expect(estado.mencoes).toEqual([]);
    expect(estado.texto).not.toContain("Maria");
  });

  it("apagar um trecho que pega parte de duas menções remove as duas", () => {
    const um = inserirMencao("@Ma e @Al", [], 0, 3, MARIA);
    const dois = inserirMencao(um.texto, um.mencoes, um.texto.indexOf("@Al"), um.texto.length, ALEX);
    const texto = dois.texto; // "@Maria Souza e @Alex Lima "
    const novo = texto.slice(0, 8) + texto.slice(20);
    const estado = aplicarEdicao(texto, novo, dois.mencoes);
    expect(estado.mencoes).toEqual([]);
    expect(estado.texto).not.toMatch(/Maria|Alex/);
  });
});

describe("envio", () => {
  it("troca as menções por marcadores e manda só os ids", () => {
    const { texto, mencoes } = comMaria();
    expect(montarEnvio(texto, mencoes)).toEqual({
      texto: "Agende @P1 amanhã",
      mencoes: { P1: "id-maria" },
      pacientes: { P1: MARIA },
    });
  });

  it("duas menções viram P1 e P2, e o mesmo paciente repete o marcador", () => {
    const mencoes: Mencao[] = [
      { inicio: 0, fim: 12, paciente: MARIA },
      { inicio: 15, fim: 25, paciente: ALEX },
      { inicio: 28, fim: 40, paciente: MARIA },
    ];
    const texto = "@Maria Souza e @Alex Lima e @Maria Souza";
    const envio = montarEnvio(texto, mencoes);
    expect(envio.texto).toBe("@P1 e @P2 e @P1");
    expect(envio.mencoes).toEqual({ P1: "id-maria", P2: "id-alex" });
    expect(JSON.stringify({ texto: envio.texto, mencoes: envio.mencoes })).not.toMatch(/Maria|Alex|Souza|Lima/);
  });
});

describe("troca dos marcadores na resposta", () => {
  it("P1 e @P1 viram o nome em destaque; marcador fora do mapa fica", () => {
    const pedacos = trocarMarcadores("Marquei @P1. P1 confirmou, mas P3 não.", { P1: ALEX });
    expect(pedacos).toEqual([
      { tipo: "texto", texto: "Marquei " },
      { tipo: "paciente", texto: "Alex Lima" },
      { tipo: "texto", texto: ". " },
      { tipo: "paciente", texto: "Alex Lima" },
      { tipo: "texto", texto: " confirmou, mas P3 não." },
    ]);
  });
});
