import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import {
  ADMIN,
  escolherOpcao,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { itemLog } from "../../testes/administracao";
import { AGORA_TESTE } from "../../testes/pacientes";

import "./TelaAuditoria";

type Rotas = Parameters<typeof simularApiLogado>[1];

const PRIMEIRA = {
  itens: [
    itemLog(30),
    itemLog(29, { usuario: null, acao: "login_falho", entidade: "usuario", entidade_id: null, ip: null }),
    itemLog(28, { acao: "visualizar", entidade: "log_auditoria", entidade_id: null, origem: "assistente_ia" }),
  ],
  proximo: 28,
};
const SEGUNDA = { itens: [itemLog(28), itemLog(27, { acao: "criar", entidade: "cobranca" })], proximo: null };

function abrir(rotas: Rotas = {}) {
  const api = simularApiLogado(ADMIN, {
    "GET /api/auditoria": (url) => respostaJson(200, url.searchParams.get("antes_de") ? SEGUNDA : PRIMEIRA),
    "GET /api/usuarios": respostaJson(200, [ADMIN, PSICOLOGA, SECRETARIA]),
    ...rotas,
  });
  renderizarAppComEndereco("/auditoria");
  return api;
}

/** Parâmetros de cada consulta ao log, na ordem. */
function consultas(api: ReturnType<typeof simularApiLogado>): Record<string, string>[] {
  return api.mock.calls
    .map(([endereco]) => new URL(String(endereco)))
    .filter((url) => url.pathname === "/api/auditoria")
    .map((url) => Object.fromEntries(url.searchParams));
}

const tabela = () => screen.findByRole("table", { name: "Log de auditoria" });
const linhas = () =>
  within(screen.getByRole("table", { name: "Log de auditoria" })).getAllByRole("row").slice(1);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("auditoria", () => {
  it("só com acesso administrativo", async () => {
    simularApiLogado(PSICOLOGA, {});
    renderizarAppComEndereco("/auditoria");

    expect(await screen.findByText("Você não tem acesso a esta tela.")).toBeTruthy();
  });

  it("ao abrir, uma consulta só, com rótulos em português", async () => {
    const api = abrir();
    await tabela();

    expect(consultas(api)).toEqual([{}]);
    const [primeira, segunda, terceira] = linhas();
    expect(within(primeira).getByText("Paula Psicóloga")).toBeTruthy();
    expect(within(primeira).getByText("Alteração")).toBeTruthy();
    expect(within(primeira).getByText("Agendamento")).toBeTruthy();
    expect(within(primeira).getByText("cccccccc")).toBeTruthy();
    expect(within(primeira).getByText("Tela do sistema")).toBeTruthy();
    expect(within(primeira).getByText("06/10/2026 10:30")).toBeTruthy();
    expect(within(primeira).getByRole("button", { name: "IP: 192.168.0.10" })).toBeTruthy();
    expect(within(segunda).getByText("Tentativa de login")).toBeTruthy();
    expect(within(segunda).getByText("Tentativa de entrada recusada")).toBeTruthy();
    expect(within(terceira).getByText("Log de auditoria")).toBeTruthy();
    expect(within(terceira).getByText("Assistente de IA")).toBeTruthy();
  });

  it("os filtros chegam à API com os valores certos, uma consulta por mudança", async () => {
    const api = abrir();
    await tabela();

    escolherOpcao("Usuário", PSICOLOGA.nome);
    await waitFor(() => expect(consultas(api)).toHaveLength(2));
    escolherOpcao("Ação", "Alteração");
    await waitFor(() => expect(consultas(api)).toHaveLength(3));
    escolherOpcao("Entidade", "Cobrança");
    await waitFor(() => expect(consultas(api)).toHaveLength(4));
    escolherOpcao("Origem", "Assistente de IA");
    await waitFor(() => expect(consultas(api)).toHaveLength(5));
    fireEvent.change(screen.getByLabelText("De"), { target: { value: "2026-10-01" } });
    await waitFor(() => expect(consultas(api)).toHaveLength(6));
    fireEvent.change(screen.getByLabelText("Até"), { target: { value: "2026-10-05" } });
    await waitFor(() => expect(consultas(api)).toHaveLength(7));

    expect(consultas(api)[6]).toEqual({
      usuario_id: PSICOLOGA.id,
      acao: "editar",
      entidade: "cobranca",
      origem: "assistente_ia",
      de: "2026-10-01T00:00:00-03:00",
      // O "até" vale o dia inteiro: vai como o início do dia seguinte.
      ate: "2026-10-06T00:00:00-03:00",
    });
  });

  it("escolher o mesmo valor de novo não consulta outra vez", async () => {
    const api = abrir();
    await tabela();

    escolherOpcao("Ação", "Todas");

    await new Promise((resolver) => setTimeout(resolver, 50));
    expect(consultas(api)).toHaveLength(1);
  });

  it("Carregar mais usa o proximo e acrescenta as linhas sem repetir; sem proximo, o botão some", async () => {
    const api = abrir();
    await tabela();
    expect(linhas()).toHaveLength(3);

    fireEvent.click(screen.getByRole("button", { name: "Carregar mais" }));

    await waitFor(() => expect(linhas()).toHaveLength(4));
    expect(consultas(api)).toEqual([{}, { antes_de: "28" }]);
    expect(screen.queryByRole("button", { name: "Carregar mais" })).toBeNull();
  });

  it("Carregar mais mantém os filtros", async () => {
    const api = abrir();
    await tabela();
    escolherOpcao("Ação", "Alteração");
    await waitFor(() => expect(consultas(api)).toHaveLength(2));
    await tabela();

    fireEvent.click(await screen.findByRole("button", { name: "Carregar mais" }));

    await waitFor(() => expect(consultas(api)).toHaveLength(3));
    expect(consultas(api)[2]).toEqual({ acao: "editar", antes_de: "28" });
  });

  it("erro do backend mostra o detalhe", async () => {
    abrir({
      "GET /api/auditoria": respostaJson(422, { detalhe: "A data final deve ser depois da data inicial." }),
    });

    expect(await screen.findByText("A data final deve ser depois da data inicial.")).toBeTruthy();
  });
});
