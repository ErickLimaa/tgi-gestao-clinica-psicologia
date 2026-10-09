// Menus da F6: à esquerda, só as telas do dia a dia; no nome, no topo, Minha
// conta, as telas de administração permitidas, a linha separadora e Sair.

import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import type { Usuario } from "../api/tipos";
import { CHAVE_TOKEN } from "../auth/token";
import {
  ADMIN,
  PSICOLOGA,
  renderizarApp,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../testes/auxiliares";

import "../telas/inicio/TelaInicio";
import "../auth/TelaLogin";

function abrir(usuario: Usuario) {
  simularApiLogado(usuario, {
    "GET /api/agendamentos": respostaJson(200, []),
    "GET /api/usuarios/psicologos": respostaJson(200, []),
    "GET /api/cobrancas": respostaJson(200, []),
    [`GET /api/usuarios/${usuario.id}/horarios`]: respostaJson(200, []),
  });
  renderizarApp("/");
}

async function itensDoMenuDoNome(usuario: Usuario): Promise<string[]> {
  fireEvent.click(await screen.findByRole("button", { name: usuario.nome }));
  const menu = await screen.findByRole("menu");
  return within(menu)
    .getAllByRole("menuitem")
    .map((item) => item.textContent ?? "");
}

describe("menus", () => {
  it.each([
    ["administrador", ADMIN, ["Início", "Agenda", "Pacientes"], ["Minha conta", "Configurações", "Usuários", "Auditoria", "Sair"]],
    [
      "psicóloga",
      PSICOLOGA,
      ["Início", "Agenda", "Pacientes", "Prontuários", "Financeiro", "Assistente"],
      ["Minha conta", "Configurações", "Usuários", "Sair"],
    ],
    ["secretária", SECRETARIA, ["Início", "Agenda", "Pacientes", "Financeiro"], ["Minha conta", "Sair"]],
  ])("%s: menu da esquerda e menu do nome", async (_, usuario, esquerda, doNome) => {
    abrir(usuario);
    const menu = await screen.findByRole("navigation", { name: "Menu principal" });

    expect(within(menu).getAllByRole("link").map((item) => item.textContent)).toEqual(esquerda);
    expect(await itensDoMenuDoNome(usuario)).toEqual(doNome);
    // A linha separadora fica antes de Sair.
    const separador = within(screen.getByRole("menu")).getByRole("separator");
    expect(separador.nextElementSibling?.textContent).toBe("Sair");
  });

  it("não há mais o botão Sair solto no topo", async () => {
    abrir(PSICOLOGA);
    await screen.findByRole("navigation", { name: "Menu principal" });

    expect(screen.queryByRole("button", { name: "Sair" })).toBeNull();
  });

  it("Sair pelo menu do nome apaga o token e volta ao login", async () => {
    abrir(SECRETARIA);
    await itensDoMenuDoNome(SECRETARIA);

    fireEvent.click(screen.getByRole("menuitem", { name: "Sair" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy());
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBeNull();
  });
});
