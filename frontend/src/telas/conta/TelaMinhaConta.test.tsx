import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import { CHAVE_TOKEN } from "../../auth/token";
import {
  ADMIN,
  corpoEnviado,
  PSICOLOGA,
  renderizarApp,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";

import "./TelaMinhaConta";
import "../inicio/TelaInicio";

function preencher(atual: string, nova: string, confirmacao: string) {
  fireEvent.change(screen.getByLabelText("Senha atual"), { target: { value: atual } });
  fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: nova } });
  fireEvent.change(screen.getByLabelText("Confirmar nova senha"), { target: { value: confirmacao } });
}

describe("Minha conta", () => {
  it.each([
    ["secretária", SECRETARIA],
    ["psicóloga", PSICOLOGA],
    ["administrador", ADMIN],
  ])("abre pelo menu do nome, no topo, para %s", async (_, usuario) => {
    simularApiLogado(usuario, {
      "GET /api/agendamentos": respostaJson(200, []),
      "GET /api/usuarios/psicologos": respostaJson(200, []),
      "GET /api/cobrancas": respostaJson(200, []),
      [`GET /api/usuarios/${usuario.id}/horarios`]: respostaJson(200, []),
    });
    renderizarAppComEndereco("/");

    fireEvent.click(await screen.findByRole("button", { name: usuario.nome }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Minha conta" }));

    expect(await screen.findByRole("heading", { name: "Minha conta" })).toBeTruthy();
    expect(screen.getByTestId("endereco").textContent).toBe("/minha-conta");
    expect(screen.getByText(usuario.email)).toBeTruthy();
  });

  it("mostra os dados do usuário, só leitura", async () => {
    simularApiLogado(PSICOLOGA, {});
    renderizarApp("/minha-conta");

    await screen.findByRole("heading", { name: "Minha conta" });
    const main = screen.getByRole("main");

    // O nome aparece também na barra do topo; aqui, o do conteúdo.
    expect(within(main).getByText("Paula Psicóloga")).toBeTruthy();
    expect(screen.getByText("paula@clinica.com")).toBeTruthy();
    expect(screen.getByText("Psicólogo, com acesso administrativo")).toBeTruthy();
    expect(screen.getByText("06/123456")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Nome" })).toBeNull();
  });

  it("senhas diferentes não são enviadas", async () => {
    const api = simularApiLogado(SECRETARIA, {});
    renderizarApp("/minha-conta");
    await screen.findByRole("heading", { name: "Minha conta" });

    preencher("Senha@Atual1", "Nova#Senha22", "Outra#Senha22");
    fireEvent.click(screen.getByRole("button", { name: "Trocar senha" }));

    expect(await screen.findByText("As senhas não são iguais.")).toBeTruthy();
    expect(api.mock.calls.some(([endereco]) => String(endereco).includes("/eu/senha"))).toBe(false);
  });

  it("troca a senha e mostra o sucesso, limpando os campos", async () => {
    const api = simularApiLogado(SECRETARIA, {
      "POST /api/usuarios/eu/senha": new Response(null, { status: 204 }),
    });
    renderizarApp("/minha-conta");
    await screen.findByRole("heading", { name: "Minha conta" });

    preencher("Senha@Atual1", "Nova#Senha22", "Nova#Senha22");
    fireEvent.click(screen.getByRole("button", { name: "Trocar senha" }));

    expect(await screen.findByText("Senha alterada.")).toBeTruthy();
    expect(corpoEnviado(api, "POST /api/usuarios/eu/senha")).toEqual({
      senha_atual: "Senha@Atual1",
      senha_nova: "Nova#Senha22",
    });
    await waitFor(() => expect((screen.getByLabelText("Senha atual") as HTMLInputElement).value).toBe(""));
  });

  it("senha atual errada mostra o detalhe, sem encerrar a sessão", async () => {
    simularApiLogado(SECRETARIA, {
      "POST /api/usuarios/eu/senha": respostaJson(401, { detalhe: "A senha atual está incorreta." }),
    });
    renderizarApp("/minha-conta");
    await screen.findByRole("heading", { name: "Minha conta" });

    preencher("Errada@12345", "Nova#Senha22", "Nova#Senha22");
    fireEvent.click(screen.getByRole("button", { name: "Trocar senha" }));

    expect(await screen.findByText("A senha atual está incorreta.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Minha conta" })).toBeTruthy();
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("token-valido");
  });

  it("regra de senha recusada destaca o campo da nova senha", async () => {
    simularApiLogado(SECRETARIA, {
      "POST /api/usuarios/eu/senha": respostaJson(422, {
        detalhe: "A senha precisa ter pelo menos um número.",
        erros: [{ campo: "senha_nova", mensagem: "A senha precisa ter pelo menos um número." }],
      }),
    });
    renderizarApp("/minha-conta");
    await screen.findByRole("heading", { name: "Minha conta" });

    preencher("Senha@Atual1", "Nova#SenhaXX", "Nova#SenhaXX");
    fireEvent.click(screen.getByRole("button", { name: "Trocar senha" }));

    expect(await screen.findAllByText("A senha precisa ter pelo menos um número.")).toHaveLength(2);
    expect(screen.getByLabelText("Nova senha").getAttribute("aria-invalid")).toBe("true");
  });
});
