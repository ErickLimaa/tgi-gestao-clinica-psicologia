// Auxiliares dos testes: usuários de exemplo, respostas falsas da API e o app
// montado num roteador em memória.

import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";

import { App, Provedores } from "../App";
import type { Usuario } from "../api/tipos";

function usuario(dados: Partial<Usuario>): Usuario {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    nome: "Fulano",
    email: "fulano@clinica.com",
    perfil: "secretaria",
    acesso_administrativo: false,
    crp: null,
    ativo: true,
    criado_em: "2026-10-01T12:00:00-03:00",
    atualizado_em: "2026-10-01T12:00:00-03:00",
    ...dados,
  };
}

export const ADMIN = usuario({
  nome: "Ana Admin",
  email: "ana@clinica.com",
  perfil: "administrador",
  acesso_administrativo: true,
});
export const PSICOLOGA = usuario({
  id: "00000000-0000-0000-0000-000000000002",
  nome: "Paula Psicóloga",
  email: "paula@clinica.com",
  perfil: "psicologo",
  crp: "06/123456",
});
export const SECRETARIA = usuario({
  id: "00000000-0000-0000-0000-000000000003",
  nome: "Sara Secretária",
  email: "sara@clinica.com",
});

export function respostaJson(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type Resposta = Response | Error | (() => Response);

/**
 * Simula a API por "MÉTODO /caminho". Rota não simulada falha o teste.
 * Um Error na tabela simula falha de rede.
 */
export function simularApi(rotas: Record<string, Resposta>) {
  const simulado = vi.fn(async (endereco: string | URL | Request, init?: RequestInit) => {
    const caminho = new URL(String(endereco)).pathname;
    const chave = `${init?.method ?? "GET"} ${caminho}`;
    const resposta = rotas[chave];
    if (resposta === undefined) {
      throw new Error(`Rota não simulada no teste: ${chave}`);
    }
    if (resposta instanceof Error) {
      throw new TypeError("Failed to fetch");
    }
    return typeof resposta === "function" ? resposta() : resposta.clone();
  });
  vi.stubGlobal("fetch", simulado);
  return simulado;
}

export function renderizarApp(rota = "/") {
  return render(
    <MemoryRouter initialEntries={[rota]}>
      <App />
    </MemoryRouter>,
  );
}

/** Provedores reais em volta de rotas montadas pelo próprio teste. */
export function renderizarComRotas(rota: string, rotas: ReactNode) {
  return render(
    <MemoryRouter initialEntries={[rota]}>
      <Provedores>{rotas}</Provedores>
    </MemoryRouter>,
  );
}
