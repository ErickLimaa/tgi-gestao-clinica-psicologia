// O assistente com o resto do sistema: o cartão da tela inicial (DF7-2), a
// reentrada depois de um 401 (DF7-7) e a segurança da conversa (DF7-1).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import { CHAVE_EMAIL } from "../../auth/emailLembrado";
import { CHAVE_TOKEN } from "../../auth/token";
import {
  ADMIN,
  chamadas,
  corpoEnviado,
  digitar,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaDeLogin,
  respostaJson,
  sairPeloMenu,
  SECRETARIA,
  simularApiLogado,
  usuarioDeTeste,
} from "../../testes/auxiliares";
import { GRADE } from "../../testes/agenda";
import { COBRANCAS_PENDENTES, comSugestao, resposta, SUGESTAO_AGENDAMENTO } from "../../testes/assistente";
import { ADULTO, AGORA_TESTE } from "../../testes/pacientes";

import "./TelaAssistente";
import "../inicio/TelaInicio";
import "../../auth/TelaLogin";

const PERGUNTAS = "POST /api/ia/perguntas";
const DA_INICIAL = {
  "GET /api/agendamentos": respostaJson(200, []),
  "GET /api/cobrancas": respostaJson(200, []),
  "GET /api/usuarios/psicologos": respostaJson(200, []),
  [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, GRADE),
};

const endereco = () => screen.getByTestId("endereco").textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("cartão da tela inicial (DF7-2)", () => {
  it("abrir a tela inicial não chama a IA", async () => {
    const api = simularApiLogado(PSICOLOGA, DA_INICIAL);
    renderizarAppComEndereco("/");

    expect(await screen.findByRole("region", { name: "Pergunte ao assistente" })).toBeTruthy();
    await screen.findByText("Nenhum atendimento hoje.");
    expect(chamadas(api).some((c) => c.includes("/api/ia/"))).toBe(false);
  });

  it("o atalho abre o assistente com a pergunta já enviada, sem ela no endereço", async () => {
    const api = simularApiLogado(PSICOLOGA, {
      ...DA_INICIAL,
      [PERGUNTAS]: respostaJson(200, COBRANCAS_PENDENTES),
    });
    renderizarAppComEndereco("/");
    const cartao = await screen.findByRole("region", { name: "Pergunte ao assistente" });

    fireEvent.click(within(cartao).getByRole("button", { name: "Quais cobranças estão pendentes?" }));

    expect(await screen.findByRole("table", { name: "Cobranças pendentes" })).toBeTruthy();
    expect(endereco()).toBe("/assistente");
    // Uma pergunta só, mesmo com o modo estrito do React
    expect(chamadas(api).filter((c) => c === PERGUNTAS)).toHaveLength(1);
    expect(corpoEnviado(api, PERGUNTAS)).toEqual({ texto: "Quais cobranças estão pendentes?", mencoes: {} });
  });

  it("a pergunta digitada no cartão vai para o assistente", async () => {
    const api = simularApiLogado(PSICOLOGA, { ...DA_INICIAL, [PERGUNTAS]: respostaJson(200, resposta({ texto: "Ok." })) });
    renderizarAppComEndereco("/");
    const cartao = await screen.findByRole("region", { name: "Pergunte ao assistente" });

    digitar("Sua pergunta", "Quantas faltas tive em setembro?", cartao);
    fireEvent.click(within(cartao).getByRole("button", { name: "Perguntar" }));

    expect(await screen.findByText("Ok.")).toBeTruthy();
    expect(endereco()).toBe("/assistente");
    expect(corpoEnviado(api, PERGUNTAS)).toEqual({ texto: "Quantas faltas tive em setembro?", mencoes: {} });
  });

  it.each([
    ["secretária", SECRETARIA],
    ["administrador", ADMIN],
  ])("%s não vê o cartão", async (_, usuario) => {
    simularApiLogado(usuario, DA_INICIAL);
    renderizarAppComEndereco("/");

    await screen.findByText("Nenhum atendimento hoje.");
    expect(screen.queryByRole("region", { name: "Pergunte ao assistente" })).toBeNull();
  });
});

describe("reentrada depois de um 401 (DF7-7)", () => {
  it("o 401 abre a reentrada, a conversa continua e a pergunta é repetida", async () => {
    let chamadasIa = 0;
    const api = simularApiLogado(PSICOLOGA, {
      [PERGUNTAS]: () => {
        chamadasIa += 1;
        if (chamadasIa === 2) {
          return respostaJson(401, { detalhe: "Sua sessão expirou. Entre novamente." });
        }
        return respostaJson(200, resposta({ texto: `Resposta ${chamadasIa}.` }));
      },
      "POST /api/auth/login": respostaDeLogin(PSICOLOGA, "token-novo"),
    });
    renderizarAppComEndereco("/assistente");
    fireEvent.change(await screen.findByLabelText("Pergunta"), { target: { value: "Primeira" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await screen.findByText("Resposta 1.");
    fireEvent.change(screen.getByLabelText("Pergunta"), { target: { value: "Segunda" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    const dialogo = await screen.findByRole("dialog", { name: "Entrar novamente" });
    expect(endereco()).toBe("/assistente");
    // DF8-8: fora das telas clínicas, o texto fala em continuar, e não em salvar
    expect(within(dialogo).getByText("Sua sessão expirou. Entre novamente para continuar.")).toBeTruthy();
    expect(within(dialogo).queryByRole("button", { name: "Sair sem salvar" })).toBeNull();
    digitar("Senha", "Senha@12345", dialogo);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Entrar e continuar" }));

    expect(await screen.findByText("Resposta 3.")).toBeTruthy();
    expect(screen.getByText("Resposta 1.")).toBeTruthy();
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("token-novo");
    expect(chamadas(api).filter((c) => c === PERGUNTAS)).toHaveLength(3);
  });

  it("Sair na reentrada do assistente sai direto, sem a confirmação de texto perdido (DF8-8)", async () => {
    simularApiLogado(PSICOLOGA, {
      [PERGUNTAS]: respostaJson(401, { detalhe: "Sua sessão expirou. Entre novamente." }),
    });
    renderizarAppComEndereco("/assistente");
    fireEvent.change(await screen.findByLabelText("Pergunta"), { target: { value: "Primeira" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    const dialogo = await screen.findByRole("dialog", { name: "Entrar novamente" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Sair" }));

    await waitFor(() => expect(endereco()).toBe("/login"));
    expect(screen.queryByText("Sair e perder o texto")).toBeNull();
  });
});

describe("segurança da conversa (DF7-1)", () => {
  it("nem perguntas nem nomes vão para o armazenamento, o endereço ou o console; outro usuário não vê a conversa", async () => {
    const espioes = (["log", "info", "warn", "error", "debug"] as const).map((metodo) => vi.spyOn(console, metodo));
    localStorage.setItem(CHAVE_EMAIL, PSICOLOGA.email);
    const outraPsicologa = usuarioDeTeste({
      id: "00000000-0000-0000-0000-000000000008",
      nome: "Olga Outra",
      email: "olga@clinica.com",
      perfil: "psicologo",
      acesso_administrativo: true,
      crp: "06/888",
    });
    simularApiLogado(PSICOLOGA, {
      "GET /api/pacientes": respostaJson(200, [ADULTO]),
      [PERGUNTAS]: respostaJson(200, comSugestao(SUGESTAO_AGENDAMENTO)),
      "POST /api/auth/login": respostaDeLogin(outraPsicologa, "token-da-olga"),
      ...DA_INICIAL,
    });
    const enderecos: string[] = [];
    renderizarAppComEndereco("/assistente");
    const campoPergunta = (await screen.findByLabelText("Pergunta")) as HTMLTextAreaElement;
    fireEvent.change(campoPergunta, { target: { value: "Agende @Mar" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Maria Souza/ }));
    fireEvent.change(campoPergunta, { target: { value: `${campoPergunta.value}na quarta às 14h segredo-da-pergunta` } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await screen.findByRole("group", { name: "Sugestão do assistente" });
    enderecos.push(endereco() ?? "");

    // Sai do sistema (a conversa some sem perguntar) e entra com outra pessoa
    await sairPeloMenu(PSICOLOGA.nome);
    await screen.findByRole("button", { name: "Entrar" });
    expect(screen.queryByRole("dialog", { name: "Sair do assistente?" })).toBeNull();
    enderecos.push(endereco() ?? "");

    expect(Object.keys(sessionStorage)).toEqual([]);
    expect(Object.keys(localStorage).filter((chave) => chave !== CHAVE_EMAIL)).toEqual([]);
    const armazenado = [...Object.values(sessionStorage), ...Object.values(localStorage), ...enderecos, window.location.href].join(" ");
    const doConsole = espioes.flatMap((espiao) => espiao.mock.calls.flat().map(String)).join(" ");
    for (const sensivel of ["segredo-da-pergunta", "Maria Souza", "Alex Lima", "Alexandre Lima", ADULTO.cpf as string]) {
      expect(armazenado).not.toContain(sensivel);
      expect(doConsole).not.toContain(sensivel);
    }

    // Outra pessoa entra: a conversa anterior não aparece
    fireEvent.change(screen.getByLabelText(/E-mail/), { target: { value: outraPsicologa.email } });
    fireEvent.change(screen.getByLabelText(/^Senha/), { target: { value: "Senha@12345" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await screen.findByText(`Olá, ${outraPsicologa.nome}.`);
    fireEvent.click(within(screen.getAllByRole("navigation", { name: "Menu principal" })[0]).getByText("Assistente"));
    await screen.findByLabelText("Pergunta");
    expect(screen.queryByText(/segredo-da-pergunta/)).toBeNull();
    expect(screen.queryByRole("group", { name: "Sugestão do assistente" })).toBeNull();
    await waitFor(() => expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("token-da-olga"));
    expect(Object.keys(sessionStorage)).toEqual([CHAVE_TOKEN]);
  });
});
