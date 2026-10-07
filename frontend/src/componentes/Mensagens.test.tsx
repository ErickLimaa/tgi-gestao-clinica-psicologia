import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";

import { renderizarAppComEndereco, respostaJson, SECRETARIA, simularApiLogado } from "../testes/auxiliares";
import { ADULTO, AGORA_TESTE } from "../testes/pacientes";
import { DURACAO_MENSAGEM_MS } from "./Mensagens";

// A tela é carregada sob demanda (DF3-5). Importá-la aqui faz o Vitest
// prepará-la antes dos testes, e o import() da rota fica imediato.
import "../telas/pacientes/TelaDetalhePaciente";

const INATIVO = { ...ADULTO, ativo: false, inativado_em: "2026-10-06T10:00:00-03:00" };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("mensagens (DF4-5, item 1)", () => {
  it("o sucesso aparece no canto e some sozinho", async () => {
    let leituras = 0;
    simularApiLogado(SECRETARIA, {
      [`GET /api/pacientes/${ADULTO.id}`]: () => respostaJson(200, leituras++ === 0 ? INATIVO : ADULTO),
      [`POST /api/pacientes/${ADULTO.id}/reativar`]: respostaJson(200, ADULTO),
    });
    renderizarAppComEndereco(`/pacientes/${ADULTO.id}`);
    fireEvent.click(await screen.findByRole("button", { name: "Reativar" }));

    expect(await screen.findByText("Paciente reativado.")).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(DURACAO_MENSAGEM_MS + 1000);
    });
    await vi.waitFor(() => expect(screen.queryByText("Paciente reativado.")).toBeNull());
  });

  it("o erro fica na tela", async () => {
    simularApiLogado(SECRETARIA, {
      [`GET /api/pacientes/${ADULTO.id}`]: respostaJson(200, INATIVO),
      [`POST /api/pacientes/${ADULTO.id}/reativar`]: respostaJson(409, { detalhe: "Este paciente já está ativo." }),
    });
    renderizarAppComEndereco(`/pacientes/${ADULTO.id}`);
    fireEvent.click(await screen.findByRole("button", { name: "Reativar" }));

    expect(await screen.findByText("Este paciente já está ativo.")).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(DURACAO_MENSAGEM_MS * 3);
    });
    expect(screen.getByText("Este paciente já está ativo.")).toBeTruthy();
  });
});
