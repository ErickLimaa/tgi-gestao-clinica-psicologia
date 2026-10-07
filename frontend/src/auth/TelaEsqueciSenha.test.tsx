import { describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";

import { renderizarApp, respostaJson, simularApi } from "../testes/auxiliares";

const MENSAGEM = "Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.";

/** A tela é carregada sob demanda (DF3-5): espera o campo aparecer. */
async function pedir(email: string) {
  fireEvent.change(await screen.findByLabelText(/E-mail/), { target: { value: email } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar link" }));
}

describe("esqueci minha senha", () => {
  it("mostra a mensagem da API e o caminho de volta ao login", async () => {
    const api = simularApi({ "POST /api/auth/esqueci-senha": respostaJson(202, { mensagem: MENSAGEM }) });
    renderizarApp("/esqueci-senha");
    await pedir("Ana@Clinica.com");

    expect(await screen.findByText(MENSAGEM)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Enviar link" })).toBeNull();
    const [endereco, init] = api.mock.calls[0];
    expect(String(endereco)).toBe("http://api.teste/api/auth/esqueci-senha");
    expect(JSON.parse(String(init?.body))).toEqual({ email: "Ana@Clinica.com" });
    // Pedido público: vai sem token
    expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();

    fireEvent.click(screen.getByRole("link", { name: "Voltar ao login" }));
    expect(await screen.findByRole("button", { name: "Entrar" })).toBeTruthy();
  });

  it("mostra a mesma mensagem para qualquer e-mail, sem indicar se ele existe", async () => {
    simularApi({ "POST /api/auth/esqueci-senha": respostaJson(202, { mensagem: MENSAGEM }) });
    renderizarApp("/esqueci-senha");
    await pedir("ninguem@clinica.com");

    expect(await screen.findByText(MENSAGEM)).toBeTruthy();
    expect(screen.queryByText(/não encontrado|não cadastrado/i)).toBeNull();
  });

  it("503 mostra o detalhe da API", async () => {
    simularApi({
      "POST /api/auth/esqueci-senha": respostaJson(503, {
        detalhe: "O envio de e-mail não está configurado neste servidor.",
      }),
    });
    renderizarApp("/esqueci-senha");
    await pedir("ana@clinica.com");

    expect(await screen.findByText("O envio de e-mail não está configurado neste servidor.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enviar link" })).toBeTruthy();
  });

  it("e-mail vazio não chama a API", async () => {
    const api = simularApi({});
    renderizarApp("/esqueci-senha");
    await pedir("   ");

    expect(await screen.findByText("Informe o e-mail.")).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });

  it("falha de rede mostra a mensagem de conexão", async () => {
    simularApi({ "POST /api/auth/esqueci-senha": new Error("sem rede") });
    renderizarApp("/esqueci-senha");
    await pedir("ana@clinica.com");

    expect(await screen.findByText("Não foi possível conectar ao servidor.")).toBeTruthy();
  });
});
