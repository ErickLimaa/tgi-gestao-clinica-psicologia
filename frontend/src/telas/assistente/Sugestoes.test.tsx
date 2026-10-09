// Sugestões do assistente (DF7-5) e o aviso de saída com sugestão pendente (DF7-6).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import {
  chamadas,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  simularApiLogado,
} from "../../testes/auxiliares";
import { agendamento, CONFIGURACAO, GRADE, sugestao as sugestaoDeCobranca } from "../../testes/agenda";
import {
  AGENDAMENTO_ID,
  comSugestao,
  conflito,
  INTERACAO_ID,
  resposta,
  SUGESTAO_AGENDAMENTO,
  SUGESTAO_CANCELAMENTO,
  TOKEN_PROPOSTA,
} from "../../testes/assistente";
import { AGORA_TESTE, COM_NOME_SOCIAL } from "../../testes/pacientes";

import "./TelaAssistente";
import "../inicio/TelaInicio";

type Rotas = Parameters<typeof simularApiLogado>[1];
type Api = ReturnType<typeof simularApiLogado>;

const APROVAR = `POST /api/ia/sugestoes/${INTERACAO_ID}/aprovar`;
const DESCARTAR = `POST /api/ia/sugestoes/${INTERACAO_ID}/descartar`;

const APROVACAO_DIRETA = {
  tipo: "agendamento",
  token: TOKEN_PROPOSTA,
  paciente_id: COM_NOME_SOCIAL.id,
  inicio: "2026-10-07T14:00:00-03:00",
  modalidade: "presencial",
};

function aprovado(resultado = "aprovado") {
  return respostaJson(200, {
    interacao_id: INTERACAO_ID,
    resultado,
    agendamento: agendamento({ id: AGENDAMENTO_ID }),
  });
}

async function abrirComSugestao(sugestao = SUGESTAO_AGENDAMENTO, rotas: Rotas = {}) {
  const api = simularApiLogado(PSICOLOGA, {
    "POST /api/ia/perguntas": respostaJson(200, comSugestao(sugestao)),
    [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, GRADE),
    [`GET /api/usuarios/${PSICOLOGA.id}/configuracao`]: respostaJson(200, CONFIGURACAO),
    [`GET /api/usuarios/${PSICOLOGA.id}/horarios-livres`]: respostaJson(200, [
      { inicio: "2026-10-07T08:00:00-03:00", fim: "2026-10-07T18:00:00-03:00" },
    ]),
    [`GET /api/agendamentos/${AGENDAMENTO_ID}/sugestao-cobranca`]: respostaJson(200, sugestaoDeCobranca()),
    "GET /api/agendamentos": respostaJson(200, []),
    "GET /api/cobrancas": respostaJson(200, []),
    ...rotas,
  });
  renderizarAppComEndereco("/assistente");
  fireEvent.change(await screen.findByLabelText("Pergunta"), { target: { value: "Faça a sugestão" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  const cartao = await screen.findByRole("group", { name: "Sugestão do assistente" });
  return { api, cartao };
}

function corpos(api: Api, chave: string): unknown[] {
  return api.mock.calls
    .filter(([endereco, init]) => `${init?.method ?? "GET"} ${new URL(String(endereco)).pathname}` === chave)
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : null));
}

const botoes = (cartao: HTMLElement) => within(cartao).queryAllByRole("button").map((b) => b.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("sugestão de agendamento", () => {
  it("mostra a proposta com o nome social e os três botões", async () => {
    const { cartao } = await abrirComSugestao();

    expect(within(cartao).getByText(/Alex Lima, 07\/10\/2026 às 14:00, presencial/)).toBeTruthy();
    expect(within(cartao).getByText("Pendente")).toBeTruthy();
    expect(botoes(cartao)).toEqual(["Aprovar", "Editar", "Descartar"]);
  });

  it("aprovar sem edição envia a proposta original e o token, sem fim", async () => {
    const { api, cartao } = await abrirComSugestao(SUGESTAO_AGENDAMENTO, { [APROVAR]: aprovado() });

    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));

    expect(await within(cartao).findByText("Aprovada")).toBeTruthy();
    expect(corpos(api, APROVAR)).toEqual([APROVACAO_DIRETA]);
    expect(botoes(cartao)).toEqual([]);
    expect(within(cartao).getByRole("link", { name: "Ver na agenda" }).getAttribute("href")).toBe("/agenda");
  });

  it("abrir a edição e aprovar sem mudar nada envia o mesmo corpo da aprovação direta", async () => {
    const { api, cartao } = await abrirComSugestao(SUGESTAO_AGENDAMENTO, { [APROVAR]: aprovado() });

    fireEvent.click(within(cartao).getByRole("button", { name: "Editar" }));
    const dialogo = await screen.findByRole("dialog", { name: "Editar a sugestão" });
    await within(dialogo).findByRole("button", { name: "14:00" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Aprovar" }));

    expect(await within(cartao).findByText("Aprovada")).toBeTruthy();
    expect(corpos(api, APROVAR)).toEqual([APROVACAO_DIRETA]);
  });

  it("editar envia os dados alterados, e o cartão mostra Aprovada com edição", async () => {
    const { api, cartao } = await abrirComSugestao(SUGESTAO_AGENDAMENTO, {
      [APROVAR]: aprovado("aprovado_com_edicao"),
    });

    fireEvent.click(within(cartao).getByRole("button", { name: "Editar" }));
    const dialogo = await screen.findByRole("dialog", { name: "Editar a sugestão" });
    fireEvent.click(await within(dialogo).findByRole("button", { name: "15:00" }));
    fireEvent.click(within(dialogo).getByRole("button", { name: "Online" }));
    fireEvent.click(within(dialogo).getByRole("button", { name: "Aprovar" }));

    expect(await within(cartao).findByText("Aprovada com edição")).toBeTruthy();
    // Sem mudar a duração, o fim não vai
    expect(corpos(api, APROVAR)).toEqual([
      { ...APROVACAO_DIRETA, inicio: "2026-10-07T15:00:00-03:00", modalidade: "online" },
    ]);
  });

  it("descartar chama a rota certa e tira os botões", async () => {
    const { api, cartao } = await abrirComSugestao(SUGESTAO_AGENDAMENTO, {
      [DESCARTAR]: respostaJson(200, { interacao_id: INTERACAO_ID, resultado: "descartado" }),
    });

    fireEvent.click(within(cartao).getByRole("button", { name: "Descartar" }));

    expect(await within(cartao).findByText("Descartada")).toBeTruthy();
    expect(chamadas(api)).toContain(DESCARTAR);
    expect(chamadas(api)).not.toContain(APROVAR);
    expect(botoes(cartao)).toEqual([]);
  });
});

describe("erros na aprovação", () => {
  it("409 de proposta vencida mostra o detalhe e deixa só o Descartar", async () => {
    const detalhe = "Esta sugestão venceu. Peça uma nova sugestão ao assistente ou descarte esta.";
    const { cartao } = await abrirComSugestao(SUGESTAO_AGENDAMENTO, { [APROVAR]: conflito(detalhe, "sugestao_vencida") });

    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));

    expect(await within(cartao).findByText(detalhe)).toBeTruthy();
    expect(botoes(cartao)).toEqual(["Descartar"]);
  });

  it("409 sem código (horário ocupado) mostra o detalhe, e a sugestão continua pendente", async () => {
    const detalhe = "Este horário já está ocupado na agenda do psicólogo.";
    const { cartao } = await abrirComSugestao(SUGESTAO_AGENDAMENTO, { [APROVAR]: conflito(detalhe) });

    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));

    expect(await within(cartao).findByText(detalhe)).toBeTruthy();
    expect(within(cartao).getByText("Pendente")).toBeTruthy();
    expect(botoes(cartao)).toEqual(["Aprovar", "Editar", "Descartar"]);
  });

  it("409 de sugestão já decidida mostra o detalhe e tira os botões", async () => {
    const detalhe = "Esta sugestão não está mais pendente.";
    const { cartao } = await abrirComSugestao(SUGESTAO_AGENDAMENTO, { [APROVAR]: conflito(detalhe, "sugestao_decidida") });

    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));

    expect(await within(cartao).findByText(detalhe)).toBeTruthy();
    expect(botoes(cartao)).toEqual([]);
  });
});

describe("sugestão de cancelamento", () => {
  it("mostra o agendamento encontrado, sem o botão Editar", async () => {
    const { cartao } = await abrirComSugestao(SUGESTAO_CANCELAMENTO);

    expect(within(cartao).getByText(/Maria Souza, 08\/10\/2026, 09:00 às 10:00, online/)).toBeTruthy();
    expect(botoes(cartao)).toEqual(["Aprovar", "Descartar"]);
  });

  it("pelo paciente pede a decisão de cobrança, sem nada marcado, e não envia sem ela", async () => {
    const { api, cartao } = await abrirComSugestao(SUGESTAO_CANCELAMENTO, { [APROVAR]: aprovado() });

    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));
    const origem = await screen.findByRole("dialog", { name: "Aprovar o cancelamento" });
    // Nada vem marcado
    expect((within(origem).getByRole("button", { name: "Confirmar cancelamento" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(origem).getByLabelText("O paciente"));
    fireEvent.click(within(origem).getByRole("button", { name: "Continuar" }));

    const decisao = await screen.findByRole("dialog", { name: "Cancelar pelo paciente" });
    await within(decisao).findByText(/Sugestão:/);
    const confirmar = within(decisao).getByRole("button", { name: "Confirmar cancelamento" }) as HTMLButtonElement;
    expect((within(decisao).getByLabelText("Sim") as HTMLInputElement).checked).toBe(false);
    expect((within(decisao).getByLabelText("Não") as HTMLInputElement).checked).toBe(false);
    expect(confirmar.disabled).toBe(true);
    expect(chamadas(api)).not.toContain(APROVAR);

    fireEvent.click(within(decisao).getByLabelText("Não"));
    fireEvent.click(confirmar);

    expect(await within(cartao).findByText("Aprovada")).toBeTruthy();
    expect(corpos(api, APROVAR)).toEqual([
      { tipo: "cancelamento", token: TOKEN_PROPOSTA, agendamento_id: AGENDAMENTO_ID, origem: "paciente", cobrar: false },
    ]);
  });

  it("pelo paciente, com cobrança, envia o valor da sugestão", async () => {
    const { api, cartao } = await abrirComSugestao(SUGESTAO_CANCELAMENTO, { [APROVAR]: aprovado() });

    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));
    const origem = await screen.findByRole("dialog", { name: "Aprovar o cancelamento" });
    fireEvent.click(within(origem).getByLabelText("O paciente"));
    fireEvent.click(within(origem).getByRole("button", { name: "Continuar" }));
    const decisao = await screen.findByRole("dialog", { name: "Cancelar pelo paciente" });
    await within(decisao).findByText(/Sugestão:/);
    fireEvent.click(within(decisao).getByLabelText("Sim"));
    fireEvent.click(within(decisao).getByRole("button", { name: "Confirmar cancelamento" }));

    expect(await within(cartao).findByText("Aprovada")).toBeTruthy();
    expect(corpos(api, APROVAR)).toEqual([
      {
        tipo: "cancelamento",
        token: TOKEN_PROPOSTA,
        agendamento_id: AGENDAMENTO_ID,
        origem: "paciente",
        cobrar: true,
        valor: "150.00",
      },
    ]);
  });

  it("pelo profissional não pede cobrança", async () => {
    const { api, cartao } = await abrirComSugestao(SUGESTAO_CANCELAMENTO, { [APROVAR]: aprovado() });

    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));
    const origem = await screen.findByRole("dialog", { name: "Aprovar o cancelamento" });
    fireEvent.click(within(origem).getByLabelText("O profissional"));
    fireEvent.click(within(origem).getByRole("button", { name: "Confirmar cancelamento" }));

    expect(await within(cartao).findByText("Aprovada")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Cancelar pelo paciente" })).toBeNull();
    expect(corpos(api, APROVAR)).toEqual([
      { tipo: "cancelamento", token: TOKEN_PROPOSTA, agendamento_id: AGENDAMENTO_ID, origem: "profissional" },
    ]);
    expect(chamadas(api).some((c) => c.includes("sugestao-cobranca"))).toBe(false);
  });
});

describe("saída da tela (DF7-6)", () => {
  function irParaInicio() {
    // hidden: logo depois de fechar o diálogo, o MUI ainda marca o resto como aria-hidden.
    const menu = screen.getAllByRole("navigation", { name: "Menu principal", hidden: true })[0];
    fireEvent.click(within(menu).getByText("Início"));
  }

  it("com sugestão pendente, sair pede confirmação", async () => {
    await abrirComSugestao();

    irParaInicio();

    const aviso = await screen.findByRole("dialog", { name: "Sair do assistente?" });
    expect(within(aviso).getByText("Há sugestões sem decisão. Se sair, elas não aparecerão mais.")).toBeTruthy();
    fireEvent.click(within(aviso).getByRole("button", { name: "Cancelar" }));
    expect(screen.getByTestId("endereco").textContent).toBe("/assistente");

    irParaInicio();
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Sair do assistente?" })).getByRole("button", { name: "Sair mesmo assim" }));
    await waitFor(() => expect(screen.getByTestId("endereco").textContent).toBe("/"));
  });

  it("sem sugestão pendente, sai sem perguntar", async () => {
    simularApiLogado(PSICOLOGA, {
      "POST /api/ia/perguntas": respostaJson(200, resposta({ texto: "Sem sugestão." })),
      "GET /api/agendamentos": respostaJson(200, []),
      "GET /api/cobrancas": respostaJson(200, []),
      [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, GRADE),
    });
    renderizarAppComEndereco("/assistente");
    fireEvent.change(await screen.findByLabelText("Pergunta"), { target: { value: "Pergunta" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await screen.findByText("Sem sugestão.");

    irParaInicio();

    await waitFor(() => expect(screen.getByTestId("endereco").textContent).toBe("/"));
    expect(screen.queryByRole("dialog", { name: "Sair do assistente?" })).toBeNull();
  });
});
