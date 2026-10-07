import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";

import { chamadas, corpoEnviado, renderizarComRotas, respostaJson, simularApi } from "../../testes/auxiliares";
import { agendamento } from "../../testes/agenda";
import { DialogoRemarcar } from "./DialogoRemarcar";
import type { Remarcacao } from "./eventos";

const ATUAL = agendamento();
const CAMINHO = `/api/agendamentos/${ATUAL.id}`;

function abrir(rotas: Parameters<typeof simularApi>[0] = {}) {
  const api = simularApi(rotas);
  const reverter = vi.fn();
  const aoConcluir = vi.fn();
  const aoFechar = vi.fn();
  const remarcacao: Remarcacao = {
    agendamento: ATUAL,
    deInicio: "2026-10-07T14:00:00",
    deFim: "2026-10-07T15:00:00",
    paraInicio: "2026-10-08T09:00:00",
    paraFim: "2026-10-08T10:00:00",
    reverter,
  };
  renderizarComRotas(
    "/",
    <Routes>
      <Route path="*" element={<DialogoRemarcar remarcacao={remarcacao} aoConcluir={aoConcluir} aoFechar={aoFechar} />} />
    </Routes>,
  );
  return { api, reverter, aoConcluir, aoFechar, dialogo: screen.getByRole("dialog", { name: "Remarcar agendamento" }) };
}

describe("remarcar arrastando (DF3-3)", () => {
  it("soltar abre o diálogo com De e Para", () => {
    const { dialogo } = abrir();
    expect(dialogo.textContent).toContain("De: 07/10/2026 14:00 às 15:00");
    expect(dialogo.textContent).toContain("Para: 08/10/2026 09:00 às 10:00");
    expect(within(dialogo).getByText("Maria Souza")).toBeTruthy();
  });

  it("confirmar envia o PATCH com início, fim da mesma duração e atualizado_em", async () => {
    const { api, aoConcluir, reverter, dialogo } = abrir({
      [`PATCH ${CAMINHO}`]: respostaJson(200, { ...ATUAL, google: { situacao: "sincronizado" } }),
    });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Remarcar" }));

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(corpoEnviado(api, `PATCH ${CAMINHO}`)).toEqual({
      inicio: "2026-10-08T09:00:00-03:00",
      fim: "2026-10-08T10:00:00-03:00",
      atualizado_em: ATUAL.atualizado_em,
    });
    expect(aoConcluir).toHaveBeenCalledWith({ mensagem: "Agendamento remarcado.", google: [{ situacao: "sincronizado" }] });
    expect(reverter).not.toHaveBeenCalled();
  });

  it("cancelar não chama a API e devolve o evento", () => {
    const { api, reverter, aoFechar, dialogo } = abrir();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Cancelar" }));

    expect(api).not.toHaveBeenCalled();
    expect(reverter).toHaveBeenCalledOnce();
    expect(aoFechar).toHaveBeenCalledOnce();
  });

  it("erro da API devolve o evento e mostra o detalhe", async () => {
    const detalhe = "Este horário já está ocupado na agenda do psicólogo.";
    const { reverter, aoConcluir, aoFechar, dialogo } = abrir({
      [`PATCH ${CAMINHO}`]: respostaJson(409, { detalhe }),
      [`GET ${CAMINHO}`]: respostaJson(200, ATUAL),
    });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Remarcar" }));

    expect(await within(dialogo).findByText(detalhe)).toBeTruthy();
    expect(reverter).toHaveBeenCalledOnce();
    expect(aoConcluir).not.toHaveBeenCalled();
    // Depois do erro, resta fechar; fechar não devolve o evento de novo.
    expect(within(dialogo).queryByRole("button", { name: "Remarcar" })).toBeNull();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Fechar" }));
    expect(reverter).toHaveBeenCalledOnce();
    expect(aoFechar).toHaveBeenCalledOnce();
  });

  it("422 fora da grade também devolve o evento", async () => {
    const detalhe = "Fora do horário de atendimento: quinta-feira, 08/10/2026, das 09:00 às 10:00.";
    const { api, reverter, dialogo } = abrir({ [`PATCH ${CAMINHO}`]: respostaJson(422, { detalhe }) });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Remarcar" }));

    expect(await within(dialogo).findByText(detalhe)).toBeTruthy();
    expect(reverter).toHaveBeenCalledOnce();
    // Só o 409 relê o agendamento
    expect(chamadas(api)).toEqual([`PATCH ${CAMINHO}`]);
  });

  it("409 com o registro alterado por outra pessoa devolve o evento e recarrega a agenda (DF2-5)", async () => {
    const { reverter, aoConcluir, dialogo } = abrir({
      [`PATCH ${CAMINHO}`]: respostaJson(409, { detalhe: "Alterado por outra pessoa." }),
      [`GET ${CAMINHO}`]: respostaJson(200, { ...ATUAL, atualizado_em: "2026-10-06T11:00:00-03:00" }),
    });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Remarcar" }));

    await waitFor(() => expect(aoConcluir).toHaveBeenCalled());
    expect(reverter).toHaveBeenCalledOnce();
    expect(aoConcluir).toHaveBeenCalledWith({
      mensagem: "Outra pessoa alterou este agendamento. Os dados foram recarregados.",
      severidade: "warning",
    });
    expect(screen.queryByText("Alterado por outra pessoa.")).toBeNull();
  });
});
