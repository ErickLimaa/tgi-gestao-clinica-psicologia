// Login por inatividade (DF4-6), com relógio simulado: renovação com uso, saída
// sem uso, reentrada com texto clínico não salvo e falha na renovação.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";

import {
  campo,
  digitar,
  PSICOLOGA,
  RENOVACAO,
  renderizarAppComEndereco,
  respostaDeLogin,
  respostaJson,
  simularApiLogado,
} from "../testes/auxiliares";
import { RASCUNHO, rotasDaSessao } from "../testes/clinico";
import { INTERVALO_VERIFICACAO_MS, MENSAGEM_INATIVIDADE } from "./ContextoAuth";
import { CHAVE_TOKEN } from "./token";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "../telas/inicio/TelaInicio";
import "../telas/prontuarios/TelaSessao";
import "./TelaLogin";

const MINUTO = 60_000;

/** A tela inicial pede os atendimentos de hoje e os sem sessão; aqui, listas vazias. */
const ROTAS_DO_INICIO = { "GET /api/agendamentos": respostaJson(200, []) };

/** Renovações em sequência: o F5 recebe o primeiro token, as seguintes os próximos. */
function renovacoes(...tokens: string[]) {
  let vez = 0;
  return () => respostaDeLogin(PSICOLOGA, tokens[Math.min(vez++, tokens.length - 1)]);
}

function quantasRenovacoes(api: ReturnType<typeof simularApiLogado>): number {
  return api.mock.calls.filter(([url, init]) => `${init?.method} ${new URL(String(url)).pathname}` === RENOVACAO).length;
}

/** Avança o relógio em passos da verificação, como o tempo passaria de verdade. */
async function passar(minutos: number) {
  for (let feito = 0; feito < minutos * MINUTO; feito += INTERVALO_VERIFICACAO_MS) {
    await act(async () => {
      vi.advanceTimersByTime(INTERVALO_VERIFICACAO_MS);
    });
  }
}

function usar() {
  fireEvent.keyDown(document.body, { key: "Shift" });
}

beforeEach(() => {
  // O relógio anda sozinho (para o findBy funcionar) e também aos saltos.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-10-06T15:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("sessão por inatividade (DF4-6)", () => {
  it("no F5, entra pela renovação", async () => {
    const api = simularApiLogado(PSICOLOGA, { ...ROTAS_DO_INICIO, [RENOVACAO]: renovacoes("token-do-f5") });
    renderizarAppComEndereco("/");

    expect(await screen.findByText("Olá, Paula Psicóloga.")).toBeTruthy();
    expect(quantasRenovacoes(api)).toBe(1);
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("token-do-f5");
  });

  it("com atividade, renova antes de vencer, e o token novo passa a ser usado", async () => {
    const api = simularApiLogado(PSICOLOGA, { ...ROTAS_DO_INICIO, [RENOVACAO]: renovacoes("token-do-f5", "token-renovado") });
    renderizarAppComEndereco("/");
    await screen.findByText("Olá, Paula Psicóloga.");

    await passar(5);
    usar();
    await passar(11);

    // Na metade da validade (15 minutos), com uso recente, houve uma renovação
    await waitFor(() => expect(quantasRenovacoes(api)).toBe(2));
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("token-renovado");
    const ultima = api.mock.calls.filter(([url]) => String(url).endsWith("/api/auth/renovar")).at(-1);
    expect((ultima?.[1]?.headers as Record<string, string>).Authorization).toBe("Bearer token-do-f5");

    // Continuando o uso, a sessão segue além dos 30 minutos
    for (let vez = 0; vez < 4; vez += 1) {
      usar();
      await passar(5);
    }
    expect(screen.getByText("Olá, Paula Psicóloga.")).toBeTruthy();
    expect(quantasRenovacoes(api)).toBeGreaterThanOrEqual(3);
  });

  it("sem atividade, não renova e, em 30 minutos, sai com a mensagem", async () => {
    const api = simularApiLogado(PSICOLOGA, { ...ROTAS_DO_INICIO, [RENOVACAO]: renovacoes("token-do-f5") });
    renderizarAppComEndereco("/");
    await screen.findByText("Olá, Paula Psicóloga.");

    await passar(29);
    expect(screen.getByText("Olá, Paula Psicóloga.")).toBeTruthy();
    await passar(1);

    expect(await screen.findByText(MENSAGEM_INATIVIDADE)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
    expect(quantasRenovacoes(api)).toBe(1);
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBeNull();
  });

  it("com texto clínico não salvo, a inatividade abre o diálogo de reentrada, e não o login", async () => {
    simularApiLogado(PSICOLOGA, { ...rotasDaSessao(RASCUNHO), [RENOVACAO]: renovacoes("token-do-f5") });
    renderizarAppComEndereco(`/sessoes/${RASCUNHO.id}`);
    await screen.findByRole("heading", { name: "Maria Souza" });
    digitar("Registro de evolução", "texto ainda não salvo");

    await passar(31);

    expect(await screen.findByRole("dialog", { name: "Entrar novamente" })).toBeTruthy();
    expect(screen.getByTestId("endereco").textContent).toBe(`/sessoes/${RASCUNHO.id}`);
    expect(campo("Registro de evolução").value).toBe("texto ainda não salvo");
    expect(screen.queryByText(MENSAGEM_INATIVIDADE)).toBeNull();
  });

  it("falha na renovação, como o limite absoluto da sessão, leva ao login com o detalhe", async () => {
    let vez = 0;
    const api = simularApiLogado(PSICOLOGA, {
      ...ROTAS_DO_INICIO,
      [RENOVACAO]: () =>
        vez++ === 0
          ? respostaDeLogin(PSICOLOGA, "token-do-f5")
          : respostaJson(401, { detalhe: "Sua sessão chegou ao tempo máximo. Entre novamente." }),
    });
    renderizarAppComEndereco("/");
    await screen.findByText("Olá, Paula Psicóloga.");

    await passar(5);
    usar();
    await passar(11);

    expect(await screen.findByText("Sua sessão chegou ao tempo máximo. Entre novamente.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
    expect(quantasRenovacoes(api)).toBe(2);
  });

  it("falha na renovação com texto clínico não salvo abre o diálogo de reentrada", async () => {
    let vez = 0;
    simularApiLogado(PSICOLOGA, {
      ...rotasDaSessao(RASCUNHO),
      [RENOVACAO]: () =>
        vez++ === 0
          ? respostaDeLogin(PSICOLOGA, "token-do-f5")
          : respostaJson(401, { detalhe: "Sua sessão chegou ao tempo máximo. Entre novamente." }),
    });
    renderizarAppComEndereco(`/sessoes/${RASCUNHO.id}`);
    await screen.findByRole("heading", { name: "Maria Souza" });
    digitar("Registro de evolução", "texto ainda não salvo");
    // O fireEvent.change não gera keydown; na digitação de verdade, ele acontece.
    usar();

    await passar(16);

    expect(await screen.findByRole("dialog", { name: "Entrar novamente" })).toBeTruthy();
    expect(campo("Registro de evolução").value).toBe("texto ainda não salvo");
  });
});
