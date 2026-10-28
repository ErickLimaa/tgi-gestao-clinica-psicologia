import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import type { AgendamentoListado, Usuario } from "../../api/tipos";
import {
  escolherOpcao,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { AGORA_AGENDA, agendamento, GRADE, PSICOLOGO_BRUNO } from "../../testes/agenda";
import { AVISO_GOOGLE } from "./resultado";
import { AVISO_SEM_GRADE } from "./TelaAgenda";

// A tela é carregada sob demanda (DF3-5). Importá-la aqui faz o Vitest
// prepará-la antes dos testes, e o import() da rota fica imediato.
import "./TelaAgenda";

const PSICOLOGOS = [
  { id: PSICOLOGA.id, nome: PSICOLOGA.nome },
  PSICOLOGO_BRUNO,
];

const CANCELADO = agendamento({
  id: "cccccccc-0000-0000-0000-000000000009",
  inicio: "2026-10-08T09:00:00-03:00",
  fim: "2026-10-08T10:00:00-03:00",
  status: "cancelado",
  origem_cancelamento: "profissional",
  paciente_nome_completo: "Carlos Cancelado",
});

type Rotas = Parameters<typeof simularApiLogado>[1];

function abrirAgenda(usuario: Usuario, lista: AgendamentoListado[], extra: Rotas = {}) {
  const api = simularApiLogado(usuario, {
    "GET /api/usuarios/psicologos": respostaJson(200, PSICOLOGOS),
    [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, GRADE),
    [`GET /api/usuarios/${PSICOLOGO_BRUNO.id}/horarios`]: respostaJson(200, GRADE),
    "GET /api/agendamentos": respostaJson(200, lista),
    ...extra,
  });
  renderizarAppComEndereco("/agenda");
  return api;
}

type Busca = Record<string, string> & { sinal: AbortSignal };

/** Parâmetros de cada busca de agendamentos, na ordem. */
function buscas(api: ReturnType<typeof simularApiLogado>): Busca[] {
  return api.mock.calls
    .map(([endereco, init]) => ({ url: new URL(String(endereco)), init }))
    .filter(({ url }) => url.pathname === "/api/agendamentos")
    .map(({ url, init }) => ({ ...Object.fromEntries(url.searchParams), sinal: init?.signal as AbortSignal }) as Busca);
}

/**
 * Evento do calendário pelo rótulo acessível. Busca por seletor, e não por
 * papel: a árvore de acessibilidade do calendário inteiro é lenta no jsdom.
 */
function eventos(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".fc-event[aria-label]"));
}

async function evento(rotulo: RegExp): Promise<HTMLElement> {
  return waitFor(() => {
    const achado = eventos().find((item) => rotulo.test(item.getAttribute("aria-label") ?? ""));
    if (!achado) {
      throw new Error(`Evento não encontrado: ${rotulo}`);
    }
    return achado;
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_AGENDA);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("calendário da agenda", () => {
  it("busca a semana visível do primeiro psicólogo, no fuso da clínica", async () => {
    const api = abrirAgenda(SECRETARIA, [agendamento()]);

    await evento(/Maria Souza/);
    expect(buscas(api)[0]).toMatchObject({
      psicologo_id: PSICOLOGA.id,
      de: "2026-10-05T00:00:00-03:00",
      ate: "2026-10-12T00:00:00-03:00",
    });
    // Sábado e domingo sem grade ficam ocultos (DF3.1-2), e o título acompanha.
    expect(screen.getByRole("heading", { name: "5 a 9 de outubro de 2026" })).toBeTruthy();
  });

  it("o evento mostra o nome social em destaque, o horário da clínica e o status no rótulo", async () => {
    abrirAgenda(SECRETARIA, [agendamento({ paciente_nome_social: "Alex Lima", paciente_nome_completo: "Alexandre Lima" })]);

    const item = await evento(/^Alex Lima, 07\/10\/2026 14:00 às 15:00, Presencial, Agendado$/);
    const linhas = Array.from(item.querySelectorAll(".MuiTypography-root"));
    // Nome social em negrito, na primeira linha; o horário da clínica na segunda.
    expect(linhas[0].textContent).toBe("Alex Lima");
    expect(getComputedStyle(linhas[0]).fontWeight).toBe("700");
    expect(item.textContent).toContain("14:00 – 15:00");
    expect(item.textContent).not.toContain("Alexandre Lima");
  });

  it("trocar de psicólogo refaz a busca e cancela a anterior", async () => {
    const api = abrirAgenda(SECRETARIA, [agendamento()]);
    await evento(/Maria Souza/);

    escolherOpcao("Psicólogo", PSICOLOGO_BRUNO.nome);

    await waitFor(() => expect(buscas(api).at(-1)?.psicologo_id).toBe(PSICOLOGO_BRUNO.id));
    const anteriores = buscas(api).filter((busca) => busca.psicologo_id === PSICOLOGA.id);
    expect(anteriores.length).toBeGreaterThan(0);
    expect(anteriores.every((busca) => busca.sinal.aborted)).toBe(true);
    expect(screen.getByTestId("endereco").textContent).toBe("/agenda");
  });

  it("mudar de período refaz a busca com o novo intervalo", async () => {
    const api = abrirAgenda(SECRETARIA, [agendamento()]);
    await evento(/Maria Souza/);

    fireEvent.click(screen.getByRole("button", { name: "Próximo período" }));

    await waitFor(() =>
      expect(buscas(api).at(-1)).toMatchObject({ de: "2026-10-12T00:00:00-03:00", ate: "2026-10-19T00:00:00-03:00" }),
    );
    expect(buscas(api).at(-2)?.sinal.aborted).toBe(true);
  });

  it("cancelados ficam escondidos e aparecem pela caixa", async () => {
    abrirAgenda(SECRETARIA, [agendamento(), CANCELADO]);
    await evento(/Maria Souza/);
    expect(eventos().map((item) => item.getAttribute("aria-label"))).toHaveLength(1);

    fireEvent.click(screen.getByLabelText("Mostrar cancelados"));

    expect(await evento(/Carlos Cancelado.*Cancelado pelo profissional/)).toBeTruthy();
  });

  it("o psicólogo sem acesso administrativo vê a própria agenda, sem o seletor de psicólogo", async () => {
    // Estado anterior à migração 003; a tela continua lendo a flag.
    const api = abrirAgenda({ ...PSICOLOGA, acesso_administrativo: false }, [agendamento()]);
    await evento(/Maria Souza/);

    expect(screen.queryByRole("combobox", { name: /Psicólogo/ })).toBeNull();
    expect(buscas(api)[0].psicologo_id).toBe(PSICOLOGA.id);
    expect(api.mock.calls.some(([endereco]) => String(endereco).includes("/api/usuarios/psicologos"))).toBe(false);
  });

  it("o psicólogo com acesso administrativo vê o seletor, começando na própria agenda (DF3-9)", async () => {
    const api = abrirAgenda({ ...PSICOLOGA, acesso_administrativo: true }, [agendamento()]);
    await evento(/Maria Souza/);

    expect(screen.getByRole("combobox", { name: /Psicólogo/ }).textContent).toContain(PSICOLOGA.nome);
    expect(buscas(api)[0].psicologo_id).toBe(PSICOLOGA.id);
  });

  it("sem grade cadastrada, mostra o aviso", async () => {
    abrirAgenda(SECRETARIA, [], { [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, []) });
    expect(await screen.findByText(AVISO_SEM_GRADE)).toBeTruthy();
  });

  it("clicar no evento abre o detalhe", async () => {
    abrirAgenda(SECRETARIA, [agendamento()]);
    fireEvent.click(await evento(/Maria Souza/));

    const detalhe = screen.getByRole("dialog", { name: "Agendamento" });
    expect(within(detalhe).getByText("Maria Souza")).toBeTruthy();
    expect(within(detalhe).getByText(PSICOLOGA.nome)).toBeTruthy();
    expect(within(detalhe).getByRole("button", { name: "Confirmar" })).toBeTruthy();
  });

  it("depois de uma operação, recarrega o período", async () => {
    const api = abrirAgenda(SECRETARIA, [agendamento()], {
      [`POST /api/agendamentos/${agendamento().id}/confirmar`]: respostaJson(200, { ...agendamento(), status: "confirmado" }),
    });
    fireEvent.click(await evento(/Maria Souza/));
    const antes = buscas(api).length;
    fireEvent.click(within(screen.getByRole("dialog", { name: "Agendamento" })).getByRole("button", { name: "Confirmar" }));

    expect(await screen.findByText("Agendamento confirmado.")).toBeTruthy();
    await waitFor(() => expect(buscas(api).length).toBe(antes + 1));
    await evento(/Maria Souza/);
  });
});

describe("aviso do Google Calendar", () => {
  async function cancelarComGoogle(google: object) {
    const item = agendamento();
    abrirAgenda(SECRETARIA, [item], {
      [`POST /api/agendamentos/${item.id}/cancelar`]: respostaJson(200, {
        ...item, status: "cancelado", origem_cancelamento: "profissional", google,
      }),
    });
    fireEvent.click(await evento(/Maria Souza/));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Agendamento" })).getByRole("button", { name: "Mais ações" }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Cancelar pelo profissional" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Cancelar pelo profissional" })).getByRole("button", { name: "Cancelar agendamento" }),
    );
    expect(await screen.findByText("Agendamento cancelado pelo profissional.")).toBeTruthy();
  }

  it("falha de envio mostra o aviso, sem bloquear", async () => {
    await cancelarComGoogle({ situacao: "falhou", motivo: "O Google não respondeu." });
    expect(screen.getByText(AVISO_GOOGLE)).toBeTruthy();
  });

  it("sem integração, nada aparece", async () => {
    await cancelarComGoogle({ situacao: "sem_integracao", motivo: "Sem integração." });
    expect(screen.queryByText(AVISO_GOOGLE)).toBeNull();
  });

  it("sincronizado, nada aparece", async () => {
    await cancelarComGoogle({ situacao: "sincronizado" });
    expect(screen.queryByText(AVISO_GOOGLE)).toBeNull();
  });
});

describe("visual da agenda (DF3.1-1 e DF3.1-2)", () => {
  const colunas = () =>
    Array.from(document.querySelectorAll(".fc-col-header-cell")).map((celula) => celula.textContent);

  it("o título fica por extenso na semana, no dia e no mês", async () => {
    abrirAgenda(SECRETARIA, [agendamento()]);
    expect(await screen.findByRole("heading", { name: "5 a 9 de outubro de 2026" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Dia" }));
    expect(await screen.findByRole("heading", { name: "Terça-feira, 6 de outubro de 2026" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Mês" }));
    expect(await screen.findByRole("heading", { name: "Outubro de 2026" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mês" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("as colunas mostram o dia abreviado e o número, sem os dias sem grade", async () => {
    abrirAgenda(SECRETARIA, [agendamento()]);
    await evento(/Maria Souza/);
    expect(colunas()).toEqual(["seg5", "ter6", "qua7", "qui8", "sex9"]);
    expect(document.querySelector(".fc-day-today")).not.toBeNull();
  });

  it("um dia sem grade com agendamento no período aparece", async () => {
    const noSabado = agendamento({
      id: "cccccccc-0000-0000-0000-000000000010",
      inicio: "2026-10-10T09:00:00-03:00",
      fim: "2026-10-10T10:00:00-03:00",
      paciente_nome_completo: "Sara Sábado",
    });
    abrirAgenda(SECRETARIA, [agendamento(), noSabado]);
    await evento(/Sara Sábado/);
    expect(colunas()).toEqual(["seg5", "ter6", "qua7", "qui8", "sex9", "sáb10"]);
  });

  it("sem grade nenhuma, todos os dias aparecem", async () => {
    abrirAgenda(SECRETARIA, [agendamento()], { [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, []) });
    await screen.findByText(AVISO_SEM_GRADE);
    await evento(/Maria Souza/);
    expect(colunas()).toHaveLength(7);
    expect(screen.getByRole("heading", { name: "5 a 11 de outubro de 2026" })).toBeTruthy();
  });

  it("a terceira linha, com o status, só aparece em eventos de uma hora ou mais", async () => {
    const curto = agendamento({
      id: "cccccccc-0000-0000-0000-000000000011",
      inicio: "2026-10-08T09:00:00-03:00",
      fim: "2026-10-08T09:30:00-03:00",
      paciente_nome_completo: "Caio Curto",
    });
    abrirAgenda(SECRETARIA, [agendamento(), curto]);

    const longo = await evento(/^Maria Souza/);
    const meiaHora = await evento(/^Caio Curto/);
    expect(longo.textContent).toContain("Agendado");
    expect(meiaHora.textContent).toContain("09:00 – 09:30");
    expect(meiaHora.textContent).not.toContain("Agendado");
    // O rótulo acessível continua com o status, mesmo sem a terceira linha.
    expect(meiaHora.getAttribute("aria-label")).toMatch(/Agendado$/);
  });

  it("a legenda mostra os status e diz quando os cancelados estão ocultos", async () => {
    abrirAgenda(SECRETARIA, [agendamento()]);
    const legenda = await screen.findByRole("list", { name: "Legenda dos status" });
    expect(within(legenda).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Agendado", "Confirmado", "Realizado", "Falta", "Cancelado (oculto)",
    ]);

    fireEvent.click(screen.getByLabelText("Mostrar cancelados"));
    expect(within(legenda).getByText("Cancelado")).toBeTruthy();
  });
});

describe("balão dos eventos (DF4-5, item 3)", () => {
  it("mostra nome completo, horário, modalidade e status ao passar o mouse e pelo foco", async () => {
    abrirAgenda(SECRETARIA, [
      agendamento({ paciente_nome_social: "Alex Lima", paciente_nome_completo: "Alexandre Lima", modalidade: "online" }),
    ]);
    const item = await evento(/^Alex Lima/);

    fireEvent.mouseEnter(item);
    const balao = await screen.findByRole("tooltip");
    expect(balao.textContent).toContain("Alex Lima");
    expect(balao.textContent).toContain("Alexandre Lima");
    expect(balao.textContent).toContain("07/10/2026 14:00 às 15:00");
    expect(balao.textContent).toContain("Online · Agendado");
    fireEvent.mouseLeave(item);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());

    // Pelo teclado: o evento recebe o foco, e o balão abre
    fireEvent.focus(item);
    expect(await screen.findByRole("tooltip")).toBeTruthy();
    fireEvent.blur(item);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  });
});
