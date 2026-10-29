import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import type { PeriodoIa, Usuario } from "../../api/tipos";
import {
  ADMIN,
  chamadas,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import {
  COBRANCAS_PENDENTES,
  FALTAS,
  FORA_DE_ESCOPO,
  HORARIOS_LIVRES,
  resposta,
  RESUMO_ATENDIMENTOS,
  RESUMO_FINANCEIRO,
} from "../../testes/assistente";
import { CONFIGURACAO, GRADE } from "../../testes/agenda";
import { ADULTO, AGORA_TESTE, COM_NOME_SOCIAL, JULIANA_CAIO } from "../../testes/pacientes";
import { EXEMPLOS_DE_PERGUNTA } from "./TelaAssistente";

import "./TelaAssistente";
import "../agenda/TelaAgenda";

type Rotas = Parameters<typeof simularApiLogado>[1];
type Api = ReturnType<typeof simularApiLogado>;

const PERGUNTAS = "POST /api/ia/perguntas";

function abrir(rotas: Rotas = {}, usuario: Usuario = PSICOLOGA) {
  const api = simularApiLogado(usuario, {
    "GET /api/pacientes": (url) => {
      const busca = (url.searchParams.get("busca") ?? "").toLowerCase();
      return respostaJson(
        200,
        [ADULTO, COM_NOME_SOCIAL, JULIANA_CAIO].filter((p) =>
          [p.nome_completo, p.nome_social ?? ""].some((nome) => nome.toLowerCase().startsWith(busca)),
        ),
      );
    },
    ...rotas,
  });
  renderizarAppComEndereco("/assistente");
  return api;
}

/** Corpos JSON enviados a uma rota, na ordem. */
function corpos(api: Api, chave: string): unknown[] {
  return api.mock.calls
    .filter(([endereco, init]) => `${init?.method ?? "GET"} ${new URL(String(endereco)).pathname}` === chave)
    .map(([, init]) => JSON.parse(String(init?.body)));
}

async function campo(): Promise<HTMLTextAreaElement> {
  return (await screen.findByLabelText("Pergunta")) as HTMLTextAreaElement;
}

async function digitar(texto: string) {
  fireEvent.change(await campo(), { target: { value: texto } });
}

/** Digita "@termo" no fim do texto atual e escolhe o paciente na lista. */
async function mencionar(termo: string, nomeNaLista: string) {
  const atual = (await campo()).value;
  await digitar(`${atual}@${termo}`);
  const opcao = await screen.findByRole("option", { name: new RegExp(nomeNaLista) });
  fireEvent.mouseDown(opcao);
}

function enviar() {
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
}

async function perguntarSemMencao(texto: string) {
  await digitar(texto);
  enviar();
}

const conversa = () => screen.getByLabelText("Conversa");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("assistente: permissões", () => {
  it.each([
    ["secretária", SECRETARIA],
    ["administrador", ADMIN],
  ])("%s não abre a tela", async (_, usuario) => {
    simularApiLogado(usuario, {});
    renderizarAppComEndereco("/assistente");

    expect(await screen.findByText("Você não tem acesso a esta tela.")).toBeTruthy();
  });

  it("o psicólogo vê o texto do topo e o aviso sobre nomes sem @", async () => {
    abrir();

    expect(await screen.findByText(/O assistente responde sobre agenda e finanças/)).toBeTruthy();
    expect(screen.getByText("Use @ para citar um paciente. Nomes digitados sem @ são recusados.")).toBeTruthy();
  });

  it("o 403 mostra o detalhe do backend", async () => {
    abrir({ [PERGUNTAS]: respostaJson(403, { detalhe: "Só o psicólogo pode usar o assistente de IA." }) });

    await perguntarSemMencao("Como está minha agenda?");

    expect(await screen.findByText("Só o psicólogo pode usar o assistente de IA.")).toBeTruthy();
  });
});

describe("assistente: menção com @", () => {
  it("o nome aparece na tela, e a requisição leva só o marcador e o id", async () => {
    const api = abrir({ [PERGUNTAS]: respostaJson(200, resposta()) });
    await digitar("Agende ");
    await mencionar("Al", "Alex Lima");

    // Na tela, o nome social em destaque (DF2-4)
    expect((await campo()).value).toBe("Agende @Alex Lima ");
    expect(screen.getByText("Pacientes citados: Alex Lima")).toBeTruthy();
    await digitar(`${(await campo()).value}na quarta às 14h`);
    enviar();

    await waitFor(() => expect(corpos(api, PERGUNTAS)).toHaveLength(1));
    const [corpo] = corpos(api, PERGUNTAS);
    expect(corpo).toEqual({ texto: "Agende @P1 na quarta às 14h", mencoes: { P1: COM_NOME_SOCIAL.id } });
    const enviado = JSON.stringify(corpo);
    for (const sensivel of [
      COM_NOME_SOCIAL.nome_completo,
      "Alex",
      "Lima",
      COM_NOME_SOCIAL.cpf as string,
      COM_NOME_SOCIAL.telefone,
      COM_NOME_SOCIAL.email as string,
    ]) {
      expect(enviado).not.toContain(sensivel);
    }
    // A pergunta aparece no cartão como o psicólogo escreveu, com o nome
    expect(within(conversa()).getByText("Agende @Alex Lima na quarta às 14h")).toBeTruthy();
  });

  it("duas menções viram P1 e P2", async () => {
    const api = abrir({ [PERGUNTAS]: respostaJson(200, resposta()) });
    await digitar("Compare ");
    await mencionar("Mar", "Maria Souza");
    await digitar(`${(await campo()).value}e `);
    await mencionar("Al", "Alex Lima");
    enviar();

    await waitFor(() => expect(corpos(api, PERGUNTAS)).toHaveLength(1));
    expect(corpos(api, PERGUNTAS)[0]).toEqual({
      texto: "Compare @P1 e @P2",
      mencoes: { P1: ADULTO.id, P2: COM_NOME_SOCIAL.id },
    });
  });

  it("menção alterada à mão sai inteira do texto e do mapa", async () => {
    const api = abrir({ [PERGUNTAS]: respostaJson(200, resposta()) });
    await digitar("Agende ");
    await mencionar("Mar", "Maria Souza");
    const texto = (await campo()).value; // "Agende @Maria Souza "
    // Backspace no fim do nome
    await digitar(texto.slice(0, texto.length - 2) + texto.slice(texto.length - 1));

    expect((await campo()).value).toBe("Agende  ");
    expect(screen.queryByText(/Pacientes citados/)).toBeNull();
    await digitar("Agende amanhã");
    enviar();

    await waitFor(() => expect(corpos(api, PERGUNTAS)).toHaveLength(1));
    expect(corpos(api, PERGUNTAS)[0]).toEqual({ texto: "Agende amanhã", mencoes: {} });
    expect(JSON.stringify(corpos(api, PERGUNTAS))).not.toContain("Maria");
  });
});

describe("assistente: respostas", () => {
  it("o texto aparece como texto, sem virar HTML", async () => {
    abrir({
      [PERGUNTAS]: respostaJson(200, resposta({ texto: "<b>negrito</b> e <script>alert(1)</script>\nsegunda linha" })),
    });
    await perguntarSemMencao("Teste");

    expect(await within(conversa()).findByText(/<b>negrito<\/b> e <script>alert\(1\)<\/script>/)).toBeTruthy();
    expect(conversa().querySelector("b")).toBeNull();
    expect(conversa().querySelector("script")).toBeNull();
  });

  it("os marcadores da resposta aparecem com o nome do paciente mencionado", async () => {
    abrir({ [PERGUNTAS]: respostaJson(200, COBRANCAS_PENDENTES) });
    await digitar("Quais cobranças de ");
    await mencionar("Mar", "Maria Souza");
    enviar();

    // O texto vem em pedaços (o nome em destaque); o bloco inteiro é o pai deles.
    const pedaco = await within(conversa()).findByText(/Você tem 2 cobranças em aberto/);
    const bloco = pedaco.parentElement as HTMLElement;
    expect(bloco.textContent).toBe("Você tem 2 cobranças em aberto, uma delas de Maria Souza.");
    expect(within(bloco).getByText("Maria Souza").tagName).toBe("STRONG");
  });

  it("cobranças pendentes: lista com nome social, saldo em reais e link para a cobrança", async () => {
    abrir({ [PERGUNTAS]: respostaJson(200, COBRANCAS_PENDENTES) });
    await perguntarSemMencao("Quais cobranças estão pendentes?");

    const tabela = await screen.findByRole("table", { name: "Cobranças pendentes" });
    expect(within(tabela).getByText("Alex Lima")).toBeTruthy();
    expect(within(tabela).getByText("R$ 0,10")).toBeTruthy();
    expect(within(tabela).getByText("R$ 0,20")).toBeTruthy();
    expect(within(tabela).getByText("Parcial")).toBeTruthy();
    // Dinheiro a partir do texto da API, sem ponto flutuante (0,1 + 0,2)
    expect(screen.getByText("R$ 0,30")).toBeTruthy();
    const links = within(tabela).getAllByRole("link", { name: "Ver" });
    expect(links[0].getAttribute("href")).toBe("/financeiro/77777777-0000-0000-0000-000000000001");
  });

  it.each([
    ["resumo financeiro", RESUMO_FINANCEIRO, ["R$ 1.234,56", "R$ 1.000,00", "R$ 234,56", "Período: de 01/10/2026 a 31/10/2026"]],
    ["resumo de atendimentos", RESUMO_ATENDIMENTOS, ["Realizados", "Faltas", "Total", "Período: de 05/10/2026 a 11/10/2026"]],
    ["horários livres", HORARIOS_LIVRES, ["08:00 às 12:00", "14:00 às 18:00", "09:00 às 10:00"]],
    ["faltas", FALTAS, ["Faltas com cobrança", "Cancelamentos pelo paciente sem cobrança"]],
  ])("mostra os dados de %s", async (_, corpo, textos) => {
    abrir({ [PERGUNTAS]: respostaJson(200, corpo) });
    await perguntarSemMencao("Pergunta");

    const dados = await screen.findByRole("group", { name: "Dados da resposta" });
    for (const texto of textos) {
      expect(within(dados).getByText(texto)).toBeTruthy();
    }
  });

  it("resultado filtrado mostra o nome do paciente junto do período, com o nome social em destaque", async () => {
    abrir({
      [PERGUNTAS]: respostaJson(200, {
        ...RESUMO_ATENDIMENTOS,
        dados: {
          ...RESUMO_ATENDIMENTOS.dados,
          paciente: { id: COM_NOME_SOCIAL.id, nome_completo: COM_NOME_SOCIAL.nome_completo, nome_social: COM_NOME_SOCIAL.nome_social },
        },
      }),
    });
    await digitar("Quantos atendimentos ");
    await mencionar("Al", "Alex Lima");
    enviar();

    const dados = await screen.findByRole("group", { name: "Dados da resposta" });
    expect(within(dados).getByText("Alex Lima").tagName).toBe("STRONG");
    expect(within(dados).getByText(/Paciente:/)).toBeTruthy();
    expect(within(dados).getByText("Período: de 05/10/2026 a 11/10/2026")).toBeTruthy();
    expect(within(dados).queryByText(/Alexandre Lima/)).toBeNull();
  });

  it.each(["Juliana", "Caio"])("a menção com @%s acha a paciente pelo nome civil ou pelo social (0.25.0)", async (termo) => {
    const api = abrir({ [PERGUNTAS]: respostaJson(200, resposta({ texto: "Pronto, P1." })) });
    await digitar("Quantas faltas ");
    await mencionar(termo, "Caio Campos");

    expect(chamadas(api)).toContain(`GET /api/pacientes?busca=${termo}&ativo=true`);
    expect((await campo()).value).toBe("Quantas faltas @Caio Campos ");
    enviar();

    await waitFor(() => expect(corpos(api, PERGUNTAS)).toHaveLength(1));
    expect(corpos(api, PERGUNTAS)[0]).toEqual({ texto: "Quantas faltas @P1", mencoes: { P1: JULIANA_CAIO.id } });
  });

  it.each([
    ["faltas", FALTAS, "este mês", "Período: este mês, de 01/10/2026 a 06/10/2026 (a pergunta não informou o período)"],
    ["horários livres", HORARIOS_LIVRES, "próximos 7 dias", "Período: próximos 7 dias, de 07/10/2026 a 08/10/2026 (a pergunta não informou o período)"],
  ] as const)("pergunta sem período: o quadro de %s diz qual período foi usado (0.25.0)", async (_, corpo, padrao, esperado) => {
    abrir({
      [PERGUNTAS]: respostaJson(200, {
        ...corpo,
        texto: "Confira o resultado no quadro abaixo.",
        dados: { ...(corpo.dados as { periodo: PeriodoIa }), periodo: { ...(corpo.dados as { periodo: PeriodoIa }).periodo, padrao } },
      }),
    });
    await perguntarSemMencao("Pergunta sem período");

    const dados = await screen.findByRole("group", { name: "Dados da resposta" });
    expect(within(dados).getByText(esperado)).toBeTruthy();
    expect(screen.getByText("Confira o resultado no quadro abaixo.")).toBeTruthy();
  });

  it("cobranças filtradas mostram o nome do paciente", async () => {
    abrir({
      [PERGUNTAS]: respostaJson(200, {
        ...COBRANCAS_PENDENTES,
        dados: {
          ...COBRANCAS_PENDENTES.dados,
          paciente: { id: ADULTO.id, nome_completo: ADULTO.nome_completo, nome_social: null },
        },
      }),
    });
    await perguntarSemMencao("Quais cobranças pendentes?");

    const dados = await screen.findByRole("group", { name: "Dados da resposta" });
    expect(within(dados).getByText(/Paciente:/).textContent).toBe("Paciente: Maria Souza");
  });

  it.each([
    ["resumo_atendimentos", "paciente_nao_identificado", "Não encontrei o paciente citado. Digite @ e escolha o paciente na lista."],
    ["sugerir_agendamento", "paciente_nao_informado", "Para sugerir o agendamento, cite o paciente com @ e informe o dia e o horário."],
  ])("%s com %s: o texto fixo, sem dados nem sugestão", async (funcao, situacao, textoFixo) => {
    abrir({
      [PERGUNTAS]: respostaJson(200, resposta({ funcao: funcao as never, texto: textoFixo, dados: { situacao } })),
    });
    await perguntarSemMencao("Agende uma consulta para terça às 10h.");

    expect(await screen.findByText(textoFixo)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Dados da resposta" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Sugestão do assistente" })).toBeNull();
  });

  it("o aviso de resultado de todos os atendimentos aparece acima dos dados", async () => {
    const aviso = "Este resultado considera todos os seus atendimentos, não só o paciente citado.";
    abrir({ [PERGUNTAS]: respostaJson(200, { ...RESUMO_ATENDIMENTOS, aviso }) });
    await digitar("Quantos atendimentos ");
    await mencionar("Mar", "Maria Souza");
    enviar();

    const alerta = await within(conversa()).findByText(aviso);
    const dados = screen.getByRole("group", { name: "Dados da resposta" });
    // O aviso vem antes dos dados no cartão
    expect(alerta.compareDocumentPosition(dados) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("sem aviso na resposta, nenhum aviso aparece", async () => {
    abrir({ [PERGUNTAS]: respostaJson(200, RESUMO_ATENDIMENTOS) });
    await perguntarSemMencao("Quantos atendimentos essa semana?");

    await screen.findByRole("group", { name: "Dados da resposta" });
    expect(screen.queryByText(/considera todos os seus atendimentos/)).toBeNull();
  });

  it("fora de escopo aparece com a frase fixa, sem erro e sem dados", async () => {
    abrir({ [PERGUNTAS]: respostaJson(200, FORA_DE_ESCOPO) });
    await perguntarSemMencao("Como o paciente está emocionalmente?");

    expect(
      await screen.findByText(
        "Só consigo ajudar com perguntas sobre agenda e finanças. Para agendar ou cancelar, cite o paciente com @ e informe o dia e o horário.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("group", { name: "Dados da resposta" })).toBeNull();
  });
});

describe("assistente: espera e falhas", () => {
  it("o botão fica desativado e o cartão mostra Consultando... durante a espera", async () => {
    let responder: (r: Response) => void = () => undefined;
    abrir({
      [PERGUNTAS]: (() => new Promise<Response>((resolver) => (responder = resolver))) as unknown as () => Response,
    });
    await perguntarSemMencao("Como está minha agenda?");

    expect(await screen.findByText("Consultando...")).toBeTruthy();
    await digitar("Outra pergunta");
    expect((screen.getByRole("button", { name: "Enviar" }) as HTMLButtonElement).disabled).toBe(true);

    responder(respostaJson(200, resposta({ texto: "Tudo certo." })));
    expect(await screen.findByText("Tudo certo.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Enviar" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("503 mostra o detalhe e Tentar de novo, que reenvia a mesma pergunta", async () => {
    let tentativas = 0;
    const api = abrir({
      [PERGUNTAS]: () => {
        tentativas += 1;
        return tentativas === 1
          ? respostaJson(503, { detalhe: "O assistente não está disponível agora. Tente de novo em alguns minutos." })
          : respostaJson(200, resposta({ texto: "Agora deu certo." }));
      },
    });
    await perguntarSemMencao("Como está minha agenda?");

    expect(await screen.findByText("O assistente não está disponível agora. Tente de novo em alguns minutos.")).toBeTruthy();
    // A pergunta continua no cartão
    expect(within(conversa()).getByText("Como está minha agenda?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));

    expect(await screen.findByText("Agora deu certo.")).toBeTruthy();
    expect(corpos(api, PERGUNTAS)).toEqual([
      { texto: "Como está minha agenda?", mencoes: {} },
      { texto: "Como está minha agenda?", mencoes: {} },
    ]);
  });

  it("pergunta acima de 500 caracteres é bloqueada pelo contador", async () => {
    const api = abrir();
    await digitar("a".repeat(501));

    expect(screen.getByText(/501\/500/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Enviar" }) as HTMLButtonElement).disabled).toBe(true);
    await digitar("a".repeat(500));
    expect((screen.getByRole("button", { name: "Enviar" }) as HTMLButtonElement).disabled).toBe(false);
    expect(chamadas(api).some((c) => c.startsWith(PERGUNTAS))).toBe(false);
  });

  it("Limpar conversa apaga os cartões", async () => {
    abrir({ [PERGUNTAS]: respostaJson(200, resposta({ texto: "Resposta qualquer." })) });
    await perguntarSemMencao("Pergunta");
    await screen.findByText("Resposta qualquer.");

    const limpar = screen.getByRole("button", { name: "Limpar conversa" });
    // DF8-2: botão com contorno, ao lado do título
    expect(limpar.className).toContain("MuiButton-outlined");
    fireEvent.click(limpar);

    expect(screen.queryByText("Resposta qualquer.")).toBeNull();
  });
});

describe("assistente: F8", () => {
  it("a conversa vazia fica no centro do cartão, e os exemplos até 720 px (F8.1)", async () => {
    abrir();
    const exemplos = await screen.findByRole("group", { name: "Exemplos de perguntas" });

    // alignSelf, porque o Stack zera a margem dos filhos e o mx: "auto" não centralizava
    const estilo = getComputedStyle(exemplos);
    expect(estilo.alignSelf).toBe("center");
    expect(estilo.maxWidth).toBe("720px");
    expect(getComputedStyle(conversa()).justifyContent).toBe("center");
    // Nada depois do bloco, para o espaçamento do Stack não tirá-lo do centro
    expect(exemplos.nextElementSibling).toBeNull();
  });

  it("o rótulo escondido do campo mede 1 px, e não 100 % da janela (F8.1)", async () => {
    abrir();
    const rotulo = document.querySelector(`label[for="${(await campo()).id}"]`) as HTMLElement;

    const estilo = getComputedStyle(rotulo);
    expect(estilo.position).toBe("absolute");
    expect(estilo.width).toBe("1px");
    expect(estilo.height).toBe("1px");
    expect(getComputedStyle(rotulo.parentElement as HTMLElement).position).toBe("relative");
  });

  it("só a área das mensagens rola, sem rolagem lateral (F8.1)", async () => {
    abrir();
    await screen.findByRole("group", { name: "Exemplos de perguntas" });

    const estilo = getComputedStyle(conversa());
    expect(estilo.overflowY).toBe("auto");
    expect(estilo.overflowX).toBe("hidden");
  });

  it("a conversa vazia mostra exemplos, e clicar envia a pergunta (DF8-12)", async () => {
    const api = abrir({ [PERGUNTAS]: respostaJson(200, resposta({ texto: "Resposta do exemplo." })) });
    const exemplos = await screen.findByRole("group", { name: "Exemplos de perguntas" });
    // F8.1: "Como posso ajudar?" e os exemplos em cartões, com a categoria em cima
    expect(within(exemplos).getByRole("heading", { name: "Como posso ajudar?" })).toBeTruthy();
    for (const { categoria, pergunta } of EXEMPLOS_DE_PERGUNTA) {
      const cartao = within(exemplos).getByRole("button", { name: `${categoria} ${pergunta}` });
      expect(cartao).toBeTruthy();
    }
    expect(EXEMPLOS_DE_PERGUNTA.map((e) => e.categoria)).toEqual(["Agenda", "Agenda", "Financeiro", "Faltas"]);
    // Sem conversa, não há Limpar conversa
    expect(screen.queryByRole("button", { name: "Limpar conversa" })).toBeNull();

    fireEvent.click(within(exemplos).getByRole("button", { name: /Quantos atendimentos realizei este mês\?/ }));

    expect(await screen.findByText("Resposta do exemplo.")).toBeTruthy();
    expect(corpos(api, PERGUNTAS)).toEqual([{ texto: "Quantos atendimentos realizei este mês?", mencoes: {} }]);
    // Com conversa, os exemplos somem
    expect(screen.queryByRole("group", { name: "Exemplos de perguntas" })).toBeNull();
  });

  it("cada resposta traz o rótulo ASSISTENTE, e as contagens vêm em mini cartões (F8.1)", async () => {
    abrir({ [PERGUNTAS]: respostaJson(200, RESUMO_ATENDIMENTOS) });
    await perguntarSemMencao("Quantos atendimentos tive?");

    const dados = await screen.findByRole("group", { name: "Dados da resposta" });
    const resposta = within(conversa()).getAllByRole("article")[0];
    expect(within(resposta).getByText("Assistente")).toBeTruthy();
    const cartoes = within(dados).getAllByTestId("mini-cartao");
    // Os cinco status e o total
    expect(cartoes).toHaveLength(6);
    expect(within(cartoes[2]).getByText("Realizados")).toBeTruthy();
  });

  it("nome sem @ recusado: o detalhe aparece abaixo do campo e o texto fica (DF8-9)", async () => {
    const detalhe = "Use @ para citar o paciente. A pergunta não foi enviada ao serviço de IA.";
    const espioes = (["log", "info", "warn", "error", "debug"] as const).map((metodo) => vi.spyOn(console, metodo));
    abrir({
      [PERGUNTAS]: respostaJson(422, { detalhe, erros: [{ campo: "texto", mensagem: detalhe }] }),
    });
    await perguntarSemMencao("Quantas faltas teve Maria Souza?");

    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toBe(detalhe);
    expect((await campo()).value).toBe("Quantas faltas teve Maria Souza?");
    expect((await campo()).getAttribute("aria-invalid")).toBe("true");
    // A pergunta recusada não fica na conversa
    expect(within(conversa()).queryByText("Quantas faltas teve Maria Souza?")).toBeNull();
    // O nome digitado não vai para o armazenamento, o endereço nem o console
    const armazenado = [sessionStorage, localStorage]
      .flatMap((area) => Object.keys(area).map((chave) => `${chave}=${area.getItem(chave)}`))
      .join(" ");
    expect(armazenado).not.toContain("Maria");
    expect(screen.getByTestId("endereco").textContent).toBe("/assistente");
    for (const espiao of espioes) {
      expect(JSON.stringify(espiao.mock.calls)).not.toContain("Maria");
    }

    // Ao editar, a mensagem sai
    await digitar("Quantas faltas teve @");
    expect(screen.queryByText(detalhe)).toBeNull();
  });

  it("Agendar horário abre o Novo agendamento no primeiro intervalo livre, sem nada no endereço (DF8-11)", async () => {
    abrir({
      [PERGUNTAS]: respostaJson(200, HORARIOS_LIVRES),
      "GET /api/usuarios/psicologos": respostaJson(200, [{ id: PSICOLOGA.id, nome: PSICOLOGA.nome }]),
      [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, GRADE),
      [`GET /api/usuarios/${PSICOLOGA.id}/configuracao`]: respostaJson(200, CONFIGURACAO),
      [`GET /api/usuarios/${PSICOLOGA.id}/horarios-livres`]: respostaJson(200, [
        { inicio: "2026-10-07T08:00:00-03:00", fim: "2026-10-07T12:00:00-03:00" },
        { inicio: "2026-10-07T14:00:00-03:00", fim: "2026-10-07T18:00:00-03:00" },
      ]),
      "GET /api/agendamentos": respostaJson(200, []),
    });
    await perguntarSemMencao("Quais são meus horários livres?");

    const dados = await screen.findByRole("group", { name: "Dados da resposta" });
    // Um botão só, no fim da resposta, e nenhum por intervalo
    expect(within(dados).getAllByRole("button")).toHaveLength(1);
    expect(within(dados).queryByRole("button", { name: /^Agendar em/ })).toBeNull();
    fireEvent.click(within(dados).getByRole("button", { name: "Agendar horário" }));

    const dialogo = await screen.findByRole("dialog", { name: "Novo agendamento" });
    expect(await within(dialogo).findByText("Horários livres em quarta-feira, 7 de outubro")).toBeTruthy();
    await waitFor(() =>
      expect(within(dialogo).getByRole("button", { name: "08:00", pressed: true })).toBeTruthy(),
    );
    expect(screen.getByTestId("endereco").textContent).toBe("/agenda");
  });

  it("sem horários livres, o botão Agendar horário não aparece", async () => {
    abrir({
      [PERGUNTAS]: respostaJson(200, {
        ...HORARIOS_LIVRES,
        texto: "Você não tem horários livres.",
        dados: { periodo: { de: "2026-10-07", ate: "2026-10-08", padrao: null }, horarios: [] },
      }),
    });
    await perguntarSemMencao("Quais são meus horários livres?");

    const dados = await screen.findByRole("group", { name: "Dados da resposta" });
    expect(within(dados).getByText("Nenhum horário livre no período.")).toBeTruthy();
    expect(within(dados).queryByRole("button", { name: "Agendar horário" })).toBeNull();
  });
});
