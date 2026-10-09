import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";

import type { AgendamentoListado, Usuario } from "../../api/tipos";
import {
  ADMIN,
  campo,
  chamadas,
  corpoEnviado,
  digitar,
  PSICOLOGA,
  renderizarComRotas,
  respostaJson,
  SECRETARIA,
  simularApi,
} from "../../testes/auxiliares";
import { AGORA_AGENDA, agendamento, PASSADO, sugestao } from "../../testes/agenda";
import { agoraNoRelogio } from "../../utilitarios/relogio";
import { DialogoDetalheAgendamento } from "./DialogoDetalheAgendamento";

const AVISO_DEFINITIVO = "Esta decisão não pode ser alterada depois.";
const SUGESTAO = `GET /api/agendamentos/${PASSADO.id}/sugestao-cobranca`;

function abrir(item: AgendamentoListado, usuario: Usuario, rotas: Parameters<typeof simularApi>[0] = {}) {
  const api = simularApi(rotas);
  const aoConcluir = vi.fn();
  const aoEditar = vi.fn();
  renderizarComRotas(
    "/",
    <Routes>
      <Route path="/sessoes/:id" element={<p>página da sessão</p>} />
      <Route path="/pacientes/:id" element={<p>cadastro do paciente</p>} />
      <Route
        path="*"
        element={
          <DialogoDetalheAgendamento
            agendamento={item}
            usuario={usuario}
            nomeDoPsicologo={PSICOLOGA.nome}
            agora={agoraNoRelogio()}
            aoEditar={aoEditar}
            aoConcluir={aoConcluir}
            aoFechar={() => undefined}
          />
        }
      />
    </Routes>,
  );
  return { api, aoConcluir, aoEditar };
}

function detalhe() {
  return screen.getByRole("dialog", { name: "Agendamento" });
}

function botoes(): string[] {
  return within(detalhe())
    .getAllByRole("button")
    .map((botao) => botao.textContent ?? "")
    .filter((texto) => texto !== "Fechar");
}

/** As ações do "Mais ações" (DF8-3), na ordem do menu. Fecha o menu depois. */
function maisAcoes(): string[] {
  const botao = within(detalhe()).queryByRole("button", { name: "Mais ações" });
  if (!botao) {
    return [];
  }
  fireEvent.click(botao);
  const itens = within(screen.getByRole("menu")).getAllByRole("menuitem").map((item) => item.textContent ?? "");
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  return itens;
}

const NO_MENU = ["Falta", "Cancelar pelo paciente", "Cancelar pelo profissional"];

/** Clica na ação, visível ou no "Mais ações". */
function clicar(nome: string) {
  if (NO_MENU.includes(nome)) {
    fireEvent.click(within(detalhe()).getByRole("button", { name: "Mais ações" }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: nome }));
    return;
  }
  fireEvent.click(within(detalhe()).getByRole("button", { name: nome }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_AGENDA);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("detalhe do agendamento", () => {
  it("mostra paciente, psicólogo, data, horário, modalidade e status", () => {
    abrir(agendamento({ paciente_nome_social: "Alex Lima", paciente_nome_completo: "Alexandre Lima" }), SECRETARIA);
    const texto = detalhe().textContent ?? "";
    expect(texto).toContain("Alex Lima");
    expect(texto).toContain("Alexandre Lima");
    expect(texto).toContain(PSICOLOGA.nome);
    expect(texto).toContain("quarta-feira, 07/10/2026");
    expect(texto).toContain("14:00 às 15:00");
    expect(texto).toContain("Presencial");
    expect(within(detalhe()).getAllByText("Agendado").length).toBeGreaterThan(0);
  });

  it("cancelado mostra a origem e nenhum botão de ação", () => {
    abrir(agendamento({ status: "cancelado", origem_cancelamento: "paciente" }), PSICOLOGA);
    expect(within(detalhe()).getAllByText("Cancelado pelo paciente").length).toBeGreaterThan(0);
    expect(botoes()).toEqual([]);
  });

  it("a secretária não vê Falta, Realizado nem Cancelar pelo paciente", () => {
    abrir(PASSADO, SECRETARIA);
    expect(botoes()).toEqual(["Confirmar", "Editar", "Mais ações"]);
    expect(maisAcoes()).toEqual(["Cancelar pelo profissional"]);
  });

  it("o psicólogo do atendimento vê todas as ações depois do início, Falta e cancelamentos no Mais ações", () => {
    abrir(PASSADO, PSICOLOGA);
    expect(botoes()).toEqual(["Confirmar", "Realizado", "Editar", "Mais ações"]);
    expect(maisAcoes()).toEqual(["Falta", "Cancelar pelo paciente", "Cancelar pelo profissional"]);
  });

  it("antes do início, o psicólogo não tem Realizado nem Falta", () => {
    abrir(agendamento(), PSICOLOGA);
    expect(botoes()).toEqual(["Confirmar", "Editar", "Mais ações"]);
    expect(maisAcoes()).toEqual(["Cancelar pelo paciente", "Cancelar pelo profissional"]);
  });

  it("os cancelamentos aparecem em vermelho, separados da Falta", () => {
    abrir(PASSADO, PSICOLOGA);
    fireEvent.click(within(detalhe()).getByRole("button", { name: "Mais ações" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("separator")).toBeTruthy();
    expect(within(menu).getByRole("menuitem", { name: "Falta" }).className).not.toMatch(/error/);
  });

  it("editar avisa a tela", () => {
    const { aoEditar } = abrir(agendamento(), SECRETARIA);
    clicar("Editar");
    expect(aoEditar).toHaveBeenCalledOnce();
  });

  it("confirmar chama a rota", async () => {
    const { api, aoConcluir } = abrir(agendamento(), SECRETARIA, {
      [`POST /api/agendamentos/${agendamento().id}/confirmar`]: respostaJson(200, { ...agendamento(), status: "confirmado" }),
    });
    clicar("Confirmar");
    await waitFor(() => expect(aoConcluir).toHaveBeenCalledWith({ mensagem: "Agendamento confirmado." }));
    expect(chamadas(api)).toEqual([`POST /api/agendamentos/${agendamento().id}/confirmar`]);
  });
});

describe("transições com cobrança", () => {
  it("cancelar pelo profissional pede confirmação e não envia cobrar", async () => {
    const { api, aoConcluir } = abrir(PASSADO, SECRETARIA, {
      [`POST /api/agendamentos/${PASSADO.id}/cancelar`]: respostaJson(200, {
        ...PASSADO, status: "cancelado", origem_cancelamento: "profissional", google: { situacao: "sincronizado" },
      }),
    });
    clicar("Cancelar pelo profissional");
    const confirmacao = screen.getByRole("dialog", { name: "Cancelar pelo profissional" });
    expect(api).not.toHaveBeenCalled();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Cancelar agendamento" }));

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, `POST /api/agendamentos/${PASSADO.id}/cancelar`)).toEqual({ origem: "profissional" });
    expect(aoConcluir).toHaveBeenCalledWith({
      mensagem: "Agendamento cancelado pelo profissional.",
      google: [{ situacao: "sincronizado" }],
    });
  });

  it("realizado vem com o valor acordado e cria a cobrança", async () => {
    const { api, aoConcluir } = abrir(PASSADO, PSICOLOGA, {
      [SUGESTAO]: respostaJson(200, sugestao()),
      [`POST /api/agendamentos/${PASSADO.id}/realizado`]: respostaJson(200, { ...PASSADO, status: "realizado" }),
    });
    clicar("Realizado");
    const janela = screen.getByRole("dialog", { name: "Marcar como realizado" });
    await waitFor(() => expect(campo("Valor da cobrança", janela).value).toBe("150,00"));
    fireEvent.click(within(janela).getByRole("button", { name: "Marcar como realizado" }));

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, `POST /api/agendamentos/${PASSADO.id}/realizado`)).toEqual({ valor: "150.00" });
    expect(aoConcluir).toHaveBeenCalledWith({ mensagem: "Atendimento marcado como realizado. Cobrança criada." });
  });

  it("realizado sem valor acordado exige o valor", async () => {
    const { api } = abrir(PASSADO, PSICOLOGA, { [SUGESTAO]: respostaJson(200, sugestao({ valor_sugerido: null })) });
    clicar("Realizado");
    const janela = screen.getByRole("dialog", { name: "Marcar como realizado" });
    await waitFor(() => expect(campo("Valor da cobrança", janela).required).toBe(true));
    fireEvent.click(within(janela).getByRole("button", { name: "Marcar como realizado" }));

    expect(
      await within(janela).findByText("Informe o valor da cobrança. Este paciente não tem valor de sessão acordado."),
    ).toBeTruthy();
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("422 do prontuário encerrado mostra o detalhe", async () => {
    const mensagem = "O prontuário deste paciente está encerrado. Reabra o prontuário antes de marcar o atendimento como realizado.";
    abrir(PASSADO, PSICOLOGA, {
      [SUGESTAO]: respostaJson(200, sugestao()),
      [`POST /api/agendamentos/${PASSADO.id}/realizado`]: respostaJson(422, { detalhe: mensagem }),
    });
    clicar("Realizado");
    const janela = screen.getByRole("dialog", { name: "Marcar como realizado" });
    await waitFor(() => expect(campo("Valor da cobrança", janela).value).toBe("150,00"));
    fireEvent.click(within(janela).getByRole("button", { name: "Marcar como realizado" }));

    expect(await within(janela).findByText(mensagem)).toBeTruthy();
  });

  it("falta consulta a sugestão, vem pré-marcada e mostra o aviso de decisão definitiva", async () => {
    const { api } = abrir(PASSADO, PSICOLOGA, { [SUGESTAO]: respostaJson(200, sugestao()) });
    clicar("Falta");
    const janela = screen.getByRole("dialog", { name: "Marcar falta" });

    await waitFor(() => expect((within(janela).getByLabelText("Sim") as HTMLInputElement).checked).toBe(true));
    expect(chamadas(api)).toEqual([SUGESTAO]);
    expect(janela.textContent).toContain("Sugestão: cobrar. A configuração prevê cobrança de falta.");
    expect(within(janela).getByText(AVISO_DEFINITIVO)).toBeTruthy();
    expect(campo("Valor da cobrança", janela).value).toBe("150,00");
  });

  it("falta com Sim envia cobrar e o valor", async () => {
    const { api, aoConcluir } = abrir(PASSADO, PSICOLOGA, {
      [SUGESTAO]: respostaJson(200, sugestao()),
      [`POST /api/agendamentos/${PASSADO.id}/falta`]: respostaJson(200, { ...PASSADO, status: "falta" }),
    });
    clicar("Falta");
    const janela = screen.getByRole("dialog", { name: "Marcar falta" });
    await waitFor(() => expect(campo("Valor da cobrança", janela).value).toBe("150,00"));
    digitar("Valor da cobrança", "120", janela);
    fireEvent.click(within(janela).getByRole("button", { name: "Confirmar falta" }));

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, `POST /api/agendamentos/${PASSADO.id}/falta`)).toEqual({ cobrar: true, valor: "120.00" });
    expect(aoConcluir.mock.calls[0][0].mensagem).toBe("Falta registrada. Cobrança criada.");
  });

  it("falta com Não envia cobrar sem valor nem vencimento", async () => {
    const { api, aoConcluir } = abrir(PASSADO, PSICOLOGA, {
      [SUGESTAO]: respostaJson(200, sugestao()),
      [`POST /api/agendamentos/${PASSADO.id}/falta`]: respostaJson(200, { ...PASSADO, status: "falta" }),
    });
    clicar("Falta");
    const janela = screen.getByRole("dialog", { name: "Marcar falta" });
    await waitFor(() => expect(within(janela).getByLabelText("Não")).toBeTruthy());
    fireEvent.click(within(janela).getByLabelText("Não"));
    expect(within(janela).queryByLabelText(/Valor da cobrança/)).toBeNull();
    expect(within(janela).getByText(AVISO_DEFINITIVO)).toBeTruthy();
    fireEvent.click(within(janela).getByRole("button", { name: "Confirmar falta" }));

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, `POST /api/agendamentos/${PASSADO.id}/falta`)).toEqual({ cobrar: false });
    expect(aoConcluir.mock.calls[0][0].mensagem).toBe("Falta registrada.");
  });

  it("cancelamento pelo paciente tardio vem marcado para cobrar, com o motivo", async () => {
    const { api, aoConcluir } = abrir(PASSADO, PSICOLOGA, {
      [SUGESTAO]: respostaJson(200, sugestao()),
      [`POST /api/agendamentos/${PASSADO.id}/cancelar`]: respostaJson(200, {
        ...PASSADO, status: "cancelado", origem_cancelamento: "paciente", google: { situacao: "falhou", motivo: "x" },
      }),
    });
    clicar("Cancelar pelo paciente");
    const janela = screen.getByRole("dialog", { name: "Cancelar pelo paciente" });
    await waitFor(() => expect((within(janela).getByLabelText("Sim") as HTMLInputElement).checked).toBe(true));
    expect(janela.textContent).toContain("Cancelamento com menos de 24 horas de antecedência.");
    fireEvent.click(within(janela).getByRole("button", { name: "Confirmar cancelamento" }));

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, `POST /api/agendamentos/${PASSADO.id}/cancelar`)).toEqual({
      origem: "paciente",
      cobrar: true,
      valor: "150.00",
    });
    expect(aoConcluir).toHaveBeenCalledWith({
      mensagem: "Agendamento cancelado pelo paciente. Cobrança criada.",
      google: [{ situacao: "falhou", motivo: "x" }],
    });
  });

  it("cancelamento pelo paciente com antecedência vem marcado para não cobrar", async () => {
    const { api } = abrir(PASSADO, PSICOLOGA, {
      [SUGESTAO]: respostaJson(200, sugestao({ cancelamento_pelo_paciente: { tardio: false, cobrar: false } })),
      [`POST /api/agendamentos/${PASSADO.id}/cancelar`]: respostaJson(200, { ...PASSADO, status: "cancelado" }),
    });
    clicar("Cancelar pelo paciente");
    const janela = screen.getByRole("dialog", { name: "Cancelar pelo paciente" });
    await waitFor(() => expect((within(janela).getByLabelText("Não") as HTMLInputElement).checked).toBe(true));
    expect(janela.textContent).toContain("Sugestão: não cobrar. Cancelamento com 24 horas ou mais de antecedência.");
    fireEvent.click(within(janela).getByRole("button", { name: "Confirmar cancelamento" }));

    await waitFor(() => expect(chamadas(api)).toContain(`POST /api/agendamentos/${PASSADO.id}/cancelar`));
    expect(corpoEnviado(api, `POST /api/agendamentos/${PASSADO.id}/cancelar`)).toEqual({ origem: "paciente", cobrar: false });
  });

  it("erro da sugestão mostra o detalhe", async () => {
    abrir(PASSADO, PSICOLOGA, {
      [SUGESTAO]: respostaJson(409, { detalhe: "A sugestão só existe para agendamento em aberto." }),
    });
    clicar("Falta");
    expect(await screen.findByText("A sugestão só existe para agendamento em aberto.")).toBeTruthy();
  });
});

describe("sessão e atalho do paciente (F4)", () => {
  const REALIZADO = { ...PASSADO, status: "realizado" as const };

  it("o psicólogo do agendamento realizado sem sessão vê Registrar sessão, que cria e abre a sessão", async () => {
    const { api } = abrir(REALIZADO, PSICOLOGA, {
      "POST /api/sessoes": respostaJson(201, { id: "99999999-0000-0000-0000-000000000005" }),
    });
    expect(within(detalhe()).queryByRole("link", { name: "Abrir sessão" })).toBeNull();
    clicar("Registrar sessão");

    expect(await screen.findByText("página da sessão")).toBeTruthy();
    expect(corpoEnviado(api, "POST /api/sessoes")).toEqual({ agendamento_id: REALIZADO.id });
  });

  it("com sessão, o psicólogo vê Abrir sessão", () => {
    abrir({ ...REALIZADO, sessao_id: "99999999-0000-0000-0000-000000000005" }, PSICOLOGA);
    expect(within(detalhe()).getByRole("link", { name: "Abrir sessão" }).getAttribute("href")).toBe(
      "/sessoes/99999999-0000-0000-0000-000000000005",
    );
    expect(within(detalhe()).queryByRole("button", { name: "Registrar sessão" })).toBeNull();
  });

  it("a secretária não vê Registrar nem Abrir sessão", () => {
    abrir(REALIZADO, SECRETARIA);
    expect(within(detalhe()).queryByRole("button", { name: "Registrar sessão" })).toBeNull();
    expect(within(detalhe()).queryByRole("link", { name: "Abrir sessão" })).toBeNull();
  });

  it("sem realizado, nada de sessão", () => {
    abrir(PASSADO, PSICOLOGA);
    expect(within(detalhe()).queryByRole("button", { name: "Registrar sessão" })).toBeNull();
  });

  it("o nome do paciente leva ao cadastro", async () => {
    abrir(agendamento(), SECRETARIA);
    const link = within(detalhe()).getByRole("link", { name: /Maria Souza/ });
    expect(link.getAttribute("href")).toBe(`/pacientes/${agendamento().paciente_id}`);
    fireEvent.click(link);
    expect(await screen.findByText("cadastro do paciente")).toBeTruthy();
  });
});

describe("Ver cobrança (DF5-4)", () => {
  const COM_COBRANCA = { ...PASSADO, status: "realizado" as const, cobranca_id: "77777777-0000-0000-0000-000000000001" };

  it("a secretária e o psicólogo do atendimento veem o link para a cobrança", () => {
    abrir(COM_COBRANCA, SECRETARIA);
    expect(within(detalhe()).getByRole("link", { name: "Ver cobrança" }).getAttribute("href")).toBe(
      "/financeiro/77777777-0000-0000-0000-000000000001",
    );
  });

  it("o psicólogo do atendimento também vê", () => {
    abrir(COM_COBRANCA, PSICOLOGA);
    expect(within(detalhe()).getByRole("link", { name: "Ver cobrança" })).toBeTruthy();
  });

  it("o administrador e outro psicólogo, mesmo com acesso administrativo, não veem", () => {
    abrir(COM_COBRANCA, ADMIN);
    expect(within(detalhe()).queryByRole("link", { name: "Ver cobrança" })).toBeNull();
  });

  it("outro psicólogo com acesso administrativo não vê", () => {
    abrir(COM_COBRANCA, { ...PSICOLOGA, id: "00000000-0000-0000-0000-000000000004", acesso_administrativo: true });
    expect(within(detalhe()).queryByRole("link", { name: "Ver cobrança" })).toBeNull();
  });

  it("sem cobrança, não há link", () => {
    abrir({ ...COM_COBRANCA, cobranca_id: null }, SECRETARIA);
    expect(within(detalhe()).queryByRole("link", { name: "Ver cobrança" })).toBeNull();
  });
});
