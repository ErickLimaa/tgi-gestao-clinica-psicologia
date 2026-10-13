import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import type { Cobranca, Usuario } from "../../api/tipos";
import {
  escolherOpcao,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { cobranca, PSICOLOGO_OUTRO } from "../../testes/financeiro";
import { ADULTO, AGORA_TESTE, COM_NOME_SOCIAL } from "../../testes/pacientes";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "./TelaFinanceiro";
import "./TelaCobranca";
import "../pacientes/TelaDetalhePaciente";
import "../inicio/TelaInicio";

// Hoje nos testes: terça, 06/10/2026.
const LISTA: Cobranca[] = [
  cobranca(),
  cobranca({
    id: "77777777-0000-0000-0000-000000000002",
    paciente: { id: COM_NOME_SOCIAL.id, nome: "Alexandre Lima", nome_social: "Alex Lima" },
    psicologo: PSICOLOGO_OUTRO,
    valor: "0.20",
    total_pago: "0.10",
    saldo: "0.10",
    situacao: "parcial",
    data_vencimento: "2026-10-01",
  }),
  cobranca({
    id: "77777777-0000-0000-0000-000000000003",
    valor: "999.99",
    saldo: "0.00",
    situacao: "cancelada",
    cancelada: true,
    motivo_cancelamento: "isencao",
  }),
];

type Rotas = Parameters<typeof simularApiLogado>[1];

function abrir(usuario: Usuario = SECRETARIA, rotas: Rotas = {}, rota = "/financeiro") {
  const api = simularApiLogado(usuario, {
    "GET /api/cobrancas": respostaJson(200, LISTA),
    "GET /api/usuarios/psicologos": respostaJson(200, [{ id: PSICOLOGA.id, nome: PSICOLOGA.nome }, PSICOLOGO_OUTRO]),
    ...rotas,
  });
  renderizarAppComEndereco(rota);
  return api;
}

/** Parâmetros de cada consulta de cobranças, na ordem. */
function consultas(api: ReturnType<typeof simularApiLogado>): Record<string, string>[] {
  return api.mock.calls
    .map(([endereco]) => new URL(String(endereco)))
    .filter((url) => url.pathname === "/api/cobrancas")
    .map((url) => Object.fromEntries(url.searchParams));
}

const endereco = () => screen.getByTestId("endereco").textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("lista do financeiro", () => {
  it("abre no mês atual, com os totais sem as canceladas, somados em centavos", async () => {
    const api = abrir();
    await screen.findByRole("table", { name: "Cobranças" });

    expect(screen.getByRole("heading", { name: "outubro de 2026" })).toBeTruthy();
    expect(consultas(api)[0]).toEqual({ de: "2026-10-01T00:00:00-03:00", ate: "2026-11-01T00:00:00-03:00" });
    expect(within(screen.getByRole("group", { name: "Cobrado" })).getByText("R$ 150,20")).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Recebido" })).getByText("R$ 0,10")).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Em aberto" })).getByText("R$ 150,10")).toBeTruthy();
  });

  it("as setas trocam o mês, e Todo o período tira as datas", async () => {
    const api = abrir();
    await screen.findByRole("table", { name: "Cobranças" });

    fireEvent.click(screen.getByRole("button", { name: "Mês anterior" }));
    await waitFor(() => expect(consultas(api).at(-1)).toMatchObject({ de: "2026-09-01T00:00:00-03:00", ate: "2026-10-01T00:00:00-03:00" }));
    expect(screen.getByRole("heading", { name: "setembro de 2026" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
    fireEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
    await waitFor(() => expect(consultas(api).at(-1)).toMatchObject({ de: "2026-11-01T00:00:00-03:00" }));

    fireEvent.click(screen.getByLabelText("Todo o período"));
    await waitFor(() => expect(consultas(api).at(-1)).toEqual({}));
    expect((screen.getByRole("button", { name: "Mês anterior" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("situação, Só vencidas e psicólogo chegam à API", async () => {
    const api = abrir();
    await screen.findByRole("table", { name: "Cobranças" });

    escolherOpcao("Situação", "Parcial");
    await waitFor(() => expect(consultas(api).at(-1)).toMatchObject({ situacao: "parcial" }));
    fireEvent.click(screen.getByLabelText("Só vencidas"));
    await waitFor(() => expect(consultas(api).at(-1)).toMatchObject({ situacao: "parcial", vencidas: "true" }));
    escolherOpcao("Psicólogo", PSICOLOGO_OUTRO.nome);
    await waitFor(() => expect(consultas(api).at(-1)).toMatchObject({ psicologo_id: PSICOLOGO_OUTRO.id }));
    expect(endereco()).toBe("/financeiro");
  });

  it("a coluna de psicólogo e o filtro de psicólogo aparecem só para a secretária", async () => {
    abrir(SECRETARIA);
    const tabela = await screen.findByRole("table", { name: "Cobranças" });
    expect(within(tabela).getByRole("columnheader", { name: "Psicólogo" })).toBeTruthy();
    expect(within(tabela).getByText(PSICOLOGO_OUTRO.nome)).toBeTruthy();
  });

  it("o psicólogo não vê a coluna nem o filtro de psicólogo", async () => {
    const api = abrir(PSICOLOGA);
    const tabela = await screen.findByRole("table", { name: "Cobranças" });
    expect(within(tabela).queryByRole("columnheader", { name: "Psicólogo" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: /Psicólogo/ })).toBeNull();
    expect(api.mock.calls.some(([url]) => String(url).includes("/api/usuarios/psicologos"))).toBe(false);
  });

  it("situação com texto, Vencida marcada e nome social em destaque", async () => {
    abrir();
    const tabela = await screen.findByRole("table", { name: "Cobranças" });
    const linhas = within(tabela).getAllByRole("row").slice(1);

    expect(linhas[0].textContent).toContain("Pendente");
    expect(linhas[0].textContent).not.toContain("Vencida");
    expect(linhas[1].textContent).toContain("Parcial");
    expect(linhas[1].textContent).toContain("Vencida");
    expect(linhas[1].textContent).toContain("Alex Lima");
    expect(linhas[2].textContent).toContain("Cancelada");
    expect(linhas[0].textContent).toContain("R$ 150,00");
  });

  it("clicar na linha abre o detalhe", async () => {
    abrir(SECRETARIA, { "GET /api/cobrancas/77777777-0000-0000-0000-000000000001": respostaJson(200, { ...LISTA[0], pagamentos: [] }) });
    const tabela = await screen.findByRole("table", { name: "Cobranças" });
    fireEvent.click(within(tabela).getAllByRole("row")[1]);

    await waitFor(() => expect(endereco()).toBe("/financeiro/77777777-0000-0000-0000-000000000001"));
  });

  it("lista vazia mostra a mensagem", async () => {
    abrir(SECRETARIA, { "GET /api/cobrancas": respostaJson(200, []) });
    expect(await screen.findByText("Nenhuma cobrança encontrada.")).toBeTruthy();
  });

  it("Ver cobranças do paciente abre já filtrado, em todo o período, sem nada no endereço", async () => {
    const api = abrir(SECRETARIA, { [`GET /api/pacientes/${ADULTO.id}`]: respostaJson(200, ADULTO) }, `/pacientes/${ADULTO.id}`);
    fireEvent.click(await screen.findByRole("link", { name: "Ver cobranças" }));

    await screen.findByRole("table", { name: "Cobranças" });
    expect(consultas(api)[0]).toEqual({ paciente_id: ADULTO.id });
    expect((screen.getByLabelText("Todo o período") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(/^Paciente/) as HTMLInputElement).value).toBe("Maria Souza");
    expect(endereco()).toBe("/financeiro");
    expect(JSON.stringify(window.history.state ?? null)).not.toContain("Maria");
  });
});

describe("tela inicial: cobranças vencidas (DF5-4)", () => {
  const VENCIDAS = [LISTA[1], cobranca({ id: "x", saldo: "0.20", situacao: "pendente", data_vencimento: "2026-10-02" })];

  it("mostra a quantidade e o valor em aberto, e o link abre o Financeiro com Só vencidas", async () => {
    const api = abrir(SECRETARIA, {
      "GET /api/cobrancas": (url) => respostaJson(200, url.searchParams.get("vencidas") === "true" ? VENCIDAS : LISTA),
      "GET /api/agendamentos": respostaJson(200, []),
    }, "/");

    const cartao = await screen.findByRole("region", { name: "Cobranças vencidas" });
    // F8.1: o indicador mostra a quantidade, em cor de alerta, e o valor em aberto numa linha pequena
    await waitFor(() => expect(within(cartao).getByTestId("valor-do-indicador").textContent).toBe("2"));
    expect(within(cartao).getByText("R$ 0,30 em aberto")).toBeTruthy();
    expect(getComputedStyle(within(cartao).getByTestId("valor-do-indicador")).color).toBe("rgb(179, 38, 30)");
    expect(consultas(api)[0]).toEqual({ vencidas: "true" });

    fireEvent.click(within(cartao).getByRole("link", { name: "Abrir cobranças vencidas" }));
    await screen.findByRole("table", { name: "Cobranças" });
    expect(consultas(api).at(-1)).toEqual({ vencidas: "true" });
    expect((screen.getByLabelText("Só vencidas") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Todo o período") as HTMLInputElement).checked).toBe(true);
  });

  it("sem vencidas, mostra zero, sem o valor em aberto", async () => {
    abrir(PSICOLOGA, { "GET /api/cobrancas": respostaJson(200, []), "GET /api/agendamentos": respostaJson(200, []) }, "/");
    const cartao = await screen.findByRole("region", { name: "Cobranças vencidas" });
    await waitFor(() => expect(within(cartao).getByTestId("valor-do-indicador").textContent).toBe("0"));
    expect(cartao.textContent).not.toContain("em aberto");
  });
});
