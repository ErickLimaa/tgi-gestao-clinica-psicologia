import { describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router";

import { renderizarApp, renderizarComRotas, respostaJson, simularApi } from "../testes/auxiliares";
import { TelaRedefinirSenha } from "./TelaRedefinirSenha";

const TOKEN = "cabecalho.conteudo.assinatura";
const LINK = `/redefinir-senha#token=${TOKEN}`;
const INVALIDO = "O link de redefinição é inválido ou expirou. Peça um novo.";

function campo(rotulo: string) {
  return screen.getByLabelText(rotulo, { selector: "input" });
}

function preencherESalvar(senha: string, confirmacao: string) {
  fireEvent.change(campo("Nova senha"), { target: { value: senha } });
  fireEvent.change(campo("Confirmar nova senha"), { target: { value: confirmacao } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar nova senha" }));
}

function Endereco() {
  const local = useLocation();
  return <output data-testid="endereco">{`${local.pathname}${local.search}${local.hash}`}</output>;
}

describe("redefinir senha", () => {
  it("tira o token da barra de endereço logo ao abrir", async () => {
    renderizarComRotas(
      LINK,
      <Routes>
        <Route
          path="/redefinir-senha"
          element={
            <>
              <TelaRedefinirSenha />
              <Endereco />
            </>
          }
        />
      </Routes>,
    );

    await screen.findByRole("button", { name: "Salvar nova senha" });
    expect(screen.getByTestId("endereco").textContent).toBe("/redefinir-senha");
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it("envia o token guardado e, no sucesso, vai ao login com a mensagem", async () => {
    const api = simularApi({ "POST /api/auth/redefinir-senha": new Response(null, { status: 204 }) });
    renderizarApp(LINK);
    await screen.findByRole("button", { name: "Salvar nova senha" });
    preencherESalvar("Nova@Senha123", "Nova@Senha123");

    expect(await screen.findByText("Senha alterada. Entre com a nova senha.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
    const [endereco, init] = api.mock.calls[0];
    expect(String(endereco)).toBe("http://api.teste/api/auth/redefinir-senha");
    expect(JSON.parse(String(init?.body))).toEqual({ token: TOKEN, senha_nova: "Nova@Senha123" });
    expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();
    // O token não foi para o armazenamento do navegador
    expect(Object.keys(sessionStorage)).toEqual([]);
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it("senhas diferentes não são enviadas", async () => {
    const api = simularApi({});
    renderizarApp(LINK);
    await screen.findByRole("button", { name: "Salvar nova senha" });
    preencherESalvar("Nova@Senha123", "Nova@Senha124");

    expect(await screen.findByText("As senhas não são iguais.")).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });

  it("campos vazios não são enviados", async () => {
    const api = simularApi({});
    renderizarApp(LINK);
    await screen.findByRole("button", { name: "Salvar nova senha" });
    preencherESalvar("", "");

    expect(await screen.findByText("Informe e confirme a nova senha.")).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });

  it("422 do link mostra o detalhe e o link para pedir um novo", async () => {
    simularApi({ "POST /api/auth/redefinir-senha": respostaJson(422, { detalhe: INVALIDO }) });
    renderizarApp(LINK);
    await screen.findByRole("button", { name: "Salvar nova senha" });
    preencherESalvar("Nova@Senha123", "Nova@Senha123");

    expect(await screen.findByText(INVALIDO)).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Pedir um novo link" }));
    expect(await screen.findByRole("button", { name: "Enviar link" })).toBeTruthy();
  });

  it("422 da senha destaca o campo com a mensagem do backend", async () => {
    const mensagem = "A senha precisa ter um caractere especial.";
    simularApi({
      "POST /api/auth/redefinir-senha": respostaJson(422, {
        detalhe: mensagem,
        erros: [{ campo: "senha_nova", mensagem }],
      }),
    });
    renderizarApp(LINK);
    await screen.findByRole("button", { name: "Salvar nova senha" });
    preencherESalvar("NovaSenha123", "NovaSenha123");

    expect(await screen.findAllByText(mensagem)).toHaveLength(2);
    expect(campo("Nova senha").getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByRole("link", { name: "Pedir um novo link" })).toBeNull();
  });

  it("sem token no endereço, mostra o aviso e não mostra o formulário", async () => {
    renderizarApp("/redefinir-senha");

    expect(await screen.findByText(INVALIDO)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Pedir um novo link" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Salvar nova senha" })).toBeNull();
  });

  it("os campos usam o autocomplete de senha nova e mostram as regras", async () => {
    renderizarApp(LINK);
    await screen.findByRole("button", { name: "Salvar nova senha" });

    expect(campo("Nova senha").getAttribute("autocomplete")).toBe("new-password");
    expect(campo("Confirmar nova senha").getAttribute("autocomplete")).toBe("new-password");
    expect(screen.getByText("pelo menos 10 caracteres")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Mostrar: Nova senha" }));
    expect(campo("Nova senha").getAttribute("type")).toBe("text");
  });
});
