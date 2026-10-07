// Segurança do financeiro: depois de navegar pela lista e pelo detalhe, com os
// filtros e uma ação, nada vai para o armazenamento do navegador, e o endereço
// não leva nome de paciente nem valores. O administrador não vê o menu nem o
// cartão de vencidas.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import { CHAVE_TOKEN } from "../../auth/token";
import {
  ADMIN,
  escolherOpcao,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { pagamento, PARCIAL } from "../../testes/financeiro";
import { AGORA_TESTE } from "../../testes/pacientes";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "./TelaFinanceiro";
import "./TelaCobranca";
import "../inicio/TelaInicio";

const DADOS = ["Maria", "Souza", "150", "100", "50,00", "50.00"];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("segurança do financeiro", () => {
  it("lista, filtros, detalhe e pagamento não deixam dados no navegador nem no endereço", async () => {
    localStorage.setItem("clinica.email", "sara@clinica.com");
    const espioes = (["log", "info", "warn", "error", "debug"] as const).map((metodo) => vi.spyOn(console, metodo));
    simularApiLogado(SECRETARIA, {
      "GET /api/cobrancas": respostaJson(200, [PARCIAL]),
      "GET /api/usuarios/psicologos": respostaJson(200, []),
      [`GET /api/cobrancas/${PARCIAL.id}`]: respostaJson(200, PARCIAL),
      [`POST /api/cobrancas/${PARCIAL.id}/pagamentos`]: respostaJson(201, pagamento({ id: "p2" })),
    });
    const enderecos: string[] = [];
    const anotar = () => enderecos.push(screen.getByTestId("endereco").textContent ?? "");

    renderizarAppComEndereco("/financeiro");
    await screen.findByRole("table", { name: "Cobranças" });
    escolherOpcao("Situação", "Parcial");
    fireEvent.click(screen.getByLabelText("Só vencidas"));
    anotar();
    // Os filtros refazem a consulta: a tabela é montada de novo.
    await waitFor(() => expect(screen.queryByLabelText("Carregando")).toBeNull());
    const tabela = await screen.findByRole("table", { name: "Cobranças" });
    fireEvent.click(within(tabela).getAllByRole("row")[1]);
    await screen.findByRole("table", { name: "Pagamentos" });
    anotar();
    fireEvent.click(screen.getByRole("button", { name: "Registrar pagamento" }));
    const dialogo = screen.getByRole("dialog", { name: "Registrar pagamento" });
    escolherOpcao("Forma de pagamento", "Pix", dialogo);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Registrar" }));
    expect(await screen.findByText("Pagamento registrado.")).toBeTruthy();
    anotar();

    expect(enderecos).toEqual(["/financeiro", `/financeiro/${PARCIAL.id}`, `/financeiro/${PARCIAL.id}`]);
    for (const endereco of enderecos) {
      for (const dado of DADOS) {
        expect(endereco).not.toContain(dado);
      }
    }
    expect(Object.keys(sessionStorage)).toEqual([CHAVE_TOKEN]);
    expect(Object.keys(localStorage)).toEqual(["clinica.email"]);
    expect(JSON.stringify(window.history.state ?? null)).not.toContain("Maria");
    for (const espiao of espioes) {
      for (const argumentos of espiao.mock.calls) {
        expect(argumentos.map(String).join(" ")).not.toContain("Maria");
      }
    }
  });

  it("o administrador não vê o menu Financeiro nem o cartão de vencidas, e nada pede cobranças", async () => {
    const api = simularApiLogado(ADMIN, { "GET /api/agendamentos": respostaJson(200, []) });
    renderizarAppComEndereco("/");

    await screen.findByText(`Olá, ${ADMIN.nome}.`);
    const menu = screen.getAllByRole("navigation", { name: "Menu principal" })[0];
    expect(within(menu).queryByRole("link", { name: "Financeiro" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Cobranças vencidas" })).toBeNull();
    await waitFor(() => expect(api.mock.calls.length).toBeGreaterThan(0));
    expect(api.mock.calls.some(([url]) => String(url).includes("/api/cobrancas"))).toBe(false);
  });
});
