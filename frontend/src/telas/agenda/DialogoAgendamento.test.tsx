import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";

import type { Usuario } from "../../api/tipos";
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
import { AGORA_AGENDA, agendamento, CONFIGURACAO, PSICOLOGO_BRUNO } from "../../testes/agenda";
import { ADULTO, COM_NOME_SOCIAL } from "../../testes/pacientes";
import type { ModoFormulario } from "./DialogoAgendamento";
import { DialogoAgendamento } from "./DialogoAgendamento";

const PSICOLOGOS = [{ id: PSICOLOGA.id, nome: PSICOLOGA.nome }, PSICOLOGO_BRUNO];
const ATUAL = agendamento();

function montar(elemento: ReactNode) {
  renderizarComRotas("/", <Routes><Route path="*" element={elemento} /></Routes>);
}

function abrir(modo: ModoFormulario, usuario: Usuario = SECRETARIA, rotas: Parameters<typeof simularApi>[0] = {}) {
  const api = simularApi({
    [`GET /api/usuarios/${PSICOLOGA.id}/configuracao`]: respostaJson(200, CONFIGURACAO),
    "GET /api/pacientes": respostaJson(200, [ADULTO, COM_NOME_SOCIAL]),
    ...rotas,
  });
  const aoConcluir = vi.fn();
  montar(
    <DialogoAgendamento modo={modo} usuario={usuario} psicologos={PSICOLOGOS} aoConcluir={aoConcluir} aoFechar={() => undefined} />,
  );
  return { api, aoConcluir };
}

/** Texto do campo de data e hora, como aparece para a pessoa. */
function valorDaData(nome: string): string {
  return (document.querySelector(`input[name="${nome}"]`) as HTMLInputElement).value;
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

function salvar() {
  fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_AGENDA);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("formulário de agendamento", () => {
  it("a busca de paciente pede só ativos, mostra o nascimento e não mostra CPF", async () => {
    const { api } = abrir({ tipo: "criar", psicologoId: PSICOLOGA.id });

    buscarPaciente("123.456");

    const opcao = await screen.findByRole("option", { name: /Maria Souza/ });
    expect(chamadas(api)).toContain("GET /api/pacientes?busca=123.456&ativo=true");
    expect(opcao.textContent).toContain("Nascimento: 15/03/1990");
    const social = screen.getByRole("option", { name: /Alex Lima/ });
    expect(social.textContent).toContain("Alexandre Lima");
    expect(document.body.textContent).not.toContain("123.456.789-09");
    expect(document.body.textContent).not.toContain("12345678909");
  });

  it("o fim vem da duração da configuração do psicólogo", async () => {
    abrir({ tipo: "criar", psicologoId: PSICOLOGA.id, inicio: "2026-10-07T14:00:00" });

    await waitFor(() => expect(valorDaData("agendamento-fim")).toBe("07/10/2026 14:50"));
    expect(valorDaData("agendamento-inicio")).toBe("07/10/2026 14:00");

    digitarData("agendamento-inicio", "08/10/2026 09:30");
    expect(valorDaData("agendamento-fim")).toBe("08/10/2026 10:20");
  });

  it("envia início e fim com o deslocamento da clínica", async () => {
    const { api, aoConcluir } = abrir({ tipo: "criar", psicologoId: PSICOLOGA.id, inicio: "2026-10-07T14:00:00" }, SECRETARIA, {
      "POST /api/agendamentos": respostaJson(201, { ...ATUAL, google: { situacao: "sincronizado" } }),
    });
    await waitFor(() => expect(valorDaData("agendamento-fim")).toBe("07/10/2026 14:50"));
    await escolherPaciente("Mar", "Maria Souza");
    escolherOpcao("Modalidade", "Online");
    salvar();

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, "POST /api/agendamentos")).toEqual({
      paciente_id: ADULTO.id,
      psicologo_id: PSICOLOGA.id,
      inicio: "2026-10-07T14:00:00-03:00",
      fim: "2026-10-07T14:50:00-03:00",
      modalidade: "online",
    });
    expect(aoConcluir).toHaveBeenCalledWith({ mensagem: "Agendamento criado.", google: [{ situacao: "sincronizado" }] });
  });

  it("obrigatórios vazios não são enviados", async () => {
    const { api } = abrir({ tipo: "criar", psicologoId: PSICOLOGA.id });
    salvar();

    expect(await screen.findByText("Escolha o paciente.")).toBeTruthy();
    expect(screen.getByText("Informe o início.")).toBeTruthy();
    expect(screen.getByText("Escolha a modalidade.")).toBeTruthy();
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("a série vai para a rota de recorrentes, com a quantidade antes de enviar", async () => {
    const { api, aoConcluir } = abrir({ tipo: "criar", psicologoId: PSICOLOGA.id, inicio: "2026-10-07T14:00:00" }, SECRETARIA, {
      "POST /api/agendamentos/recorrentes": respostaJson(201, [ATUAL, ATUAL, ATUAL, ATUAL]),
    });
    await waitFor(() => expect(valorDaData("agendamento-fim")).toBe("07/10/2026 14:50"));
    await escolherPaciente("Mar", "Maria Souza");
    escolherOpcao("Modalidade", "Presencial");
    fireEvent.click(screen.getByLabelText("Repetir"));
    digitarData("agendamento-data-final", "28/10/2026");

    expect(await screen.findByText("Serão criados 4 agendamentos.")).toBeTruthy();
    escolherOpcao("Frequência", "Quinzenal");
    expect(await screen.findByText("Serão criados 2 agendamentos.")).toBeTruthy();
    salvar();

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, "POST /api/agendamentos/recorrentes")).toMatchObject({
      inicio: "2026-10-07T14:00:00-03:00",
      frequencia: "quinzenal",
      data_final: "2026-10-28",
    });
    expect(chamadas(api)).not.toContain("POST /api/agendamentos");
    expect(aoConcluir.mock.calls[0][0].mensagem).toBe("4 agendamentos criados.");
  });

  it("a recusa da série mostra cada data e o motivo", async () => {
    abrir({ tipo: "criar", psicologoId: PSICOLOGA.id, inicio: "2026-10-07T14:00:00" }, SECRETARIA, {
      "POST /api/agendamentos/recorrentes": respostaJson(422, {
        detalhe: "A série não foi criada: 2 datas têm problema. Nenhum agendamento foi gravado.",
        ocorrencias: [
          { inicio: "2026-10-14T14:00:00-03:00", motivo: "Horário já ocupado na agenda do psicólogo." },
          { inicio: "2026-10-21T14:00:00-03:00", motivo: "A data já passou. Horário já ocupado na agenda do psicólogo." },
        ],
      }),
    });
    await waitFor(() => expect(valorDaData("agendamento-fim")).toBe("07/10/2026 14:50"));
    await escolherPaciente("Mar", "Maria Souza");
    escolherOpcao("Modalidade", "Presencial");
    fireEvent.click(screen.getByLabelText("Repetir"));
    digitarData("agendamento-data-final", "21/10/2026");
    salvar();

    expect(await screen.findByText(/A série não foi criada: 2 datas têm problema/)).toBeTruthy();
    const lista = screen.getByRole("list", { name: "Datas recusadas" });
    expect(within(lista).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "14/10/2026 14:00: Horário já ocupado na agenda do psicólogo.",
      "21/10/2026 14:00: A data já passou. Horário já ocupado na agenda do psicólogo.",
    ]);
  });

  it("editar envia o atualizado_em lido", async () => {
    const { api, aoConcluir } = abrir({ tipo: "editar", agendamento: ATUAL }, SECRETARIA, {
      [`PATCH /api/agendamentos/${ATUAL.id}`]: respostaJson(200, { ...ATUAL, google: { situacao: "falhou", motivo: "x" } }),
    });
    expect(screen.getByRole("heading", { name: "Editar agendamento" })).toBeTruthy();
    expect(campo("Paciente").value).toBe("Maria Souza");
    expect(screen.queryByLabelText("Repetir")).toBeNull();
    digitarData("agendamento-inicio", "07/10/2026 16:00");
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

  it("409 com o registro alterado recarrega com o aviso (DF2-5)", async () => {
    const alterado = { ...ATUAL, modalidade: "online" as const, atualizado_em: "2026-10-06T11:00:00-03:00" };
    abrir({ tipo: "editar", agendamento: ATUAL }, SECRETARIA, {
      [`PATCH /api/agendamentos/${ATUAL.id}`]: respostaJson(409, { detalhe: "Este agendamento foi alterado por outra pessoa." }),
      [`GET /api/agendamentos/${ATUAL.id}`]: respostaJson(200, alterado),
    });
    salvar();

    expect(await screen.findByText("Outra pessoa alterou este agendamento. Os dados foram recarregados.")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: /Modalidade/ }).textContent).toContain("Online");
  });

  it("409 sem alteração do registro só mostra o detalhe", async () => {
    abrir({ tipo: "editar", agendamento: ATUAL }, SECRETARIA, {
      [`PATCH /api/agendamentos/${ATUAL.id}`]: respostaJson(409, { detalhe: "Este horário já está ocupado na agenda do psicólogo." }),
      [`GET /api/agendamentos/${ATUAL.id}`]: respostaJson(200, ATUAL),
    });
    digitarData("agendamento-inicio", "07/10/2026 16:00");
    salvar();

    expect(await screen.findByText("Este horário já está ocupado na agenda do psicólogo.")).toBeTruthy();
    expect(screen.queryByText(/Os dados foram recarregados/)).toBeNull();
    expect(valorDaData("agendamento-inicio")).toBe("07/10/2026 16:00");
  });

  it("o psicólogo não troca o psicólogo do agendamento", async () => {
    abrir({ tipo: "editar", agendamento: ATUAL }, PSICOLOGA);
    const psicologo = campo("Psicólogo");
    expect(psicologo.value).toBe(PSICOLOGA.nome);
    expect(psicologo.disabled).toBe(true);
    expect(screen.queryByRole("combobox", { name: /Psicólogo/ })).toBeNull();
  });

  it("a secretária troca o psicólogo", async () => {
    const { api } = abrir({ tipo: "editar", agendamento: ATUAL }, SECRETARIA, {
      [`PATCH /api/agendamentos/${ATUAL.id}`]: respostaJson(200, ATUAL),
    });
    escolherOpcao("Psicólogo", PSICOLOGO_BRUNO.nome);
    salvar();

    await waitFor(() => expect(chamadas(api)).toContain(`PATCH /api/agendamentos/${ATUAL.id}`));
    expect(corpoEnviado(api, `PATCH /api/agendamentos/${ATUAL.id}`)).toMatchObject({ psicologo_id: PSICOLOGO_BRUNO.id });
  });
});
