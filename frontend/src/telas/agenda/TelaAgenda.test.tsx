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
    expect(screen.getByText("5 – 11 de out. de 2026")).toBeTruthy();
  });

  it("o evento mostra o nome social em destaque, o horário da clínica e o status no rótulo", async () => {
    abrirAgenda(SECRETARIA, [agendamento({ paciente_nome_social: "Alex Lima", paciente_nome_completo: "Alexandre Lima" })]);

    const item = await evento(/^Alex Lima, 07\/10\/2026 14:00 às 15:00, Presencial, Agendado$/);
    const textos = Array.from(item.querySelectorAll(".MuiTypography-root")).map((elemento) => elemento.textContent);
    expect(textos).toEqual(["Alex Lima", "Alexandre Lima"]);
    expect(item.textContent).toContain("14:00");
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

    fireEvent.click(screen.getByTitle("Próximo Semana"));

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

  it("o psicólogo vê a própria agenda, sem o seletor de psicólogo", async () => {
    const api = abrirAgenda(PSICOLOGA, [agendamento()]);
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
    fireEvent.click(within(screen.getByRole("dialog", { name: "Agendamento" })).getByRole("button", { name: "Cancelar pelo profissional" }));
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
