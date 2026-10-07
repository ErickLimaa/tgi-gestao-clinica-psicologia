import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { DialogoConfirmacao } from "./DialogoConfirmacao";

function abrir(extra: Partial<Parameters<typeof DialogoConfirmacao>[0]> = {}) {
  const aoConfirmar = vi.fn();
  const aoCancelar = vi.fn();
  render(
    <DialogoConfirmacao
      aberto
      titulo="Desativar paciente"
      mensagem="Tem certeza?"
      rotuloConfirmar="Desativar"
      aoConfirmar={aoConfirmar}
      aoCancelar={aoCancelar}
      {...extra}
    />,
  );
  return { aoConfirmar, aoCancelar };
}

describe("DialogoConfirmacao", () => {
  it("mostra o título e a mensagem e confirma", () => {
    const { aoConfirmar } = abrir();
    expect(screen.getByRole("dialog", { name: "Desativar paciente" })).toBeTruthy();
    expect(screen.getByText("Tem certeza?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Desativar" }));
    expect(aoConfirmar).toHaveBeenCalledOnce();
  });

  it("cancela", () => {
    const { aoCancelar, aoConfirmar } = abrir();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(aoCancelar).toHaveBeenCalledOnce();
    expect(aoConfirmar).not.toHaveBeenCalled();
  });

  it("ocupado, desliga os botões", () => {
    abrir({ ocupado: true });
    expect(screen.getByRole("button", { name: "Desativar" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Cancelar" }).hasAttribute("disabled")).toBe(true);
  });

  it("mostra o erro do backend", () => {
    abrir({ erro: "Este paciente tem 2 agendamentos futuros em aberto." });
    expect(screen.getByText("Este paciente tem 2 agendamentos futuros em aberto.")).toBeTruthy();
  });

  it("só com Fechar, depois de um erro que encerra a ação", () => {
    const { aoCancelar, aoConfirmar } = abrir({ somenteFechar: true, erro: "Horário ocupado." });
    expect(screen.queryByRole("button", { name: "Desativar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(aoCancelar).toHaveBeenCalledOnce();
    expect(aoConfirmar).not.toHaveBeenCalled();
  });

  it("fechado, não aparece", () => {
    abrir({ aberto: false });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
