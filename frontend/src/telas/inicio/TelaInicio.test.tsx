import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import {
  chamadas,
  corpoEnviado,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { agendamento, AGORA_AGENDA, PSICOLOGO_BRUNO } from "../../testes/agenda";

// A tela é carregada sob demanda (DF3-5). Importá-la aqui faz o Vitest
// prepará-la antes dos testes, e o import() da rota fica imediato.
import "./TelaInicio";

// Hoje: terça, 06/10/2026, ao meio-dia na clínica.
const HOJE = agendamento({
  id: "cccccccc-0000-0000-0000-000000000021",
  inicio: "2026-10-06T14:00:00-03:00",
  fim: "2026-10-06T15:00:00-03:00",
  paciente_nome_social: "Alex Lima",
  paciente_nome_completo: "Alexandre Lima",
});
const CANCELADO_HOJE = agendamento({
  id: "cccccccc-0000-0000-0000-000000000022",
  inicio: "2026-10-06T16:00:00-03:00",
  fim: "2026-10-06T17:00:00-03:00",
  status: "cancelado",
  origem_cancelamento: "paciente",
  paciente_nome_completo: "Carlos Cancelado",
});
const SEM_SESSAO = agendamento({
  id: "cccccccc-0000-0000-0000-000000000023",
  inicio: "2026-10-05T09:00:00-03:00",
  fim: "2026-10-05T10:00:00-03:00",
  status: "realizado",
  paciente_nome_completo: "Rita Realizada",
});

/** Responde aos atendimentos de hoje e aos realizados sem sessão pela consulta. */
function agendamentos(url: URL) {
  if (url.searchParams.get("sem_sessao") === "true") {
    return respostaJson(200, [SEM_SESSAO]);
  }
  const doBruno = {
    ...HOJE,
    id: "cccccccc-0000-0000-0000-000000000024",
    psicologo_id: PSICOLOGO_BRUNO.id,
    paciente_nome_social: null,
    paciente_nome_completo: "Bia do Bruno",
  };
  // Como o backend: com psicologo_id, só os daquele psicólogo.
  const psicologo = url.searchParams.get("psicologo_id");
  const todos = [HOJE, doBruno, CANCELADO_HOJE];
  return respostaJson(200, psicologo ? todos.filter((item) => item.psicologo_id === psicologo) : todos);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_AGENDA);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("tela inicial com o resumo do dia (DF4-5, item 4)", () => {
  it("o psicólogo vê os próprios atendimentos de hoje e os realizados sem sessão", async () => {
    const api = simularApiLogado(PSICOLOGA, { "GET /api/agendamentos": agendamentos });
    renderizarAppComEndereco("/");

    const hoje = await screen.findByRole("table", { name: "Atendimentos de hoje" });
    expect(within(hoje).getByText("14:00 às 15:00")).toBeTruthy();
    expect(within(hoje).getByText("Alex Lima")).toBeTruthy();
    expect(within(hoje).getByText("Agendado")).toBeTruthy();
    // Cancelado não ocupa o dia; e, sendo psicólogo, não há coluna de psicólogo
    expect(within(hoje).queryByText("Carlos Cancelado")).toBeNull();
    expect(within(hoje).queryByText("Psicólogo")).toBeNull();

    const pedidos = chamadas(api).filter((c) => c.startsWith("GET /api/agendamentos"));
    const doDia = new URL(`http://x${pedidos.find((c) => !c.includes("sem_sessao"))?.slice(4)}`).searchParams;
    expect(doDia.get("psicologo_id")).toBe(PSICOLOGA.id);
    expect(doDia.get("de")).toBe("2026-10-06T00:00:00-03:00");
    expect(doDia.get("ate")).toBe("2026-10-07T00:00:00-03:00");

    const semSessao = await screen.findByRole("table", { name: "Atendimentos realizados sem sessão registrada" });
    expect(within(semSessao).getByText("Rita Realizada")).toBeTruthy();
    expect(pedidos).toContain("GET /api/agendamentos?status=realizado&sem_sessao=true");
  });

  it("o atalho Registrar sessão cria a sessão e abre a página dela", async () => {
    const api = simularApiLogado(PSICOLOGA, {
      "GET /api/agendamentos": agendamentos,
      "POST /api/sessoes": respostaJson(201, { id: "99999999-0000-0000-0000-000000000031" }),
      "GET /api/sessoes/99999999-0000-0000-0000-000000000031": respostaJson(403, { detalhe: "Só no teste." }),
    });
    renderizarAppComEndereco("/");
    const semSessao = await screen.findByRole("table", { name: "Atendimentos realizados sem sessão registrada" });
    fireEvent.click(within(semSessao).getByRole("button", { name: "Registrar sessão" }));

    await waitFor(() => expect(screen.getByTestId("endereco").textContent).toBe("/sessoes/99999999-0000-0000-0000-000000000031"));
    expect(corpoEnviado(api, "POST /api/sessoes")).toEqual({ agendamento_id: SEM_SESSAO.id });
  });

  it("a secretária vê os atendimentos de todos os psicólogos, sem a seção de sessões", async () => {
    const api = simularApiLogado(SECRETARIA, {
      "GET /api/agendamentos": agendamentos,
      "GET /api/usuarios/psicologos": respostaJson(200, [{ id: PSICOLOGA.id, nome: PSICOLOGA.nome }, PSICOLOGO_BRUNO]),
    });
    renderizarAppComEndereco("/");

    const hoje = await screen.findByRole("table", { name: "Atendimentos de hoje" });
    expect(within(hoje).getByText("Bia do Bruno")).toBeTruthy();
    await waitFor(() => expect(within(hoje).getByText(PSICOLOGO_BRUNO.nome)).toBeTruthy());
    expect(within(hoje).getByText(PSICOLOGA.nome)).toBeTruthy();
    expect(screen.queryByText("Atendimentos realizados sem sessão registrada")).toBeNull();
    const pedido = chamadas(api).find((c) => c.startsWith("GET /api/agendamentos")) ?? "";
    expect(pedido).not.toContain("psicologo_id");
    expect(pedido).not.toContain("sem_sessao");
  });

  it("sem atendimentos, avisa", async () => {
    simularApiLogado(PSICOLOGA, { "GET /api/agendamentos": respostaJson(200, []) });
    renderizarAppComEndereco("/");
    expect(await screen.findByText("Nenhum atendimento hoje.")).toBeTruthy();
    expect(await screen.findByText("Nenhum atendimento sem sessão.")).toBeTruthy();
  });
});

describe("aviso da grade de horários (F6)", () => {
  it("o psicólogo sem grade vê o aviso com o link para as configurações", async () => {
    simularApiLogado(PSICOLOGA, {
      "GET /api/agendamentos": respostaJson(200, []),
      [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, []),
    });
    renderizarAppComEndereco("/");

    expect(await screen.findByText("Cadastre seus horários de atendimento para usar a agenda.")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Cadastrar horários" }));
    await waitFor(() => expect(screen.getByTestId("endereco").textContent).toBe("/configuracoes"));
  });

  it("com grade cadastrada, o aviso não aparece", async () => {
    simularApiLogado(PSICOLOGA, {
      "GET /api/agendamentos": respostaJson(200, []),
      [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, [
        {
          id: "h1",
          psicologo_id: PSICOLOGA.id,
          dia_semana: 1,
          hora_inicio: "08:00:00",
          hora_fim: "12:00:00",
          criado_em: "2026-10-01T12:00:00-03:00",
          atualizado_em: "2026-10-01T12:00:00-03:00",
        },
      ]),
    });
    renderizarAppComEndereco("/");

    await screen.findByText("Nenhum atendimento hoje.");
    expect(screen.queryByText("Cadastre seus horários de atendimento para usar a agenda.")).toBeNull();
  });

  it("a secretária não consulta a grade nem vê o aviso", async () => {
    const api = simularApiLogado(SECRETARIA, {
      "GET /api/agendamentos": respostaJson(200, []),
      "GET /api/usuarios/psicologos": respostaJson(200, []),
      "GET /api/cobrancas": respostaJson(200, []),
    });
    renderizarAppComEndereco("/");

    await screen.findByText("Nenhum atendimento hoje.");
    expect(chamadas(api).some((c) => c.includes("/horarios"))).toBe(false);
  });
});
