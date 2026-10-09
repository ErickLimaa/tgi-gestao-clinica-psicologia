import { describe, expect, it } from "vitest";

import { formatarTelefone } from "./telefone";
import { semPreenchimento, VALOR_SEM_PREENCHIMENTO } from "./semPreenchimento";

describe("formatarTelefone", () => {
  it("formata 11 dígitos (celular)", () => {
    expect(formatarTelefone("12945872589")).toBe("(12) 94587-2589");
    expect(formatarTelefone("(12) 94587-2589")).toBe("(12) 94587-2589");
    expect(formatarTelefone("12 94587 2589")).toBe("(12) 94587-2589");
  });

  it("formata 10 dígitos (fixo)", () => {
    expect(formatarTelefone("1245872589")).toBe("(12) 4587-2589");
  });

  it("devolve como está nos outros tamanhos", () => {
    expect(formatarTelefone("4587-2589")).toBe("4587-2589");
    expect(formatarTelefone("+55 12 94587-2589")).toBe("+55 12 94587-2589");
    expect(formatarTelefone("ramal 12")).toBe("ramal 12");
    expect(formatarTelefone("")).toBe("");
    expect(formatarTelefone(null)).toBe("");
  });
});

describe("semPreenchimento", () => {
  it("usa um valor que o navegador não reconhece e um name neutro e estável", () => {
    const atributos = semPreenchimento("telefone");
    expect(atributos.autoComplete).toBe(VALOR_SEM_PREENCHIMENTO);
    expect(atributos.name).toMatch(/^campo-[a-z0-9]+$/);
    expect(atributos.name).not.toMatch(/nome|tel|mail|cpf/i);
    expect(semPreenchimento("telefone")).toEqual(atributos);
    expect(semPreenchimento("nome_completo").name).not.toBe(atributos.name);
  });
});
