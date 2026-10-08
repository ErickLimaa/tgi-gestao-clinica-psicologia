// Auxiliares dos testes: usuários de exemplo, respostas falsas da API e o app
// montado num roteador em memória.

import type { ReactNode } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from "react-router";
import { vi } from "vitest";

import { Provedores, ROTAS } from "../App";
import type { Usuario } from "../api/tipos";
import { CHAVE_TOKEN } from "../auth/token";

export function usuarioDeTeste(dados: Partial<Usuario>): Usuario {
  return usuario(dados);
}

function usuario(dados: Partial<Usuario>): Usuario {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    nome: "Fulano",
    email: "fulano@clinica.com",
    perfil: "secretaria",
    acesso_administrativo: false,
    crp: null,
    ativo: true,
    senha_provisoria: false,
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
// Todo psicólogo tem acesso administrativo (F6, migração 003).
export const PSICOLOGA = usuario({
  id: "00000000-0000-0000-0000-000000000002",
  nome: "Paula Psicóloga",
  email: "paula@clinica.com",
  perfil: "psicologo",
  acesso_administrativo: true,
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

/** Uma função recebe o endereço chamado, para responder conforme a consulta. */
type Resposta = Response | Error | ((endereco: URL) => Response);

/**
 * Simula a API por "MÉTODO /caminho". Rota não simulada falha o teste.
 * Um Error na tabela simula falha de rede.
 */
export function simularApi(rotas: Record<string, Resposta>) {
  const simulado = vi.fn(async (endereco: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(endereco));
    const caminho = url.pathname;
    const chave = `${init?.method ?? "GET"} ${caminho}`;
    const resposta = rotas[chave];
    if (resposta === undefined) {
      throw new Error(`Rota não simulada no teste: ${chave}`);
    }
    if (resposta instanceof Error) {
      throw new TypeError("Failed to fetch");
    }
    return typeof resposta === "function" ? resposta(url) : resposta.clone();
  });
  vi.stubGlobal("fetch", simulado);
  return simulado;
}

/** Validade do token nos testes: 30 minutos, como o padrão do backend (DF4-6). */
export const VALIDADE_TESTE_SEGUNDOS = 1800;

/** Resposta do login e da renovação (DF4-6). */
export function respostaDeLogin(usuario: Usuario, token = "token-valido", validadeSegundos = VALIDADE_TESTE_SEGUNDOS) {
  return respostaJson(200, {
    token,
    tipo: "Bearer",
    expira_em: "2026-10-07T12:30:00-03:00",
    validade_segundos: validadeSegundos,
    usuario,
  });
}

/**
 * Como simularApi, com um usuário já logado: token guardado e a renovação do
 * F5 simulada (DF4-6), que devolve o usuário.
 */
export function simularApiLogado(usuario: Usuario, rotas: Record<string, Resposta>) {
  sessionStorage.setItem(CHAVE_TOKEN, "token-valido");
  return simularApi({ "POST /api/auth/renovar": () => respostaDeLogin(usuario), ...rotas });
}

export const RENOVACAO = "POST /api/auth/renovar";

/**
 * As chamadas feitas à API, como "MÉTODO /caminho?consulta", na ordem. A
 * renovação do token fica de fora: é a sessão (DF4-6), e não a tela.
 */
export function chamadas(simulado: ReturnType<typeof simularApi>): string[] {
  return simulado.mock.calls
    .map(([endereco, init]) => {
      const url = new URL(String(endereco));
      return `${init?.method ?? "GET"} ${url.pathname}${url.search}`;
    })
    .filter((chamada) => chamada !== RENOVACAO);
}

/** Corpo JSON enviado na chamada que casa com "MÉTODO /caminho". */
export function corpoEnviado(simulado: ReturnType<typeof simularApi>, chave: string): unknown {
  const chamada = simulado.mock.calls.find(([endereco, init]) => {
    return `${init?.method ?? "GET"} ${new URL(String(endereco)).pathname}` === chave;
  });
  if (!chamada) {
    throw new Error(`A tela não chamou ${chave}.`);
  }
  return JSON.parse(String(chamada[1]?.body));
}

function Endereco() {
  const local = useLocation();
  return <output data-testid="endereco">{`${local.pathname}${local.search}${local.hash}`}</output>;
}

/** O app inteiro num roteador de dados em memória, como o createBrowserRouter do main.tsx. */
export function renderizarApp(rota = "/") {
  return render(<RouterProvider router={createMemoryRouter(ROTAS, { initialEntries: [rota] })} />);
}

/** O app inteiro, com o endereço atual em data-testid="endereco", para conferir o que vai à barra. */
export function renderizarAppComEndereco(rota: string) {
  const comEndereco = [
    {
      // Id próprio: as rotas do app já vêm numeradas a partir de "0".
      id: "teste-endereco",
      element: (
        <>
          <Outlet />
          <Endereco />
        </>
      ),
      children: ROTAS,
    },
  ];
  return render(<RouterProvider router={createMemoryRouter(comEndereco, { initialEntries: [rota] })} />);
}

/** Provedores reais em volta de rotas montadas pelo próprio teste. */
export function renderizarComRotas(rota: string, rotas: ReactNode) {
  const roteador = createMemoryRouter([{ path: "*", element: <Provedores>{rotas}</Provedores> }], {
    initialEntries: [rota],
  });
  return render(<RouterProvider router={roteador} />);
}

/** Campo pelo rótulo exato, com ou sem o asterisco de obrigatório. */
export function campo(rotulo: string, onde: HTMLElement = document.body) {
  const exato = new RegExp(`^${rotulo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( \\*)?$`);
  // textarea entra para os campos de texto longo, como os clínicos (F4).
  return within(onde).getByLabelText(exato, { selector: "input, textarea" }) as HTMLInputElement;
}

export function digitar(rotulo: string, valor: string, onde?: HTMLElement) {
  fireEvent.change(campo(rotulo, onde), { target: { value: valor } });
}

/** O campo de data do X Date Pickers recebe o texto pelo input oculto, achado pelo name. */
export function digitarData(nome: string, valor: string) {
  const entrada = document.querySelector(`input[name="${nome}"]`);
  if (!entrada) {
    throw new Error(`Campo de data ${nome} não encontrado.`);
  }
  fireEvent.change(entrada, { target: { value: valor } });
}

/** "Sair" fica no menu do nome, no topo (F6): abre o menu e escolhe Sair. */
export async function sairPeloMenu(nome: string) {
  fireEvent.click(await screen.findByRole("button", { name: nome }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Sair" }));
}

/** Abre o menu do nome e escolhe um item, como "Minha conta" ou "Usuários". */
export async function abrirPeloMenuDoUsuario(nome: string, item: string) {
  fireEvent.click(await screen.findByRole("button", { name: nome }));
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

/** Escolhe uma opção num campo de seleção do MUI. */
export function escolherOpcao(rotuloDoCampo: string, opcao: string, onde: HTMLElement = document.body) {
  fireEvent.mouseDown(within(onde).getByRole("combobox", { name: new RegExp(`^${rotuloDoCampo}`) }));
  fireEvent.click(screen.getByRole("option", { name: opcao }));
}
