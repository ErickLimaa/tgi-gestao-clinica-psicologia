import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";

import type { IntervaloLivre, Usuario } from "../../api/tipos";
import {
  campo,
  chamadas,
  corpoEnviado,
  digitarData,
  escolherOpcao,
  PSICOLOGA,
  renderizarComRotas,
  respostaJson,
  SECRETARIA,
  simularApi,
} from "../../testes/auxiliares";
import { AGORA_AGENDA, agendamento, CONFIGURACAO, GRADE, PSICOLOGO_BRUNO } from "../../testes/agenda";
import { ADULTO, buscaPorNome, COM_NOME_SOCIAL, JULIANA_CAIO } from "../../testes/pacientes";
import type { ModoFormulario } from "./DialogoAgendamento";
import { DialogoAgendamento } from "./DialogoAgendamento";

const PSICOLOGOS = [{ id: PSICOLOGA.id, nome: PSICOLOGA.nome }, PSICOLOGO_BRUNO];
// Quarta, 07/10, das 14:00 às 15:00
const ATUAL = agendamento();

function intervalo(data: string, de: string, ate: string): IntervaloLivre {
  return { inicio: `${data}T${de}:00-03:00`, fim: `${data}T${ate}:00-03:00` };
}

/** Livres por data, como o backend calcula: grade menos os agendamentos. */
const LIVRES: Record<string, IntervaloLivre[]> = {
  // Quinta, 08/10: ocupado das 09:00 às 10:00 e das 12:00 às 14:00
  "2026-10-08": [
    intervalo("2026-10-08", "08:00", "09:00"),
    intervalo("2026-10-08", "10:00", "12:00"),
    intervalo("2026-10-08", "14:00", "18:00"),
  ],
  // Quarta, 07/10: o próprio ATUAL ocupa das 14:00 às 15:00
  "2026-10-07": [intervalo("2026-10-07", "08:00", "14:00"), intervalo("2026-10-07", "15:00", "18:00")],
  // Sexta, 09/10: tudo ocupado
  "2026-10-09": [],
};

function montar(elemento: ReactNode) {
  renderizarComRotas("/", <Routes><Route path="*" element={elemento} /></Routes>);
}

function abrir(modo: ModoFormulario, usuario: Usuario = SECRETARIA, rotas: Parameters<typeof simularApi>[0] = {}) {
  const api = simularApi({
    [`GET /api/usuarios/${PSICOLOGA.id}/configuracao`]: respostaJson(200, CONFIGURACAO),
    [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, GRADE),
    [`GET /api/usuarios/${PSICOLOGA.id}/horarios-livres`]: (url) =>
      respostaJson(200, LIVRES[url.searchParams.get("data") ?? ""] ?? []),
    "GET /api/pacientes": respostaJson(200, [ADULTO, COM_NOME_SOCIAL]),
    ...rotas,
  });
  const aoConcluir = vi.fn();
  montar(
    <DialogoAgendamento modo={modo} usuario={usuario} psicologos={PSICOLOGOS} aoConcluir={aoConcluir} aoFechar={() => undefined} />,
  );
  return { api, aoConcluir };
}

/** Dia do calendário do mês, pelo número. */
function dia(numero: string): HTMLButtonElement {
  return screen.getByRole("gridcell", { name: numero }) as HTMLButtonElement;
}

async function escolherDia(numero: string) {
  await waitFor(() => expect(dia(numero).disabled).toBe(false));
  fireEvent.click(dia(numero));
}

/** Botões de horário de cada turno, como aparecem. */
function turno(nome: string): string[] {
  const grupo = screen.queryByRole("group", { name: nome });
  return grupo ? within(grupo).getAllByRole("button").map((botao) => botao.textContent ?? "") : [];
}

function botaoDeHorario(hora: string): HTMLElement {
  return screen.getByRole("button", { name: hora });
}

/** O Autocomplete só abre as sugestões com o campo em foco, como na digitação real. */
function buscarPaciente(busca: string) {
  const entrada = campo("Paciente");
  entrada.focus();
  fireEvent.change(entrada, { target: { value: busca } });
}

async function escolherPaciente(busca: string, nome: string) {
  buscarPaciente(busca);
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(nome) }));
}

function escolherModalidade(nome: "Presencial" | "Online") {
  fireEvent.click(within(screen.getByRole("group", { name: "Modalidade" })).getByRole("button", { name: nome }));
}

function salvar() {
  fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
}

/** Escolhe paciente, quinta 08/10 às 10:00 e presencial. */
async function preencherCriacao() {
  await escolherPaciente("Mar", "Maria Souza");
  await escolherDia("8");
  fireEvent.click(await screen.findByRole("button", { name: "10:00" }));
  escolherModalidade("Presencial");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_AGENDA);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("escolha de data e horário (DF3.1-3)", () => {
  it("dias passados e sem grade ficam desativados", async () => {
    abrir({ tipo: "criar", psicologoId: PSICOLOGA.id });

    await waitFor(() => expect(dia("8").disabled).toBe(false));
    expect(dia("5").disabled).toBe(true); // segunda passada
    expect(dia("6").disabled).toBe(false); // hoje
    expect(dia("10").disabled).toBe(true); // sábado, sem grade
    expect(dia("11").disabled).toBe(true); // domingo, sem grade
  });

  it("os botões vêm dos intervalos livres, em :00 e :30, só onde a sessão inteira cabe", async () => {
    const { api } = abrir({ tipo: "criar", psicologoId: PSICOLOGA.id });
    await escolherDia("8");

    expect(await screen.findByText("Horários livres em quinta-feira, 8 de outubro")).toBeTruthy();
    await waitFor(() => expect(turno("Manhã")).toEqual(["08:00", "10:00", "10:30", "11:00"]));
    // Sessão de 50 minutos: 08:30 terminaria às 09:20 e 17:30, às 18:20.
    expect(turno("Tarde")).toEqual(["14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00"]);
    expect(turno("Noite")).toEqual([]);
    expect(chamadas(api)).toContain(`GET /api/usuarios/${PSICOLOGA.id}/horarios-livres?data=2026-10-08`);
  });

  it("dia sem nenhum horário livre avisa", async () => {
    abrir({ tipo: "criar", psicologoId: PSICOLOGA.id });
    await escolherDia("9");
    expect(await screen.findByText("Nenhum horário livre neste dia.")).toBeTruthy();
  });

  it("mostra o fim pela duração da configuração, e alterar o fim recalcula a lista", async () => {
    abrir({ tipo: "criar", psicologoId: PSICOLOGA.id });
    await escolherDia("8");
    fireEvent.click(await screen.findByRole("button", { name: "08:00" }));

    expect(screen.getByText(/Termina às/).textContent).toBe("Termina às 08:50 (50 min)");
    fireEvent.click(screen.getByRole("button", { name: "Alterar" }));
    digitarData("agendamento-fim", "08:30");

    await waitFor(() => expect(screen.getByText(/Termina às/).textContent).toBe("Termina às 08:30 (30 min)"));
    expect(turno("Manhã")).toEqual(["08:00", "08:30", "10:00", "10:30", "11:00", "11:30"]);
    expect(turno("Tarde")).toContain("17:30");
    expect(botaoDeHorario("08:00").getAttribute("aria-pressed")).toBe("true");
  });

  it("outro horário envia o início digitado, com o fim pela duração", async () => {
    const { api, aoConcluir } = abrir({ tipo: "criar", psicologoId: PSICOLOGA.id }, SECRETARIA, {
      "POST /api/agendamentos": respostaJson(201, ATUAL),
    });
    await escolherPaciente("Mar", "Maria Souza");
    await escolherDia("8");
    await screen.findByRole("button", { name: "08:00" });
    fireEvent.click(screen.getByRole("button", { name: "Outro horário" }));
    digitarData("agendamento-outro-inicio", "14:10");
    escolherModalidade("Online");
    salvar();

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, "POST /api/agendamentos")).toEqual({
      paciente_id: ADULTO.id,
      psicologo_id: PSICOLOGA.id,
      inicio: "2026-10-08T14:10:00-03:00",
      fim: "2026-10-08T15:00:00-03:00",
      modalidade: "online",
    });
  });

  it("o corpo enviado tem início e fim com o deslocamento da clínica (DF3-1)", async () => {
    const { api, aoConcluir } = abrir({ tipo: "criar", psicologoId: PSICOLOGA.id }, SECRETARIA, {
      "POST /api/agendamentos": respostaJson(201, { ...ATUAL, google: { situacao: "sincronizado" } }),
    });
    await preencherCriacao();
    salvar();

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, "POST /api/agendamentos")).toEqual({
      paciente_id: ADULTO.id,
      psicologo_id: PSICOLOGA.id,
      inicio: "2026-10-08T10:00:00-03:00",
      fim: "2026-10-08T10:50:00-03:00",
      modalidade: "presencial",
    });
    expect(aoConcluir).toHaveBeenCalledWith({ mensagem: "Agendamento criado.", google: [{ situacao: "sincronizado" }] });
  });

  it("o clique num horário do calendário que está na lista vem marcado", async () => {
    abrir({ tipo: "criar", psicologoId: PSICOLOGA.id, inicio: "2026-10-08T10:30:00" });

    expect(await screen.findByText("Horários livres em quinta-feira, 8 de outubro")).toBeTruthy();
    await waitFor(() => expect(botaoDeHorario("10:30").getAttribute("aria-pressed")).toBe("true"));
    expect(document.querySelector('input[name="agendamento-outro-inicio"]')).toBeNull();
  });

  it("o clique num horário fora da lista vem em Outro horário", async () => {
    abrir({ tipo: "criar", psicologoId: PSICOLOGA.id, inicio: "2026-10-08T11:30:00" });

    await waitFor(() =>
      expect((document.querySelector('input[name="agendamento-outro-inicio"]') as HTMLInputElement | null)?.value).toBe("11:30"),
    );
    expect(turno("Manhã")).not.toContain("11:30");
    expect(screen.queryAllByRole("button", { pressed: true }).map((b) => b.textContent)).not.toContain("11:30");
  });

  it("na edição, o horário atual aparece livre e marcado", async () => {
    const { api, aoConcluir } = abrir({ tipo: "editar", agendamento: ATUAL }, SECRETARIA, {
      [`PATCH /api/agendamentos/${ATUAL.id}`]: respostaJson(200, { ...ATUAL, google: { situacao: "falhou", motivo: "x" } }),
    });

    expect(screen.getByRole("heading", { name: "Editar agendamento" })).toBeTruthy();
    expect(campo("Paciente").value).toBe("Maria Souza");
    await waitFor(() => expect(botaoDeHorario("14:00").getAttribute("aria-pressed")).toBe("true"));
    expect(screen.getByText(/Termina às/).textContent).toBe("Termina às 15:00 (60 min)");
    expect(screen.queryByLabelText("Repetir")).toBeNull();

    fireEvent.click(botaoDeHorario("16:00"));
    salvar();

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, `PATCH /api/agendamentos/${ATUAL.id}`)).toEqual({
      paciente_id: ATUAL.paciente_id,
      psicologo_id: PSICOLOGA.id,
      inicio: "2026-10-07T16:00:00-03:00",
      fim: "2026-10-07T17:00:00-03:00",
      modalidade: "presencial",
      atualizado_em: ATUAL.atualizado_em,
    });
    expect(aoConcluir.mock.calls[0][0].google).toEqual([{ situacao: "falhou", motivo: "x" }]);
  });

  it("obrigatórios vazios não são enviados", async () => {
    const { api } = abrir({ tipo: "criar", psicologoId: PSICOLOGA.id });
    salvar();

    expect(await screen.findByText("Escolha o paciente.")).toBeTruthy();
    expect(screen.getByText("Escolha a data.")).toBeTruthy();
    expect(screen.getByText("Escolha a modalidade.")).toBeTruthy();
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);

    await escolherDia("8");
    await screen.findByRole("button", { name: "08:00" });
    salvar();
    expect(await screen.findByText("Escolha o horário.")).toBeTruthy();
  });
});

describe("formulário de agendamento", () => {
  it.each(["Juliana", "Caio"])("a busca de paciente por %s acha pelo nome civil ou pelo social (0.25.0)", async (busca) => {
    const { api } = abrir({ tipo: "criar", psicologoId: PSICOLOGA.id }, SECRETARIA, {
      "GET /api/pacientes": buscaPorNome([ADULTO, JULIANA_CAIO]),
    });

    buscarPaciente(busca);

    const opcao = await screen.findByRole("option", { name: /Caio Campos/ });
    expect(chamadas(api)).toContain(`GET /api/pacientes?busca=${busca}&ativo=true`);
    expect(opcao.textContent).toContain("Juliana Pereira Campos");
    fireEvent.click(opcao);
    expect((campo("Paciente") as HTMLInputElement).value).toBe("Caio Campos");
  });

  it("a busca de paciente pede só ativos, mostra o nascimento e não mostra CPF", async () => {
    const { api } = abrir({ tipo: "criar", psicologoId: PSICOLOGA.id });

    buscarPaciente("123.456");

    const opcao = await screen.findByRole("option", { name: /Maria Souza/ });
    expect(chamadas(api)).toContain("GET /api/pacientes?busca=123.456&ativo=true");
    expect(opcao.textContent).toContain("Nascimento: 15/03/1990");
    expect(screen.getByRole("option", { name: /Alex Lima/ }).textContent).toContain("Alexandre Lima");
    expect(document.body.textContent).not.toContain("123.456.789-09");
    expect(document.body.textContent).not.toContain("12345678909");
  });

  it("a série vai para a rota de recorrentes, com a quantidade antes de enviar", async () => {
    const { api, aoConcluir } = abrir({ tipo: "criar", psicologoId: PSICOLOGA.id }, SECRETARIA, {
      "POST /api/agendamentos/recorrentes": respostaJson(201, [ATUAL, ATUAL, ATUAL]),
    });
    await preencherCriacao();
    fireEvent.click(screen.getByLabelText("Repetir"));
    digitarData("agendamento-data-final", "29/10/2026");

    expect(await screen.findByText("Serão criados 4 agendamentos.")).toBeTruthy();
    escolherOpcao("Frequência", "Quinzenal");
    expect(await screen.findByText("Serão criados 2 agendamentos.")).toBeTruthy();
    salvar();

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, "POST /api/agendamentos/recorrentes")).toMatchObject({
      inicio: "2026-10-08T10:00:00-03:00",
      fim: "2026-10-08T10:50:00-03:00",
      frequencia: "quinzenal",
      data_final: "2026-10-29",
    });
    expect(chamadas(api)).not.toContain("POST /api/agendamentos");
    expect(aoConcluir.mock.calls[0][0].mensagem).toBe("3 agendamentos criados.");
  });

  it("a recusa da série mostra cada data e o motivo", async () => {
    abrir({ tipo: "criar", psicologoId: PSICOLOGA.id }, SECRETARIA, {
      "POST /api/agendamentos/recorrentes": respostaJson(422, {
        detalhe: "A série não foi criada: 2 datas têm problema. Nenhum agendamento foi gravado.",
        ocorrencias: [
          { inicio: "2026-10-15T10:00:00-03:00", motivo: "Horário já ocupado na agenda do psicólogo." },
          { inicio: "2026-10-22T10:00:00-03:00", motivo: "Horário já ocupado na agenda do psicólogo." },
        ],
      }),
    });
    await preencherCriacao();
    fireEvent.click(screen.getByLabelText("Repetir"));
    digitarData("agendamento-data-final", "22/10/2026");
    salvar();

    expect(await screen.findByText(/A série não foi criada: 2 datas têm problema/)).toBeTruthy();
    const lista = screen.getByRole("list", { name: "Datas recusadas" });
    expect(within(lista).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "15/10/2026 10:00: Horário já ocupado na agenda do psicólogo.",
      "22/10/2026 10:00: Horário já ocupado na agenda do psicólogo.",
    ]);
  });

  it("409 com o registro alterado recarrega com o aviso (DF2-5)", async () => {
    const alterado = { ...ATUAL, modalidade: "online" as const, atualizado_em: "2026-10-06T11:00:00-03:00" };
    abrir({ tipo: "editar", agendamento: ATUAL }, SECRETARIA, {
      [`PATCH /api/agendamentos/${ATUAL.id}`]: respostaJson(409, { detalhe: "Este agendamento foi alterado por outra pessoa." }),
      [`GET /api/agendamentos/${ATUAL.id}`]: respostaJson(200, alterado),
    });
    await waitFor(() => expect(botaoDeHorario("14:00").getAttribute("aria-pressed")).toBe("true"));
    salvar();

    expect(await screen.findByText("Outra pessoa alterou este agendamento. Os dados foram recarregados.")).toBeTruthy();
    const modalidade = screen.getByRole("group", { name: "Modalidade" });
    expect(within(modalidade).getByRole("button", { name: "Online" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("409 sem alteração do registro só mostra o detalhe", async () => {
    abrir({ tipo: "editar", agendamento: ATUAL }, SECRETARIA, {
      [`PATCH /api/agendamentos/${ATUAL.id}`]: respostaJson(409, { detalhe: "Este horário já está ocupado na agenda do psicólogo." }),
      [`GET /api/agendamentos/${ATUAL.id}`]: respostaJson(200, ATUAL),
    });
    fireEvent.click(await screen.findByRole("button", { name: "16:00" }));
    salvar();

    expect(await screen.findByText("Este horário já está ocupado na agenda do psicólogo.")).toBeTruthy();
    expect(screen.queryByText(/Os dados foram recarregados/)).toBeNull();
    expect(botaoDeHorario("16:00").getAttribute("aria-pressed")).toBe("true");
  });

  it("o psicólogo sem acesso administrativo não troca o psicólogo do agendamento", async () => {
    // Estado anterior à migração 003; a tela continua lendo a flag.
    abrir({ tipo: "editar", agendamento: ATUAL }, { ...PSICOLOGA, acesso_administrativo: false });
    const psicologo = campo("Psicólogo");
    expect(psicologo.value).toBe(PSICOLOGA.nome);
    expect(psicologo.disabled).toBe(true);
    expect(screen.queryByRole("combobox", { name: /Psicólogo/ })).toBeNull();
    await screen.findByRole("button", { name: "14:00" });
  });

  it("a secretária troca o psicólogo, e o horário é escolhido de novo", async () => {
    const { api } = abrir({ tipo: "editar", agendamento: ATUAL }, SECRETARIA, {
      [`GET /api/usuarios/${PSICOLOGO_BRUNO.id}/horarios`]: respostaJson(200, GRADE),
      [`GET /api/usuarios/${PSICOLOGO_BRUNO.id}/horarios-livres`]: respostaJson(200, LIVRES["2026-10-07"]),
      [`PATCH /api/agendamentos/${ATUAL.id}`]: respostaJson(200, ATUAL),
    });
    await screen.findByRole("button", { name: "14:00" });
    escolherOpcao("Psicólogo", PSICOLOGO_BRUNO.nome);

    // Na agenda do Bruno, o horário do ATUAL não é dele: 14:00 não volta para os livres.
    await waitFor(() => expect(turno("Tarde")).not.toContain("14:00"));
    fireEvent.click(botaoDeHorario("15:00"));
    salvar();

    await waitFor(() => expect(chamadas(api)).toContain(`PATCH /api/agendamentos/${ATUAL.id}`));
    expect(corpoEnviado(api, `PATCH /api/agendamentos/${ATUAL.id}`)).toMatchObject({
      psicologo_id: PSICOLOGO_BRUNO.id,
      inicio: "2026-10-07T15:00:00-03:00",
      fim: "2026-10-07T16:00:00-03:00",
    });
  });
});
