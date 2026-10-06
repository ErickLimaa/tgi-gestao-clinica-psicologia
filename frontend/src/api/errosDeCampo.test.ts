import { describe, expect, it } from "vitest";

import { ErroApi } from "./cliente";
import { errosPorCampo } from "./errosDeCampo";

const ERRO = new ErroApi(422, "Informe o nome completo.", [
  { campo: "nome_completo", mensagem: "Informe o nome completo." },
  { campo: "nome_completo", mensagem: "Outra mensagem do mesmo campo." },
  { campo: "responsaveis.0.nome", mensagem: "Informe o nome do responsável." },
  { campo: "responsaveis.1.cpf", mensagem: "O CPF deve ter 11 dígitos." },
]);

describe("errosPorCampo", () => {
  it("sem prefixo, devolve todos os campos pelo nome do backend", () => {
    expect(errosPorCampo(ERRO)).toEqual({
      nome_completo: "Informe o nome completo.",
      "responsaveis.0.nome": "Informe o nome do responsável.",
      "responsaveis.1.cpf": "O CPF deve ter 11 dígitos.",
    });
  });

  it("com prefixo, devolve só os campos daquele item da lista", () => {
    expect(errosPorCampo(ERRO, "responsaveis.0.")).toEqual({ nome: "Informe o nome do responsável." });
    expect(errosPorCampo(ERRO, "responsaveis.1.")).toEqual({ cpf: "O CPF deve ter 11 dígitos." });
    expect(errosPorCampo(ERRO, "responsaveis.2.")).toEqual({});
  });

  it("erro que não é da API não marca campo", () => {
    expect(errosPorCampo(new Error("x"))).toEqual({});
    expect(errosPorCampo(null)).toEqual({});
  });
});
