import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import {
  chamadas,
  digitar,
  escolherOpcao,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { ADULTO, AGORA_TESTE, buscaPorNome, COM_NOME_SOCIAL, JULIANA_CAIO, MENOR } from "../../testes/pacientes";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "./TelaListaPacientes";
import "./TelaDetalhePaciente";

/** A lista aberta pela secretária, com o endereço visível para o teste. */
function abrirLista(rotas: Parameters<typeof simularApiLogado>[1]) {
  const api = simularApiLogado(SECRETARIA, rotas);
  renderizarAppComEndereco("/pacientes");
  return api;
}

const listagens = (api: ReturnType<typeof simularApiLogado>) =>
  chamadas(api).filter((chamada) => chamada.startsWith("GET /api/pacientes"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("lista de pacientes", () => {
  it("abre com os ativos, mostra nascimento com idade, telefone e situação, e não mostra o CPF", async () => {
    const api = abrirLista({ "GET /api/pacientes": respostaJson(200, [ADULTO, { ...MENOR, telefone: "11999990000" }]) });

    const tabela = await screen.findByRole("table", { name: "Pacientes" });
    expect(listagens(api)).toEqual(["GET /api/pacientes?ativo=true"]);
    expect(within(tabela).getByText("Maria Souza")).toBeTruthy();
    expect(within(tabela).getByText("15/03/1990 (36 anos)")).toBeTruthy();
    expect(within(tabela).getByText("03/05/2015 (11 anos)")).toBeTruthy();
    // DF8-6: o telefone gravado só com dígitos aparece formatado
    expect(within(tabela).getAllByText("(11) 99999-0000")).toHaveLength(2);
    expect(within(tabela).getAllByText("Ativo")).toHaveLength(2);
    // DF2-3: nem com máscara nem só com dígitos
    expect(tabela.textContent).not.toContain("123.456.789-09");
    expect(tabela.textContent).not.toContain("12345678909");
    expect(within(tabela).queryByText("CPF")).toBeNull();
  });

  it("nome social em destaque e o nome completo abaixo", async () => {
    abrirLista({ "GET /api/pacientes": respostaJson(200, [COM_NOME_SOCIAL]) });

    const tabela = await screen.findByRole("table", { name: "Pacientes" });
    const social = within(tabela).getByText("Alex Lima");
    const completo = within(tabela).getByText("Alexandre Lima");
    // O nome social vem primeiro e em negrito; o completo, menor, depois dele.
    expect(social.compareDocumentPosition(completo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(social.className).toContain("MuiTypography-body2");
    expect(completo.className).toContain("MuiTypography-caption");
  });

  it.each(["Juliana", "Caio"])("a busca por %s acha a paciente pelo nome civil ou pelo social (0.25.0)", async (busca) => {
    const api = abrirLista({ "GET /api/pacientes": buscaPorNome([ADULTO, JULIANA_CAIO]) });
    await screen.findByRole("table", { name: "Pacientes" });

    digitar("Buscar por nome ou CPF", busca);
    await waitFor(() => expect(listagens(api)).toContain(`GET /api/pacientes?busca=${busca}&ativo=true`));

    const tabela = screen.getByRole("table", { name: "Pacientes" });
    await waitFor(() => expect(within(tabela).queryByText("Maria Souza")).toBeNull());
    const social = within(tabela).getByText("Caio Campos");
    const civil = within(tabela).getByText("Juliana Pereira Campos");
    expect(social.className).toContain("MuiTypography-body2");
    expect(civil.className).toContain("MuiTypography-caption");
  });

  it("consulta a API depois da pausa de digitação, e não a cada tecla", async () => {
    const api = abrirLista({ "GET /api/pacientes": respostaJson(200, [ADULTO]) });
    await screen.findByRole("table", { name: "Pacientes" });

    digitar("Buscar por nome ou CPF", "M");
    digitar("Buscar por nome ou CPF", "Ma");
    digitar("Buscar por nome ou CPF", "Mar");
    expect(listagens(api)).toHaveLength(1);

    await waitFor(() => expect(listagens(api)).toHaveLength(2));
    expect(listagens(api)[1]).toBe("GET /api/pacientes?busca=Mar&ativo=true");
  });

  it("a busca não aparece no endereço do navegador", async () => {
    const api = abrirLista({ "GET /api/pacientes": respostaJson(200, [ADULTO]) });
    await screen.findByRole("table", { name: "Pacientes" });

    digitar("Buscar por nome ou CPF", "123.456");
    await waitFor(() => expect(listagens(api)).toHaveLength(2));
    // O backend decide se é CPF; a tela manda o texto como foi digitado.
    expect(listagens(api)[1]).toBe("GET /api/pacientes?busca=123.456&ativo=true");
    expect(screen.getByTestId("endereco").textContent).toBe("/pacientes");
  });

  it("o filtro de situação chega à API", async () => {
    const api = abrirLista({ "GET /api/pacientes": respostaJson(200, [ADULTO]) });
    await screen.findByRole("table", { name: "Pacientes" });

    escolherOpcao("Situação", "Inativos");
    await waitFor(() => expect(listagens(api)).toHaveLength(2));
    expect(listagens(api)[1]).toBe("GET /api/pacientes?ativo=false");

    escolherOpcao("Situação", "Todos");
    await waitFor(() => expect(listagens(api)).toHaveLength(3));
    expect(listagens(api)[2]).toBe("GET /api/pacientes");
    expect(screen.getByTestId("endereco").textContent).toBe("/pacientes");
  });

  it("lista vazia mostra a mensagem", async () => {
    abrirLista({ "GET /api/pacientes": respostaJson(200, []) });
    expect(await screen.findByText("Nenhum paciente encontrado.")).toBeTruthy();
  });

  it("clicar na linha abre o detalhe", async () => {
    abrirLista({
      "GET /api/pacientes": respostaJson(200, [ADULTO]),
      [`GET /api/pacientes/${ADULTO.id}`]: respostaJson(200, ADULTO),
    });
    const tabela = await screen.findByRole("table", { name: "Pacientes" });
    fireEvent.click(within(tabela).getByText("(11) 99999-0000"));

    expect(await screen.findByRole("heading", { name: "Maria Souza" })).toBeTruthy();
    expect(screen.getByTestId("endereco").textContent).toBe(`/pacientes/${ADULTO.id}`);
  });

  it("pagina de 25 em 25 na própria tela", async () => {
    const muitos = Array.from({ length: 30 }, (_, i) => ({
      ...ADULTO,
      id: `aaaaaaaa-0000-0000-0000-${String(i).padStart(12, "0")}`,
      nome_completo: `Paciente ${String(i + 1).padStart(2, "0")}`,
    }));
    const api = abrirLista({ "GET /api/pacientes": respostaJson(200, muitos) });

    const tabela = await screen.findByRole("table", { name: "Pacientes" });
    expect(within(tabela).getAllByRole("row")).toHaveLength(26);
    expect(screen.getByText("1 a 25 de 30")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    expect(within(tabela).getAllByRole("row")).toHaveLength(6);
    expect(within(tabela).getByText("Paciente 30")).toBeTruthy();
    expect(listagens(api)).toHaveLength(1);
  });

  it("o menu tem a entrada Pacientes", async () => {
    abrirLista({ "GET /api/pacientes": respostaJson(200, []) });
    await screen.findByText("Nenhum paciente encontrado.");
    const menus = screen.getAllByRole("navigation", { name: "Menu principal" });
    expect(within(menus[0]).getByRole("link", { name: "Pacientes" })).toBeTruthy();
    expect(within(menus[0]).queryByRole("link", { name: "Novo paciente" })).toBeNull();
  });
});
