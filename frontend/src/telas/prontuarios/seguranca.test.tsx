// Segurança do conteúdo clínico (regra 6 e DF4-3): depois de abrir o
// prontuário e a sessão, editar e salvar, nenhum texto clínico vai para o
// armazenamento do navegador, para o console ou para o endereço. Todo texto
// clínico dos testes leva o MARCADOR, e o teste procura por ele.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";

import { CHAVE_TOKEN } from "../../auth/token";
import {
  digitar,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  simularApiLogado,
} from "../../testes/auxiliares";
import { MARCADOR, PRONTUARIO, RASCUNHO, rotasDaSessao } from "../../testes/clinico";
import { ADULTO } from "../../testes/pacientes";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "./TelaProntuario";
import "./TelaSessao";

const METODOS_DO_CONSOLE = ["log", "info", "warn", "error", "debug"] as const;

function semTextoClinico(texto: string): void {
  expect(texto).not.toContain(MARCADOR);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-06T15:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("segurança do conteúdo clínico", () => {
  it("abrir, editar e salvar prontuário e sessão não deixa texto clínico no navegador, no console nem no endereço", async () => {
    const espioes = METODOS_DO_CONSOLE.map((metodo) => vi.spyOn(console, metodo));
    localStorage.setItem("clinica.email", "paula@clinica.com");
    simularApiLogado(PSICOLOGA, {
      ...rotasDaSessao(RASCUNHO),
      [`GET /api/pacientes/${ADULTO.id}/prontuario`]: respostaJson(200, PRONTUARIO),
      [`PATCH /api/prontuarios/${PRONTUARIO.id}`]: respostaJson(200, {
        ...PRONTUARIO,
        objetivos_trabalho: `Objetivos ${MARCADOR}`,
        atualizado_em: "2026-10-06T12:00:00-03:00",
      }),
      [`PATCH /api/sessoes/${RASCUNHO.id}`]: respostaJson(200, {
        ...RASCUNHO,
        registro_evolucao: `Evolução ${MARCADOR}`,
        atualizado_em: "2026-10-06T12:05:00-03:00",
      }),
    });
    const enderecos: string[] = [];
    const anotar = () => enderecos.push(screen.getByTestId("endereco").textContent ?? "");

    renderizarAppComEndereco(`/pacientes/${ADULTO.id}/prontuario`);
    await screen.findByRole("heading", { name: "Maria Souza" });
    anotar();
    digitar("Objetivos do trabalho", `Objetivos ${MARCADOR}`);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Prontuário salvo.")).toBeTruthy();
    anotar();

    // Abre a sessão pela lista do prontuário
    fireEvent.click(screen.getByText("06/10/2026 10:00"));
    await waitFor(() => expect(screen.getByLabelText(/Registro de evolução/)).toBeTruthy());
    anotar();
    digitar("Registro de evolução", `Evolução ${MARCADOR}`);
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    expect(await screen.findByText("Rascunho salvo.")).toBeTruthy();
    anotar();

    expect(enderecos).toEqual([
      `/pacientes/${ADULTO.id}/prontuario`,
      `/pacientes/${ADULTO.id}/prontuario`,
      `/sessoes/${RASCUNHO.id}`,
      `/sessoes/${RASCUNHO.id}`,
    ]);
    enderecos.forEach(semTextoClinico);

    expect(Object.keys(sessionStorage)).toEqual([CHAVE_TOKEN]);
    expect(Object.keys(localStorage)).toEqual(["clinica.email"]);
    semTextoClinico(JSON.stringify({ ...sessionStorage }));
    semTextoClinico(JSON.stringify({ ...localStorage }));
    semTextoClinico(JSON.stringify(window.history.state ?? null));

    for (const espiao of espioes) {
      for (const argumentos of espiao.mock.calls) {
        semTextoClinico(argumentos.map((argumento) => String(argumento)).join(" "));
      }
    }
  });
});
