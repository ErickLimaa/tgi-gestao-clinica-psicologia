// Primeiro acesso com senha provisória (DF6-3): só a tela "Crie sua senha",
// sem menu, até a troca; o 403 de senha provisória também leva a ela.

import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";

import {
  corpoEnviado,
  PSICOLOGA,
  renderizarApp,
  renderizarAppComEndereco,
  respostaDeLogin,
  respostaJson,
  SECRETARIA,
  simularApi,
  simularApiLogado,
} from "../testes/auxiliares";
import { CHAVE_TOKEN } from "./token";

import "./TelaLogin";
import "./TelaCrieSuaSenha";
import "../telas/inicio/TelaInicio";
import "../telas/pacientes/TelaListaPacientes";

const PROVISORIA = { ...SECRETARIA, senha_provisoria: true };
const BLOQUEIO = { detalhe: "Troque a senha provisória para continuar.", codigo: "senha_provisoria" };

async function entrarComProvisoria() {
  fireEvent.change(await screen.findByLabelText(/E-mail/), { target: { value: SECRETARIA.email } });
  fireEvent.change(screen.getByLabelText(/Senha/), { target: { value: "Provisoria@1" } });
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
  await screen.findByRole("heading", { name: "Crie sua senha" });
}

function preencher(nova: string, confirmacao: string) {
  fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: nova } });
  fireEvent.change(screen.getByLabelText("Confirmar nova senha"), { target: { value: confirmacao } });
}

describe("primeiro acesso com senha provisória", () => {
  it("login com senha provisória mostra só a tela Crie sua senha, sem menu", async () => {
    simularApi({ "POST /api/auth/login": respostaDeLogin(PROVISORIA) });
    renderizarApp("/login");

    await entrarComProvisoria();

    expect(screen.queryByRole("navigation", { name: "Menu principal" })).toBeNull();
    expect(screen.queryByText(/Olá,/)).toBeNull();
    expect(screen.getByText(/pelo menos 10 caracteres/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sair" })).toBeTruthy();
    // O login recém-feito já comprovou a senha provisória: ela não é pedida de novo.
    expect(screen.queryByLabelText("Senha provisória")).toBeNull();
    expect(screen.queryByLabelText("Senha atual")).toBeNull();
  });

  it("nenhuma outra tela abre, nem pelo endereço digitado", async () => {
    const api = simularApiLogado(PROVISORIA, {});
    renderizarAppComEndereco("/pacientes");

    await screen.findByRole("heading", { name: "Crie sua senha" });

    expect(screen.queryByRole("heading", { name: "Pacientes" })).toBeNull();
    // Só a renovação (F5) foi chamada: a tela de pacientes nem chegou a pedir a lista.
    expect(api.mock.calls.map(([endereco]) => new URL(String(endereco)).pathname)).toEqual(["/api/auth/renovar"]);
  });

  it("senhas diferentes não são enviadas", async () => {
    const api = simularApi({ "POST /api/auth/login": respostaDeLogin(PROVISORIA) });
    renderizarApp("/login");
    await entrarComProvisoria();

    preencher("Minha#Senha22", "Outra#Senha22");
    fireEvent.click(screen.getByRole("button", { name: "Criar senha" }));

    expect(await screen.findByText("As senhas não são iguais.")).toBeTruthy();
    expect(api.mock.calls.some(([endereco]) => String(endereco).includes("/eu/senha"))).toBe(false);
  });

  it("depois da troca, o sistema abre normalmente com a mensagem Senha criada.", async () => {
    const api = simularApi({
      "POST /api/auth/login": respostaDeLogin(PROVISORIA),
      "POST /api/usuarios/eu/senha": new Response(null, { status: 204 }),
      "GET /api/agendamentos": respostaJson(200, []),
      "GET /api/usuarios/psicologos": respostaJson(200, []),
      "GET /api/cobrancas": respostaJson(200, []),
    });
    renderizarApp("/login");
    await entrarComProvisoria();

    preencher("Minha#Senha22", "Minha#Senha22");
    fireEvent.click(screen.getByRole("button", { name: "Criar senha" }));

    expect(await screen.findByText("Senha criada.")).toBeTruthy();
    expect(await screen.findByText("Olá, Sara Secretária.")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Menu principal" })).toBeTruthy();
    // Só a nova senha: a senha atual não vai no primeiro acesso.
    expect(corpoEnviado(api, "POST /api/usuarios/eu/senha")).toEqual({ senha_nova: "Minha#Senha22" });
  });

  it("senha nova igual à provisória mostra o detalhe do backend e continua na tela", async () => {
    simularApi({
      "POST /api/auth/login": respostaDeLogin(PROVISORIA),
      "POST /api/usuarios/eu/senha": respostaJson(422, {
        detalhe: "A nova senha precisa ser diferente da senha provisória.",
      }),
    });
    renderizarApp("/login");
    await entrarComProvisoria();

    preencher("Provisoria@1", "Provisoria@1");
    fireEvent.click(screen.getByRole("button", { name: "Criar senha" }));

    expect(await screen.findByText("A nova senha precisa ser diferente da senha provisória.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Crie sua senha" })).toBeTruthy();
  });

  it("regra de senha recusada pelo backend destaca a nova senha, sem encerrar a sessão", async () => {
    simularApi({
      "POST /api/auth/login": respostaDeLogin(PROVISORIA),
      "POST /api/usuarios/eu/senha": respostaJson(422, {
        detalhe: "A senha precisa ter pelo menos um número.",
        erros: [{ campo: "senha_nova", mensagem: "A senha precisa ter pelo menos um número." }],
      }),
    });
    renderizarApp("/login");
    await entrarComProvisoria();

    preencher("Minha#SenhaXX", "Minha#SenhaXX");
    fireEvent.click(screen.getByRole("button", { name: "Criar senha" }));

    expect(await screen.findAllByText("A senha precisa ter pelo menos um número.")).toHaveLength(2);
    expect(screen.getByLabelText("Nova senha").getAttribute("aria-invalid")).toBe("true");
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("token-valido");
  });

  it("o 403 de senha provisória durante o uso leva à tela Crie sua senha", async () => {
    // A senha foi redefinida pelo administrador com a sessão aberta.
    simularApiLogado(PSICOLOGA, {
      "GET /api/pacientes": respostaJson(403, BLOQUEIO),
    });
    renderizarApp("/pacientes");

    expect(await screen.findByRole("heading", { name: "Crie sua senha" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Menu principal" })).toBeNull();
  });

  it("outro 403 não leva à tela Crie sua senha", async () => {
    simularApiLogado(PSICOLOGA, {
      "GET /api/pacientes": respostaJson(403, { detalhe: "Seu perfil não tem permissão para esta operação." }),
    });
    renderizarApp("/pacientes");

    expect(await screen.findByText("Seu perfil não tem permissão para esta operação.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Crie sua senha" })).toBeNull();
  });

  it("Sair na tela Crie sua senha volta ao login", async () => {
    simularApiLogado(PROVISORIA, {});
    renderizarApp("/");
    await screen.findByRole("heading", { name: "Crie sua senha" });

    fireEvent.click(screen.getByRole("button", { name: "Sair" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy());
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBeNull();
  });
});
