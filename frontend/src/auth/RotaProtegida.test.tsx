import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { Route, Routes } from "react-router";

import {
  PSICOLOGA,
  renderizarApp,
  renderizarComRotas,
  respostaDeLogin,
  SECRETARIA,
  simularApi,
} from "../testes/auxiliares";
import type { Usuario } from "../api/tipos";
import { RotaProtegida } from "./RotaProtegida";
import type { Permissao } from "./permissoes";
import { CHAVE_TOKEN } from "./token";

function abrirRestrita(usuario: Usuario, permissao: Permissao) {
  sessionStorage.setItem(CHAVE_TOKEN, "token-valido");
  simularApi({ "POST /api/auth/renovar": () => respostaDeLogin(usuario) });
  renderizarComRotas(
    "/restrita",
    <Routes>
      <Route path="/login" element={<p>tela de login</p>} />
      <Route
        path="/restrita"
        element={
          <RotaProtegida permissao={permissao}>
            <p>conteúdo restrito</p>
          </RotaProtegida>
        }
      />
    </Routes>,
  );
}

describe("proteção de telas", () => {
  it("sem token, a tela interna leva ao login", async () => {
    renderizarApp("/");
    expect(await screen.findByRole("button", { name: "Entrar" })).toBeTruthy();
  });

  it("sem token, endereço desconhecido também leva ao login", async () => {
    renderizarApp("/qualquer-coisa");
    expect(await screen.findByRole("button", { name: "Entrar" })).toBeTruthy();
  });

  it("perfil sem permissão vê a mensagem", async () => {
    abrirRestrita(SECRETARIA, { perfis: ["psicologo"] });
    expect(await screen.findByText("Você não tem acesso a esta tela.")).toBeTruthy();
    expect(screen.queryByText("conteúdo restrito")).toBeNull();
  });

  it("sem acesso administrativo vê a mensagem", async () => {
    abrirRestrita(SECRETARIA, { administrativo: true });
    expect(await screen.findByText("Você não tem acesso a esta tela.")).toBeTruthy();
  });

  it("perfil com permissão vê a tela", async () => {
    abrirRestrita(PSICOLOGA, { perfis: ["psicologo"] });
    expect(await screen.findByText("conteúdo restrito")).toBeTruthy();
  });

  it("servidor fora do ar no F5 mostra a mensagem e permite tentar de novo", async () => {
    sessionStorage.setItem(CHAVE_TOKEN, "token-valido");
    simularApi({ "POST /api/auth/renovar": new Error("sem rede") });
    renderizarApp("/");
    expect(await screen.findByText("Não foi possível conectar ao servidor.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeTruthy();
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("token-valido");
  });

  it("endereço desconhecido, com login, mostra a mensagem dentro do layout", async () => {
    sessionStorage.setItem(CHAVE_TOKEN, "token-valido");
    simularApi({ "POST /api/auth/renovar": () => respostaDeLogin(PSICOLOGA) });
    renderizarApp("/nao-existe");
    expect(await screen.findByText("Endereço não encontrado.")).toBeTruthy();
    expect(screen.getByRole("button", { name: PSICOLOGA.nome })).toBeTruthy();
  });
});
