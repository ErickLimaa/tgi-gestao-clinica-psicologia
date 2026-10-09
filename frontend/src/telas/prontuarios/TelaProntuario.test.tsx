import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import {
  campo,
  chamadas,
  corpoEnviado,
  digitar,
  escolherOpcao,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { ENCERRADO, MARCADOR, PRONTUARIO } from "../../testes/clinico";
import { ADULTO, COM_NOME_SOCIAL } from "../../testes/pacientes";
import { AVISO_VERSAO_MAIS_NOVA, CONFIRMA_CARREGAR_VERSAO, CONFIRMA_SALVAR_MESMO_ASSIM } from "./AvisoVersaoMaisNova";
import { SEM_PRONTUARIO } from "./TelaProntuario";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "./TelaProntuario";
import "./TelaListaProntuarios";
import "./TelaSessao";

const LEITURA = `GET /api/pacientes/${ADULTO.id}/prontuario`;
const DO_PRONTUARIO = `/api/prontuarios/${PRONTUARIO.id}`;
const RESUMO = {
  id: PRONTUARIO.id,
  paciente_id: ADULTO.id,
  paciente_nome: ADULTO.nome_completo,
  paciente_nome_social: null,
  situacao: "em_acompanhamento",
  data_abertura: "2026-09-01",
};

type Rotas = Parameters<typeof simularApiLogado>[1];

async function abrirProntuario(prontuario = PRONTUARIO, rotas: Rotas = {}) {
  const api = simularApiLogado(PSICOLOGA, {
    [LEITURA]: respostaJson(200, prontuario),
    [`GET /api/pacientes/${ADULTO.id}`]: respostaJson(200, ADULTO),
    ...rotas,
  });
  renderizarAppComEndereco(`/pacientes/${ADULTO.id}/prontuario`);
  await screen.findByRole("heading", { name: "Maria Souza" });
  return api;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-06T15:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("prontuário do paciente", () => {
  it("abre com uma leitura só e mostra situação, abertura, textos e sessões", async () => {
    const api = await abrirProntuario();

    expect(chamadas(api).filter((c) => c === LEITURA)).toHaveLength(1);
    expect(screen.getByText("Em acompanhamento")).toBeTruthy();
    expect(screen.getByText("Aberto em 01/09/2026")).toBeTruthy();
    expect(campo("Demanda inicial").value).toBe(`Demanda ${MARCADOR}`);
    const sessoes = screen.getByRole("table", { name: "Sessões" });
    expect(within(sessoes).getByText("06/10/2026 10:00")).toBeTruthy();
    expect(within(sessoes).getByText("Rascunho")).toBeTruthy();
  });

  it("editar envia o atualizado_em lido e usa a resposta, sem ler de novo", async () => {
    const salvo = { ...PRONTUARIO, objetivos_trabalho: "Novo objetivo", atualizado_em: "2026-10-06T12:00:00-03:00" };
    const api = await abrirProntuario(PRONTUARIO, { [`PATCH ${DO_PRONTUARIO}`]: respostaJson(200, salvo) });
    digitar("Objetivos do trabalho", "Novo objetivo");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Prontuário salvo.")).toBeTruthy();
    expect(corpoEnviado(api, `PATCH ${DO_PRONTUARIO}`)).toEqual({
      demanda_inicial: `Demanda ${MARCADOR}`,
      objetivos_trabalho: "Novo objetivo",
      atualizado_em: PRONTUARIO.atualizado_em,
    });
    expect(chamadas(api).filter((c) => c === LEITURA)).toHaveLength(1);
  });

  it("409 com versão mais nova mantém o texto digitado e avisa", async () => {
    let leituras = 0;
    const alterado = { ...PRONTUARIO, objetivos_trabalho: "De outra janela", atualizado_em: "2026-10-06T12:00:00-03:00" };
    await abrirProntuario(PRONTUARIO, {
      [LEITURA]: () => {
        leituras += 1;
        return respostaJson(200, leituras === 1 ? PRONTUARIO : alterado);
      },
      [`PATCH ${DO_PRONTUARIO}`]: respostaJson(409, { detalhe: "Este prontuário foi alterado por outra pessoa." }),
    });
    digitar("Objetivos do trabalho", `Meu texto ${MARCADOR}`);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText(AVISO_VERSAO_MAIS_NOVA)).toBeTruthy();
    // O texto digitado fica, e a versão salva não entra sozinha
    expect(campo("Objetivos do trabalho").value).toBe(`Meu texto ${MARCADOR}`);
    expect(screen.queryByText("Este prontuário foi alterado por outra pessoa.")).toBeNull();
    expect(screen.getByRole("button", { name: "Carregar a versão salva" })).toBeTruthy();
  });

  it("carregar a versão salva pede confirmação; cancelar mantém o texto, confirmar substitui", async () => {
    let leituras = 0;
    const alterado = { ...PRONTUARIO, objetivos_trabalho: "De outra janela", atualizado_em: "2026-10-06T12:00:00-03:00" };
    await abrirProntuario(PRONTUARIO, {
      [LEITURA]: () => {
        leituras += 1;
        return respostaJson(200, leituras === 1 ? PRONTUARIO : alterado);
      },
      [`PATCH ${DO_PRONTUARIO}`]: respostaJson(409, { detalhe: "Este prontuário foi alterado por outra pessoa." }),
    });
    digitar("Objetivos do trabalho", "Meu texto");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Carregar a versão salva" }));

    const confirmacao = screen.getByRole("dialog", { name: "Carregar a versão salva" });
    expect(within(confirmacao).getByText(CONFIRMA_CARREGAR_VERSAO)).toBeTruthy();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Carregar a versão salva" })).toBeNull());
    expect(campo("Objetivos do trabalho").value).toBe("Meu texto");
    expect(screen.getByText(AVISO_VERSAO_MAIS_NOVA)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Carregar a versão salva" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Carregar a versão salva" })).getByRole("button", {
        name: "Carregar e descartar meu texto",
      }),
    );
    await waitFor(() => expect(campo("Objetivos do trabalho").value).toBe("De outra janela"));
    expect(screen.queryByText(AVISO_VERSAO_MAIS_NOVA)).toBeNull();
    // Com a versão salva carregada, não há mais texto pendente
    expect((screen.getByRole("button", { name: "Salvar" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("409 sem versão mais nova só mostra o detalhe", async () => {
    await abrirProntuario(PRONTUARIO, {
      [`PATCH ${DO_PRONTUARIO}`]: respostaJson(409, { detalhe: "Este prontuário está encerrado. Reabra o prontuário para alterá-lo." }),
    });
    digitar("Objetivos do trabalho", "Meu texto");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Este prontuário está encerrado. Reabra o prontuário para alterá-lo.")).toBeTruthy();
    expect(screen.queryByText(AVISO_VERSAO_MAIS_NOVA)).toBeNull();
    expect(campo("Objetivos do trabalho").value).toBe("Meu texto");
  });

  it("encerrado não permite editar e mostra o histórico de encerramentos", async () => {
    await abrirProntuario(ENCERRADO);

    expect(screen.getByText("Encerrado")).toBeTruthy();
    expect(campo("Demanda inicial").readOnly).toBe(true);
    expect(campo("Objetivos do trabalho").readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
    expect(screen.getByRole("list", { name: "Encerramentos" }).textContent).toContain("05/10/2026: Alta");
    expect(screen.getByText("Objetivos alcançados.")).toBeTruthy();
  });

  it("encerrar envia motivo, data e observações", async () => {
    const api = await abrirProntuario(PRONTUARIO, { [`POST ${DO_PRONTUARIO}/encerrar`]: respostaJson(200, ENCERRADO) });
    fireEvent.click(screen.getByRole("button", { name: "Encerrar prontuário" }));
    const dialogo = screen.getByRole("dialog", { name: "Encerrar prontuário" });
    escolherOpcao("Motivo", "Alta", dialogo);
    digitar("Observações", "Objetivos alcançados.", dialogo);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Encerrar prontuário" }));

    expect(await screen.findByText("Prontuário encerrado.")).toBeTruthy();
    expect(corpoEnviado(api, `POST ${DO_PRONTUARIO}/encerrar`)).toEqual({
      motivo: "alta",
      data_encerramento: "2026-10-06",
      observacoes: "Objetivos alcançados.",
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Reabrir" })).toBeTruthy());
  });

  it("encerrar sem motivo não envia", async () => {
    const api = await abrirProntuario();
    fireEvent.click(screen.getByRole("button", { name: "Encerrar prontuário" }));
    const dialogo = screen.getByRole("dialog", { name: "Encerrar prontuário" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Encerrar prontuário" }));

    expect(await within(dialogo).findByText("Escolha o motivo.")).toBeTruthy();
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("409 de rascunho pendente mostra o detalhe (V5)", async () => {
    const detalhe = "Este prontuário tem sessão em rascunho. Finalize ou exclua o rascunho antes de encerrar.";
    await abrirProntuario(PRONTUARIO, { [`POST ${DO_PRONTUARIO}/encerrar`]: respostaJson(409, { detalhe }) });
    fireEvent.click(screen.getByRole("button", { name: "Encerrar prontuário" }));
    const dialogo = screen.getByRole("dialog", { name: "Encerrar prontuário" });
    escolherOpcao("Motivo", "Alta", dialogo);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Encerrar prontuário" }));

    expect(await within(dialogo).findByText(detalhe)).toBeTruthy();
  });

  it("com texto não salvo, o encerramento espera o salvamento", async () => {
    await abrirProntuario();
    digitar("Objetivos do trabalho", "Rascunho de objetivo");
    // DF8-6: o encerramento fica no fim da tela, fora do topo
    const regiao = screen.getByRole("region", { name: "Encerrar prontuário" });
    expect((within(regiao).getByRole("button", { name: "Encerrar prontuário" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Encerrar" })).toBeNull();
    expect(screen.getByText("Salve as alterações antes de encerrar.")).toBeTruthy();
  });

  it("reabrir chama a rota", async () => {
    const api = await abrirProntuario(ENCERRADO, { [`POST ${DO_PRONTUARIO}/reabrir`]: respostaJson(200, PRONTUARIO) });
    fireEvent.click(screen.getByRole("button", { name: "Reabrir" }));

    expect(await screen.findByText("Prontuário reaberto.")).toBeTruthy();
    expect(chamadas(api)).toContain(`POST ${DO_PRONTUARIO}/reabrir`);
    expect(campo("Demanda inicial").readOnly).toBe(false);
  });

  it("paciente sem prontuário mostra a mensagem", async () => {
    simularApiLogado(PSICOLOGA, {
      [LEITURA]: respostaJson(404, { detalhe: "Este paciente ainda não tem prontuário." }),
      [`GET /api/pacientes/${ADULTO.id}`]: respostaJson(200, ADULTO),
    });
    renderizarAppComEndereco(`/pacientes/${ADULTO.id}/prontuario`);
    expect(await screen.findByText(SEM_PRONTUARIO)).toBeTruthy();
  });

  it("403 mostra o detalhe do backend, também para a secretária pelo endereço direto", async () => {
    const detalhe = "Só o psicólogo responsável pelo prontuário tem acesso ao conteúdo clínico.";
    simularApiLogado(SECRETARIA, { [LEITURA]: respostaJson(403, { detalhe }) });
    renderizarAppComEndereco(`/pacientes/${ADULTO.id}/prontuario`);
    expect(await screen.findByText(detalhe)).toBeTruthy();
  });
});

describe("lista de prontuários", () => {
  it("mostra os prontuários do psicólogo, com nome social em destaque e filtro de situação", async () => {
    const api = simularApiLogado(PSICOLOGA, {
      "GET /api/prontuarios": respostaJson(200, [
        RESUMO,
        { ...RESUMO, id: "x", paciente_id: COM_NOME_SOCIAL.id, paciente_nome: "Alexandre Lima", paciente_nome_social: "Alex Lima", situacao: "encerrado" },
      ]),
    });
    renderizarAppComEndereco("/prontuarios");

    const tabela = await screen.findByRole("table", { name: "Prontuários" });
    expect(within(tabela).getByText("Maria Souza")).toBeTruthy();
    expect(within(tabela).queryByText("Alex Lima")).toBeNull();

    escolherOpcao("Situação", "Encerrados");
    expect(await within(tabela).findByText("Alex Lima")).toBeTruthy();
    expect(within(tabela).getByText("Alexandre Lima")).toBeTruthy();
    expect(within(tabela).queryByText("Maria Souza")).toBeNull();
    // Filtro na própria tela: uma leitura só, sem auditoria
    expect(chamadas(api).filter((c) => c === "GET /api/prontuarios")).toHaveLength(1);
  });

  it("clicar abre o prontuário do paciente", async () => {
    simularApiLogado(PSICOLOGA, {
      "GET /api/prontuarios": respostaJson(200, [RESUMO]),
      [LEITURA]: respostaJson(200, PRONTUARIO),
      [`GET /api/pacientes/${ADULTO.id}`]: respostaJson(200, ADULTO),
    });
    renderizarAppComEndereco("/prontuarios");
    fireEvent.click(within(await screen.findByRole("table", { name: "Prontuários" })).getByText("Maria Souza"));

    await waitFor(() => expect(screen.getByTestId("endereco").textContent).toBe(`/pacientes/${ADULTO.id}/prontuario`));
  });

  it("o menu Prontuários não aparece para a secretária", async () => {
    simularApiLogado(SECRETARIA, {});
    renderizarAppComEndereco("/agenda-inexistente");
    const menus = await screen.findAllByRole("navigation", { name: "Menu principal" });
    expect(within(menus[0]).queryByRole("link", { name: "Prontuários" })).toBeNull();
  });
});

describe("salvar meu texto mesmo assim (prontuário)", () => {
  const ALTERADO = { ...PRONTUARIO, objetivos_trabalho: "De outra janela", atualizado_em: "2026-10-06T12:00:00-03:00" };

  async function chegarAoAviso() {
    let leituras = 0;
    let tentativas = 0;
    const api = await abrirProntuario(PRONTUARIO, {
      [LEITURA]: () => {
        leituras += 1;
        return respostaJson(200, leituras === 1 ? PRONTUARIO : ALTERADO);
      },
      [`PATCH ${DO_PRONTUARIO}`]: () => {
        tentativas += 1;
        return tentativas === 1
          ? respostaJson(409, { detalhe: "Este prontuário foi alterado por outra pessoa." })
          : respostaJson(200, { ...ALTERADO, objetivos_trabalho: `Meu texto ${MARCADOR}`, atualizado_em: "2026-10-06T12:10:00-03:00" });
      },
    });
    digitar("Objetivos do trabalho", `Meu texto ${MARCADOR}`);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await screen.findByText(AVISO_VERSAO_MAIS_NOVA);
    return api;
  }

  it("pede confirmação e salva com o atualizado_em da versão mais nova, sem 409 nem releitura a mais", async () => {
    const api = await chegarAoAviso();
    fireEvent.click(screen.getByRole("button", { name: "Salvar meu texto mesmo assim" }));

    const confirmacao = screen.getByRole("dialog", { name: "Salvar meu texto mesmo assim" });
    expect(within(confirmacao).getByText(CONFIRMA_SALVAR_MESMO_ASSIM)).toBeTruthy();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Salvar meu texto" }));

    expect(await screen.findByText("Prontuário salvo.")).toBeTruthy();
    const patches = api.mock.calls.filter(([url, init]) => String(url).endsWith(DO_PRONTUARIO) && init?.method === "PATCH");
    expect(patches).toHaveLength(2);
    expect(JSON.parse(String(patches[1][1]?.body))).toEqual({
      demanda_inicial: `Demanda ${MARCADOR}`,
      objetivos_trabalho: `Meu texto ${MARCADOR}`,
      atualizado_em: ALTERADO.atualizado_em,
    });
    // Uma leitura ao abrir e uma na releitura do 409, nenhuma a mais
    expect(chamadas(api).filter((c) => c === LEITURA)).toHaveLength(2);
    expect(campo("Objetivos do trabalho").value).toBe(`Meu texto ${MARCADOR}`);
    await waitFor(() => expect(screen.queryByText(AVISO_VERSAO_MAIS_NOVA)).toBeNull());
  });

  it("cancelar a confirmação não salva e mantém o aviso", async () => {
    const api = await chegarAoAviso();
    fireEvent.click(screen.getByRole("button", { name: "Salvar meu texto mesmo assim" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Salvar meu texto mesmo assim" })).getByRole("button", { name: "Cancelar" }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Salvar meu texto mesmo assim" })).toBeNull());
    expect(chamadas(api).filter((c) => c === `PATCH ${DO_PRONTUARIO}`)).toHaveLength(1);
    expect(screen.getByText(AVISO_VERSAO_MAIS_NOVA)).toBeTruthy();
    expect(campo("Objetivos do trabalho").value).toBe(`Meu texto ${MARCADOR}`);
  });
});
