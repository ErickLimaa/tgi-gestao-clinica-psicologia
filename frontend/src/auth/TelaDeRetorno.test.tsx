// Tela de retorno depois do login: só depois de sessão expirada ou de saída
// por inatividade, e só para o mesmo usuário. "Sair" limpa o retorno. Nada disso
// vai para o armazenamento do navegador.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";

import {
  digitar,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaDeLogin,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../testes/auxiliares";
import { ADULTO } from "../testes/pacientes";
import type { Usuario } from "../api/tipos";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "../telas/inicio/TelaInicio";
import "../telas/pacientes/TelaDetalhePaciente";
import "./TelaLogin";

const DETALHE = `/pacientes/${ADULTO.id}`;
const DESATIVAR = `POST /api/pacientes/${ADULTO.id}/desativar`;
const endereco = () => screen.getByTestId("endereco").textContent;

/** Quem entra no login seguinte; a renovação do F5 é sempre da psicóloga. */
let proximoLogin: Usuario = PSICOLOGA;

function abrirDetalheLogado(rotaDoPaciente: () => Response = () => respostaJson(200, ADULTO)) {
  // O e-mail lembrado não entra nestes testes: o login sai sem marcar a caixa.
  const api = simularApiLogado(PSICOLOGA, {
    [`GET /api/pacientes/${ADULTO.id}`]: rotaDoPaciente,
    [DESATIVAR]: respostaJson(401, { detalhe: "Sua sessão expirou ou não é válida. Entre novamente." }),
    "GET /api/agendamentos": respostaJson(200, []),
    "POST /api/auth/login": () => respostaDeLogin(proximoLogin, `token-de-${proximoLogin.perfil}`),
  });
  renderizarAppComEndereco(DETALHE);
  return api;
}

async function entrarComo(usuario: Usuario) {
  proximoLogin = usuario;
  digitar("E-mail", usuario.email);
  digitar("Senha", "Senha@12345");
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
}

beforeEach(() => {
  proximoLogin = PSICOLOGA;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("tela de retorno depois do login", () => {
  it("sair e entrar com outro usuário abre a tela inicial", async () => {
    abrirDetalheLogado();
    await screen.findByRole("heading", { name: "Maria Souza" });

    fireEvent.click(screen.getByRole("button", { name: "Sair" }));
    await screen.findByRole("button", { name: "Entrar" });
    await entrarComo(SECRETARIA);

    expect(await screen.findByText(`Olá, ${SECRETARIA.nome}.`)).toBeTruthy();
    expect(endereco()).toBe("/");
  });

  it("sair e entrar com o mesmo usuário também abre a tela inicial", async () => {
    abrirDetalheLogado();
    await screen.findByRole("heading", { name: "Maria Souza" });

    fireEvent.click(screen.getByRole("button", { name: "Sair" }));
    await screen.findByRole("button", { name: "Entrar" });
    await entrarComo(PSICOLOGA);

    expect(await screen.findByText(`Olá, ${PSICOLOGA.nome}.`)).toBeTruthy();
    expect(endereco()).toBe("/");
  });

  /** Um 401 ao desativar o paciente: a camada da API leva ao login (sessão expirada). */
  async function expirarNoDetalhe() {
    fireEvent.click(screen.getByRole("button", { name: "Desativar" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Desativar" }).at(-1) as HTMLElement);
    expect(await screen.findByText("Sua sessão expirou. Entre novamente.")).toBeTruthy();
    expect(endereco()).toBe("/login");
  }

  it("sessão expirada e entrar com o mesmo usuário volta à tela anterior", async () => {
    abrirDetalheLogado();
    await screen.findByRole("heading", { name: "Maria Souza" });
    await expirarNoDetalhe();

    await entrarComo(PSICOLOGA);

    await waitFor(() => expect(endereco()).toBe(DETALHE));
    expect(await screen.findByRole("heading", { name: "Maria Souza" })).toBeTruthy();
  });

  it("sessão expirada e entrar com outro usuário abre a tela inicial", async () => {
    abrirDetalheLogado();
    await screen.findByRole("heading", { name: "Maria Souza" });
    await expirarNoDetalhe();

    await entrarComo(SECRETARIA);

    expect(await screen.findByText(`Olá, ${SECRETARIA.nome}.`)).toBeTruthy();
    expect(endereco()).toBe("/");
  });

  it("nada da tela de retorno vai para o armazenamento do navegador", async () => {
    abrirDetalheLogado();
    await screen.findByRole("heading", { name: "Maria Souza" });
    await expirarNoDetalhe();

    expect(Object.keys(sessionStorage)).toEqual([]);
    expect(Object.keys(localStorage)).toEqual([]);
    expect(JSON.stringify(window.history.state ?? null)).not.toContain(ADULTO.id);
  });
});
