import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import { CHAVE_TOKEN } from "../../auth/token";
import {
  campo,
  chamadas,
  corpoEnviado,
  digitar,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaDeLogin,
  respostaJson,
  simularApiLogado,
} from "../../testes/auxiliares";
import { ATENDIMENTO, FINALIZADA, MARCADOR, RASCUNHO, rotasDaSessao } from "../../testes/clinico";
import { ADULTO } from "../../testes/pacientes";
import { AVISO_VERSAO_MAIS_NOVA, CONFIRMA_SALVAR_MESMO_ASSIM } from "./AvisoVersaoMaisNova";
import { CONFIRMA_ADENDO, CONFIRMA_EXCLUIR, CONFIRMA_FINALIZAR, FALTA_EVOLUCAO } from "./TelaSessao";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "./TelaSessao";
import "./TelaProntuario";

const CAMINHO = `/api/sessoes/${RASCUNHO.id}`;
const SALVA = { ...RASCUNHO, registro_evolucao: `Evolução ${MARCADOR}`, atualizado_em: "2026-10-06T11:20:00-03:00" };

type Rotas = Parameters<typeof simularApiLogado>[1];

async function abrirSessao(sessao = RASCUNHO, rotas: Rotas = {}) {
  const api = simularApiLogado(PSICOLOGA, { ...rotasDaSessao(sessao), ...rotas });
  renderizarAppComEndereco(`/sessoes/${sessao.id}`);
  await screen.findByRole("heading", { name: "Maria Souza" });
  return api;
}

const endereco = () => screen.getByTestId("endereco").textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-06T15:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("sessão em rascunho", () => {
  it("mostra o cabeçalho com paciente, atendimento e situação, e lê a sessão uma vez", async () => {
    const api = await abrirSessao();

    expect(screen.getByText("Atendimento em terça-feira, 06/10/2026, das 10:00 às 11:00")).toBeTruthy();
    expect(screen.getByText("Rascunho")).toBeTruthy();
    expect(campo("Anotações em tópicos").value).toBe(`Tópicos ${MARCADOR}`);
    expect(screen.getByText("Apagadas ao finalizar.")).toBeTruthy();
    expect(chamadas(api).filter((c) => c === `GET ${CAMINHO}`)).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Voltar ao prontuário" }).getAttribute("href")).toBe(
      `/pacientes/${ADULTO.id}/prontuario`,
    );
  });

  it("salvar rascunho envia os textos e o atualizado_em", async () => {
    const api = await abrirSessao(RASCUNHO, { [`PATCH ${CAMINHO}`]: respostaJson(200, SALVA) });
    digitar("Registro de evolução", `Evolução ${MARCADOR}`);
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));

    expect(await screen.findByText("Rascunho salvo.")).toBeTruthy();
    expect(corpoEnviado(api, `PATCH ${CAMINHO}`)).toEqual({
      anotacoes_topicos: `Tópicos ${MARCADOR}`,
      registro_evolucao: `Evolução ${MARCADOR}`,
      atualizado_em: RASCUNHO.atualizado_em,
    });
    // Depois de salvar, usa a resposta: nenhuma leitura a mais (D-E7-3).
    expect(chamadas(api).filter((c) => c === `GET ${CAMINHO}`)).toHaveLength(1);
  });

  it("finalizar sem registro de evolução avisa antes de enviar", async () => {
    const api = await abrirSessao();
    fireEvent.click(screen.getByRole("button", { name: "Finalizar" }));

    expect(await screen.findByText(FALTA_EVOLUCAO)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("finalizar pede confirmação com o texto da DF4-4, salva antes e finaliza", async () => {
    const api = await abrirSessao(RASCUNHO, {
      [`PATCH ${CAMINHO}`]: respostaJson(200, SALVA),
      [`POST ${CAMINHO}/finalizar`]: respostaJson(200, { ...FINALIZADA, adendos: [] }),
    });
    digitar("Registro de evolução", `Evolução ${MARCADOR}`);
    fireEvent.click(screen.getByRole("button", { name: "Finalizar" }));

    const confirmacao = screen.getByRole("dialog", { name: "Finalizar sessão" });
    expect(within(confirmacao).getByText(CONFIRMA_FINALIZAR)).toBeTruthy();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Finalizar" }));

    expect(await screen.findByText("Sessão finalizada.")).toBeTruthy();
    expect(corpoEnviado(api, `POST ${CAMINHO}/finalizar`)).toEqual({ atualizado_em: SALVA.atualizado_em });
    expect(chamadas(api).indexOf(`PATCH ${CAMINHO}`)).toBeLessThan(chamadas(api).indexOf(`POST ${CAMINHO}/finalizar`));
    // Finalizada: sem campos editáveis de sessão
    expect(screen.queryByLabelText("Registro de evolução")).toBeNull();
  });

  it("excluir rascunho pede confirmação e volta ao prontuário", async () => {
    const api = await abrirSessao(RASCUNHO, {
      [`DELETE ${CAMINHO}`]: new Response(null, { status: 204 }),
      [`GET /api/pacientes/${ADULTO.id}/prontuario`]: respostaJson(404, { detalhe: "Este paciente ainda não tem prontuário." }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Excluir rascunho" }));
    const confirmacao = screen.getByRole("dialog", { name: "Excluir rascunho" });
    expect(within(confirmacao).getByText(CONFIRMA_EXCLUIR)).toBeTruthy();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Excluir" }));

    expect(await screen.findByText("Rascunho excluído.")).toBeTruthy();
    await waitFor(() => expect(endereco()).toBe(`/pacientes/${ADULTO.id}/prontuario`));
    expect(chamadas(api)).toContain(`DELETE ${CAMINHO}`);
  });
});

describe("409 na sessão: o texto digitado fica", () => {
  const MAIS_NOVA = { ...RASCUNHO, anotacoes_topicos: "Tópicos de outra janela", atualizado_em: "2026-10-06T11:40:00-03:00" };

  function rotasDe409() {
    let leituras = 0;
    return {
      [`GET ${CAMINHO}`]: () => {
        leituras += 1;
        return respostaJson(200, leituras === 1 ? RASCUNHO : MAIS_NOVA);
      },
      [`PATCH ${CAMINHO}`]: respostaJson(409, { detalhe: "Esta sessão foi alterada por outra pessoa." }),
    };
  }

  it("mantém o texto, avisa e oferece carregar a versão salva", async () => {
    await abrirSessao(RASCUNHO, rotasDe409());
    digitar("Registro de evolução", `Evolução ${MARCADOR}`);
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));

    expect(await screen.findByText(AVISO_VERSAO_MAIS_NOVA)).toBeTruthy();
    expect(campo("Registro de evolução").value).toBe(`Evolução ${MARCADOR}`);
    expect(campo("Anotações em tópicos").value).toBe(`Tópicos ${MARCADOR}`);
  });

  it("só substitui o texto se a pessoa pedir e confirmar", async () => {
    await abrirSessao(RASCUNHO, rotasDe409());
    digitar("Registro de evolução", "Meu texto");
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    fireEvent.click(await screen.findByRole("button", { name: "Carregar a versão salva" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Carregar a versão salva" })).getByRole("button", {
        name: "Carregar e descartar meu texto",
      }),
    );

    await waitFor(() => expect(campo("Anotações em tópicos").value).toBe("Tópicos de outra janela"));
    expect(campo("Registro de evolução").value).toBe("");
    expect(screen.queryByText(AVISO_VERSAO_MAIS_NOVA)).toBeNull();
  });

  it("finalizar com versão mais nova também mantém o texto", async () => {
    await abrirSessao(RASCUNHO, rotasDe409());
    digitar("Registro de evolução", `Evolução ${MARCADOR}`);
    fireEvent.click(screen.getByRole("button", { name: "Finalizar" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Finalizar sessão" })).getByRole("button", { name: "Finalizar" }));

    expect(await screen.findByText(AVISO_VERSAO_MAIS_NOVA)).toBeTruthy();
    expect(campo("Registro de evolução").value).toBe(`Evolução ${MARCADOR}`);
  });
});

describe("sessão finalizada", () => {
  it("mostra a evolução só para leitura, quem finalizou e os adendos", async () => {
    await abrirSessao(FINALIZADA);

    expect(screen.getByTestId("evolucao-finalizada").textContent).toBe(`Evolução ${MARCADOR}`);
    expect(screen.getByText(/Finalizada em 06\/10\/2026 11:30 por Paula Psicóloga\./)).toBeTruthy();
    expect(screen.queryByLabelText("Anotações em tópicos")).toBeNull();
    expect(screen.queryByLabelText("Registro de evolução")).toBeNull();
    const adendos = screen.getByRole("list", { name: "Adendos" });
    expect(adendos.textContent).toContain(`Adendo ${MARCADOR}`);
    expect(adendos.textContent).toContain("Paula Psicóloga, 06/10/2026 12:00");
  });

  it("autor que não é quem está logado aparece como Outro usuário", async () => {
    await abrirSessao({ ...FINALIZADA, finalizado_por: "00000000-0000-0000-0000-00000000aaaa" });
    expect(screen.getByText(/por Outro usuário\./)).toBeTruthy();
  });

  it("acrescentar adendo pede confirmação e o adendo aparece na lista", async () => {
    const novo = {
      id: "88888888-0000-0000-0000-000000000002",
      sessao_id: RASCUNHO.id,
      texto: `Correção ${MARCADOR}`,
      autor_id: PSICOLOGA.id,
      criado_em: "2026-10-06T12:30:00-03:00",
    };
    const api = await abrirSessao(FINALIZADA, { [`POST ${CAMINHO}/adendos`]: respostaJson(201, novo) });
    digitar("Novo adendo", `Correção ${MARCADOR}`);
    fireEvent.click(screen.getByRole("button", { name: "Acrescentar adendo" }));
    const confirmacao = screen.getByRole("dialog", { name: "Acrescentar adendo" });
    expect(within(confirmacao).getByText(CONFIRMA_ADENDO)).toBeTruthy();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Acrescentar" }));

    expect(await screen.findByText("Adendo acrescentado.")).toBeTruthy();
    expect(corpoEnviado(api, `POST ${CAMINHO}/adendos`)).toEqual({ texto: `Correção ${MARCADOR}` });
    // Enquanto o diálogo fecha, o resto da tela fica oculto para leitores de tela.
    await waitFor(() =>
      expect(screen.getByRole("list", { name: "Adendos" }).textContent).toContain(`Correção ${MARCADOR}`),
    );
    expect(campo("Novo adendo").value).toBe("");
  });

  it("403 de quem não é o responsável mostra o detalhe", async () => {
    const detalhe = "Só o psicólogo responsável pelo prontuário tem acesso ao conteúdo clínico.";
    simularApiLogado(PSICOLOGA, { [`GET ${CAMINHO}`]: respostaJson(403, { detalhe }) });
    renderizarAppComEndereco(`/sessoes/${RASCUNHO.id}`);
    expect(await screen.findByText(detalhe)).toBeTruthy();
  });
});

describe("texto não salvo (DF4-3)", () => {
  it("trocar de tela com alteração pergunta antes; cancelar fica na tela", async () => {
    await abrirSessao();
    digitar("Registro de evolução", "texto novo");
    fireEvent.click(within(screen.getAllByRole("navigation", { name: "Menu principal" })[0]).getByRole("link", { name: "Agenda" }));

    const pergunta = await screen.findByRole("dialog", { name: "Sair sem salvar?" });
    fireEvent.click(within(pergunta).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Sair sem salvar?" })).toBeNull());
    expect(endereco()).toBe(`/sessoes/${RASCUNHO.id}`);
    expect(campo("Registro de evolução").value).toBe("texto novo");
  });

  it("confirmar a saída sem salvar troca de tela", async () => {
    await abrirSessao(RASCUNHO, { "GET /api/prontuarios": respostaJson(200, []) });
    digitar("Registro de evolução", "texto novo");
    fireEvent.click(within(screen.getAllByRole("navigation", { name: "Menu principal" })[0]).getByRole("link", { name: "Prontuários" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Sair sem salvar?" })).getByRole("button", { name: "Sair sem salvar" }));

    await waitFor(() => expect(endereco()).toBe("/prontuarios"));
  });

  it("sem alteração, troca de tela sem perguntar", async () => {
    await abrirSessao(RASCUNHO, { "GET /api/prontuarios": respostaJson(200, []) });
    fireEvent.click(within(screen.getAllByRole("navigation", { name: "Menu principal" })[0]).getByRole("link", { name: "Prontuários" }));

    await waitFor(() => expect(endereco()).toBe("/prontuarios"));
    expect(screen.queryByRole("dialog", { name: "Sair sem salvar?" })).toBeNull();
  });
});

describe("sessão expirada sem perder o texto (DF4-3)", () => {
  it("um 401 ao salvar abre o diálogo, mantém o texto e repete o salvamento com o token novo", async () => {
    let tentativas = 0;
    const api = await abrirSessao(RASCUNHO, {
      [`PATCH ${CAMINHO}`]: () => {
        tentativas += 1;
        return tentativas === 1
          ? respostaJson(401, { detalhe: "Sua sessão expirou ou não é válida. Entre novamente." })
          : respostaJson(200, SALVA);
      },
      "POST /api/auth/login": respostaDeLogin(PSICOLOGA, "token-novo"),
    });
    digitar("Registro de evolução", `Evolução ${MARCADOR}`);
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));

    const dialogo = await screen.findByRole("dialog", { name: "Entrar novamente" });
    expect(within(dialogo).getByText("Sua sessão expirou. Entre novamente para salvar.")).toBeTruthy();
    const email = campo("E-mail", dialogo);
    expect(email.value).toBe(PSICOLOGA.email);
    expect(email.disabled).toBe(true);
    // Não foi para o login, e o texto continua na tela
    expect(endereco()).toBe(`/sessoes/${RASCUNHO.id}`);
    expect(campo("Registro de evolução").value).toBe(`Evolução ${MARCADOR}`);

    digitar("Senha", "Senha@12345", dialogo);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Entrar e salvar" }));

    expect(await screen.findByText("Rascunho salvo.")).toBeTruthy();
    expect(corpoEnviado(api, "POST /api/auth/login")).toEqual({ email: PSICOLOGA.email, senha: "Senha@12345" });
    const patches = api.mock.calls.filter(([url, init]) => String(url).endsWith(CAMINHO) && init?.method === "PATCH");
    expect(patches).toHaveLength(2);
    expect((patches[1][1]?.headers as Record<string, string>).Authorization).toBe("Bearer token-novo");
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("token-novo");
    expect(screen.queryByRole("dialog", { name: "Entrar novamente" })).toBeNull();
  });

  it("fechar o diálogo sem entrar avisa que o texto será perdido e leva ao login", async () => {
    await abrirSessao(RASCUNHO, {
      [`PATCH ${CAMINHO}`]: respostaJson(401, { detalhe: "Sua sessão expirou ou não é válida. Entre novamente." }),
    });
    digitar("Registro de evolução", "texto novo");
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));

    const dialogo = await screen.findByRole("dialog", { name: "Entrar novamente" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Sair sem salvar" }));
    expect(within(dialogo).getByText("O texto não salvo será perdido. Deseja sair mesmo assim?")).toBeTruthy();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Sair e perder o texto" }));

    expect(await screen.findByRole("button", { name: "Entrar" })).toBeTruthy();
    expect(screen.getByText("Sua sessão expirou. Entre novamente.")).toBeTruthy();
  });

  it("senha errada no diálogo mostra o erro e continua no diálogo", async () => {
    await abrirSessao(RASCUNHO, {
      [`PATCH ${CAMINHO}`]: respostaJson(401, { detalhe: "Sua sessão expirou ou não é válida. Entre novamente." }),
      "POST /api/auth/login": respostaJson(401, { detalhe: "E-mail ou senha inválidos." }),
    });
    digitar("Registro de evolução", "texto novo");
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    const dialogo = await screen.findByRole("dialog", { name: "Entrar novamente" });
    digitar("Senha", "errada", dialogo);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Entrar e salvar" }));

    expect(await within(dialogo).findByText("E-mail ou senha inválidos.")).toBeTruthy();
    expect(campo("Registro de evolução").value).toBe("texto novo");
  });

  it("o agendamento do cabeçalho é lido sem conteúdo clínico", async () => {
    const api = await abrirSessao();
    expect(chamadas(api)).toEqual([`GET ${CAMINHO}`, `GET /api/agendamentos/${ATENDIMENTO.id}`, `GET /api/pacientes/${ADULTO.id}`]);
  });
});

describe("salvar meu texto mesmo assim (sessão)", () => {
  const MAIS_NOVA = { ...RASCUNHO, anotacoes_topicos: "Tópicos de outra janela", atualizado_em: "2026-10-06T11:40:00-03:00" };
  const FINALIZADA_EM_OUTRA_JANELA = { ...FINALIZADA, adendos: [], atualizado_em: "2026-10-06T11:45:00-03:00" };

  /** O primeiro PATCH dá 409; a releitura devolve a versão; os seguintes, `depois`. */
  function rotas(versao: typeof RASCUNHO, depois: () => Response) {
    let leituras = 0;
    let tentativas = 0;
    return {
      [`GET ${CAMINHO}`]: () => {
        leituras += 1;
        return respostaJson(200, leituras === 1 ? RASCUNHO : versao);
      },
      [`PATCH ${CAMINHO}`]: () => {
        tentativas += 1;
        return tentativas === 1 ? respostaJson(409, { detalhe: "Esta sessão foi alterada por outra pessoa." }) : depois();
      },
    };
  }

  async function salvarMesmoAssim() {
    digitar("Registro de evolução", `Evolução ${MARCADOR}`);
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    fireEvent.click(await screen.findByRole("button", { name: "Salvar meu texto mesmo assim" }));
    const confirmacao = screen.getByRole("dialog", { name: "Salvar meu texto mesmo assim" });
    expect(within(confirmacao).getByText(CONFIRMA_SALVAR_MESMO_ASSIM)).toBeTruthy();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Salvar meu texto" }));
  }

  it("salva o texto da tela com o atualizado_em da versão mais nova", async () => {
    const api = await abrirSessao(
      RASCUNHO,
      rotas(MAIS_NOVA, () =>
        respostaJson(200, { ...MAIS_NOVA, anotacoes_topicos: `Tópicos ${MARCADOR}`, registro_evolucao: `Evolução ${MARCADOR}`, atualizado_em: "2026-10-06T11:50:00-03:00" }),
      ),
    );
    await salvarMesmoAssim();

    expect(await screen.findByText("Rascunho salvo.")).toBeTruthy();
    const patches = api.mock.calls.filter(([url, init]) => String(url).endsWith(CAMINHO) && init?.method === "PATCH");
    expect(patches).toHaveLength(2);
    expect(JSON.parse(String(patches[1][1]?.body))).toEqual({
      anotacoes_topicos: `Tópicos ${MARCADOR}`,
      registro_evolucao: `Evolução ${MARCADOR}`,
      atualizado_em: MAIS_NOVA.atualizado_em,
    });
    expect(chamadas(api).filter((c) => c === `GET ${CAMINHO}`)).toHaveLength(2);
    await waitFor(() => expect(screen.queryByText(AVISO_VERSAO_MAIS_NOVA)).toBeNull());
    expect(campo("Registro de evolução").value).toBe(`Evolução ${MARCADOR}`);
  });

  it("se a outra janela finalizou a sessão, continua recusado, mostra o detalhe e não relê de novo", async () => {
    const detalhe = "Sessão finalizada não pode ser alterada. Use um adendo.";
    const api = await abrirSessao(RASCUNHO, rotas(FINALIZADA_EM_OUTRA_JANELA, () => respostaJson(409, { detalhe })));
    await salvarMesmoAssim();

    expect(await screen.findByText(detalhe)).toBeTruthy();
    expect(chamadas(api).filter((c) => c === `PATCH ${CAMINHO}`)).toHaveLength(2);
    expect(chamadas(api).filter((c) => c === `GET ${CAMINHO}`)).toHaveLength(2);
    // O texto continua na tela, e ainda dá para carregar a versão salva
    expect(campo("Registro de evolução").value).toBe(`Evolução ${MARCADOR}`);
    // Enquanto o diálogo fecha, o resto da tela fica oculto para leitores de tela.
    await waitFor(() => expect(screen.getByRole("button", { name: "Carregar a versão salva" })).toBeTruthy());
  });
});
