// Segurança da agenda: depois de abrir a agenda, criar e editar um
// agendamento, nenhum dado de paciente vai para o armazenamento do navegador,
// para o console ou para o endereço.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import { CHAVE_TOKEN } from "../../auth/token";
import {
  campo,
  chamadas,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { AGORA_AGENDA, agendamento, CONFIGURACAO, GRADE } from "../../testes/agenda";
import { ADULTO } from "../../testes/pacientes";

// A tela é carregada sob demanda (DF3-5). Importá-la aqui faz o Vitest
// prepará-la antes dos testes, e o import() da rota fica imediato.
import "./TelaAgenda";


const ITEM = agendamento();
const DADOS_PESSOAIS = ["Maria", "Souza", "12345678909", "123.456.789-09", "99999-0000", "maria@exemplo.com", "1990-03-15"];
const METODOS_DO_CONSOLE = ["log", "info", "warn", "error", "debug"] as const;

function semDadoPessoal(texto: string): void {
  for (const dado of DADOS_PESSOAIS) {
    expect(texto).not.toContain(dado);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_AGENDA);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("segurança dos dados na agenda", () => {
  it("abrir, criar e editar não deixa dado de paciente no navegador, no console nem no endereço", async () => {
    const espioes = METODOS_DO_CONSOLE.map((metodo) => vi.spyOn(console, metodo));
    localStorage.setItem("clinica.email", "sara@clinica.com");
    const api = simularApiLogado(SECRETARIA, {
      "GET /api/usuarios/psicologos": respostaJson(200, [{ id: PSICOLOGA.id, nome: PSICOLOGA.nome }]),
      [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, GRADE),
      [`GET /api/usuarios/${PSICOLOGA.id}/configuracao`]: respostaJson(200, CONFIGURACAO),
      [`GET /api/usuarios/${PSICOLOGA.id}/horarios-livres`]: respostaJson(200, [
        { inicio: "2026-10-08T08:00:00-03:00", fim: "2026-10-08T18:00:00-03:00" },
      ]),
      "GET /api/agendamentos": respostaJson(200, [ITEM]),
      "GET /api/pacientes": respostaJson(200, [ADULTO]),
      "POST /api/agendamentos": respostaJson(201, ITEM),
      [`PATCH /api/agendamentos/${ITEM.id}`]: respostaJson(200, ITEM),
    });
    const enderecos: string[] = [];
    const anotarEndereco = () => enderecos.push(screen.getByTestId("endereco").textContent ?? "");

    renderizarAppComEndereco("/agenda");
    await waitFor(() => expect(document.querySelector(".fc-event[aria-label]")).not.toBeNull());
    anotarEndereco();

    // Cria
    fireEvent.click(screen.getByRole("button", { name: "Novo agendamento" }));
    const novo = screen.getByRole("dialog", { name: "Novo agendamento" });
    const paciente = campo("Paciente", novo);
    paciente.focus();
    fireEvent.change(paciente, { target: { value: "Mar" } });
    fireEvent.click(await screen.findByRole("option", { name: /Maria Souza/ }));
    await waitFor(() => expect((within(novo).getByRole("gridcell", { name: "8" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(novo).getByRole("gridcell", { name: "8" }));
    fireEvent.click(await within(novo).findByRole("button", { name: "09:00" }));
    fireEvent.click(within(within(novo).getByRole("group", { name: "Modalidade" })).getByRole("button", { name: "Presencial" }));
    fireEvent.click(within(novo).getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Agendamento criado.")).toBeTruthy();
    anotarEndereco();

    // Edita
    fireEvent.click(document.querySelector(".fc-event[aria-label]") as HTMLElement);
    fireEvent.click(within(screen.getByRole("dialog", { name: "Agendamento" })).getByRole("button", { name: "Editar" }));
    const edicao = screen.getByRole("dialog", { name: "Editar agendamento" });
    fireEvent.click(within(within(edicao).getByRole("group", { name: "Modalidade" })).getByRole("button", { name: "Online" }));
    fireEvent.click(within(edicao).getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Agendamento atualizado.")).toBeTruthy();
    anotarEndereco();

    expect(chamadas(api)).toContain("GET /api/pacientes?busca=Mar&ativo=true");
    expect(enderecos).toEqual(["/agenda", "/agenda", "/agenda"]);
    enderecos.forEach(semDadoPessoal);

    expect(Object.keys(sessionStorage)).toEqual([CHAVE_TOKEN]);
    expect(Object.keys(localStorage)).toEqual(["clinica.email"]);
    semDadoPessoal(JSON.stringify({ ...sessionStorage }));
    semDadoPessoal(JSON.stringify({ ...localStorage }));
    semDadoPessoal(JSON.stringify(window.history.state ?? null));

    for (const espiao of espioes) {
      for (const argumentos of espiao.mock.calls) {
        semDadoPessoal(argumentos.map((argumento) => String(argumento)).join(" "));
      }
    }
  });
});
