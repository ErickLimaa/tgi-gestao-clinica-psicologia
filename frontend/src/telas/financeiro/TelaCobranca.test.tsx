import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import type { CobrancaDetalhe, Usuario } from "../../api/tipos";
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
import { detalhe, pagamento, PARCIAL } from "../../testes/financeiro";
import { ADULTO, AGORA_TESTE } from "../../testes/pacientes";
import { AVISO_CANCELAMENTO_DEFINITIVO, COBRANCA_ALTERADA, EXPLICA_CORRECAO } from "./DialogosFinanceiro";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "./TelaCobranca";
import "../agenda/TelaAgenda";

const ID = PARCIAL.id;
const CAMINHO = `/api/cobrancas/${ID}`;

type Rotas = Parameters<typeof simularApiLogado>[1];

/** Leituras em sequência: a primeira é a abertura; as seguintes, depois de cada ação. */
function leituras(...versoes: CobrancaDetalhe[]) {
  let vez = 0;
  return () => respostaJson(200, versoes[Math.min(vez++, versoes.length - 1)]);
}

async function abrir(usuario: Usuario, cobranca: CobrancaDetalhe = PARCIAL, rotas: Rotas = {}) {
  const api = simularApiLogado(usuario, { [`GET ${CAMINHO}`]: respostaJson(200, cobranca), ...rotas });
  renderizarAppComEndereco(`/financeiro/${ID}`);
  await screen.findByRole("heading", { name: "Maria Souza" });
  return api;
}

function botoes(): string[] {
  return ["Registrar pagamento", "Alterar vencimento", "Alterar valor", "Cancelar cobrança"].filter((nome) =>
    screen.queryByRole("button", { name: nome }),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("detalhe da cobrança", () => {
  it("mostra paciente, psicólogo, atendimento, valores, vencimento, situação e pagamentos", async () => {
    await abrir(SECRETARIA);

    const texto = document.body.textContent ?? "";
    expect(texto).toContain(PSICOLOGA.nome);
    expect(texto).toContain("terça-feira, 06/10/2026, às 10:00");
    expect(texto).toContain("R$ 150,00");
    expect(texto).toContain("R$ 100,00");
    expect(texto).toContain("20/10/2026");
    expect(texto).toContain("Parcial");
    expect(screen.getByRole("link", { name: /Maria Souza/ }).getAttribute("href")).toBe(`/pacientes/${ADULTO.id}`);
    const pagamentos = screen.getByRole("table", { name: "Pagamentos" });
    expect(pagamentos.textContent).toContain("06/10/2026");
    expect(pagamentos.textContent).toContain("R$ 50,00");
    expect(pagamentos.textContent).toContain("Pix");
    expect(pagamentos.textContent).toContain(SECRETARIA.nome);
  });

  it("a secretária não vê Alterar valor nem Cancelar", async () => {
    await abrir(SECRETARIA, detalhe());
    expect(botoes()).toEqual(["Registrar pagamento", "Alterar vencimento"]);
  });

  it("o psicólogo do atendimento vê tudo, e Cancelar só sem pagamentos", async () => {
    await abrir(PSICOLOGA, detalhe());
    expect(botoes()).toEqual(["Registrar pagamento", "Alterar vencimento", "Alterar valor", "Cancelar cobrança"]);
  });

  it("com pagamentos, o psicólogo não vê Cancelar", async () => {
    await abrir(PSICOLOGA);
    expect(botoes()).toEqual(["Registrar pagamento", "Alterar vencimento", "Alterar valor"]);
  });

  it("cancelada mostra o motivo e nenhuma ação", async () => {
    await abrir(PSICOLOGA, detalhe({ cancelada: true, situacao: "cancelada", saldo: "0.00", motivo_cancelamento: "isencao" }));
    expect(botoes()).toEqual([]);
    expect(document.body.textContent).toContain("Isenção");
  });

  it("o atendimento abre a agenda naquele dia, sem nada no endereço", async () => {
    await abrir(SECRETARIA, PARCIAL, {
      "GET /api/usuarios/psicologos": respostaJson(200, [{ id: PSICOLOGA.id, nome: PSICOLOGA.nome }]),
      [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, []),
      "GET /api/agendamentos": respostaJson(200, []),
    });
    fireEvent.click(screen.getByRole("link", { name: /06\/10\/2026, às 10:00/ }));

    expect(await screen.findByRole("heading", { name: "terça-feira, 6 de outubro de 2026" })).toBeTruthy();
    expect(screen.getByTestId("endereco").textContent).toBe("/agenda");
  });
});

describe("pagamentos", () => {
  it("registrar vem com o saldo e envia valor com ponto, data e forma", async () => {
    const quitada = detalhe({ total_pago: "150.00", saldo: "0.00", situacao: "quitada" }, [pagamento(), pagamento({ id: "p2", valor: "100.00" })]);
    const api = await abrir(SECRETARIA, PARCIAL, {
      [`GET ${CAMINHO}`]: leituras(PARCIAL, quitada),
      [`POST ${CAMINHO}/pagamentos`]: respostaJson(201, pagamento({ id: "p2", valor: "100.00" })),
    });
    fireEvent.click(screen.getByRole("button", { name: "Registrar pagamento" }));
    const dialogo = screen.getByRole("dialog", { name: "Registrar pagamento" });
    expect(campo("Valor", dialogo).value).toBe("100,00");
    escolherOpcao("Forma de pagamento", "Cartão de débito", dialogo);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Registrar" }));

    expect(await screen.findByText("Pagamento registrado.")).toBeTruthy();
    expect(corpoEnviado(api, `POST ${CAMINHO}/pagamentos`)).toEqual({
      valor: "100.00",
      data_pagamento: "2026-10-06",
      forma_pagamento: "cartao_debito",
    });
    // O detalhe é lido de novo depois da ação
    await waitFor(() => expect(document.body.textContent).toContain("Quitada"));
    expect(chamadas(api).filter((c) => c === `GET ${CAMINHO}`)).toHaveLength(2);
  });

  it("422 de valor acima do saldo mostra o detalhe", async () => {
    const mensagem = "O pagamento passa do valor da cobrança. O saldo restante é de R$ 100,00.";
    await abrir(SECRETARIA, PARCIAL, {
      [`POST ${CAMINHO}/pagamentos`]: respostaJson(422, { detalhe: mensagem, erros: [{ campo: "valor", mensagem }] }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Registrar pagamento" }));
    const dialogo = screen.getByRole("dialog", { name: "Registrar pagamento" });
    digitar("Valor", "120", dialogo);
    escolherOpcao("Forma de pagamento", "Pix", dialogo);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Registrar" }));

    expect(await within(dialogo).findAllByText(mensagem)).toHaveLength(2);
    expect(campo("Valor", dialogo).getAttribute("aria-invalid")).toBe("true");
  });

  it("corrigir envia só data e forma, com o atualizado_em, e explica o valor", async () => {
    const api = await abrir(SECRETARIA, PARCIAL, {
      [`PATCH /api/pagamentos/${pagamento().id}`]: respostaJson(200, pagamento({ forma_pagamento: "dinheiro" })),
    });
    fireEvent.click(screen.getByRole("button", { name: "Corrigir pagamento 1" }));
    const dialogo = screen.getByRole("dialog", { name: "Corrigir pagamento" });
    expect(within(dialogo).getByText(EXPLICA_CORRECAO)).toBeTruthy();
    escolherOpcao("Forma de pagamento", "Dinheiro", dialogo);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Pagamento corrigido.")).toBeTruthy();
    expect(corpoEnviado(api, `PATCH /api/pagamentos/${pagamento().id}`)).toEqual({
      data_pagamento: "2026-10-06",
      forma_pagamento: "dinheiro",
      atualizado_em: pagamento().atualizado_em,
    });
  });

  it("excluir pede confirmação e chama a rota", async () => {
    const api = await abrir(SECRETARIA, PARCIAL, {
      [`GET ${CAMINHO}`]: leituras(PARCIAL, detalhe()),
      [`DELETE /api/pagamentos/${pagamento().id}`]: new Response(null, { status: 204 }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Excluir pagamento 1" }));
    const confirmacao = screen.getByRole("dialog", { name: "Excluir pagamento" });
    expect(chamadas(api)).not.toContain(`DELETE /api/pagamentos/${pagamento().id}`);
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Excluir" }));

    expect(await screen.findByText("Pagamento excluído.")).toBeTruthy();
    expect(chamadas(api)).toContain(`DELETE /api/pagamentos/${pagamento().id}`);
    await waitFor(() => expect(document.body.textContent).toContain("Nenhum pagamento registrado."));
  });
});

describe("valor, vencimento e cancelamento", () => {
  it("alterar valor envia o atualizado_em", async () => {
    const api = await abrir(PSICOLOGA, detalhe(), {
      [`PATCH ${CAMINHO}`]: respostaJson(200, detalhe({ valor: "180.00", saldo: "180.00" })),
    });
    fireEvent.click(screen.getByRole("button", { name: "Alterar valor" }));
    const dialogo = screen.getByRole("dialog", { name: "Alterar valor" });
    digitar("Valor da cobrança", "180");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Valor alterado.")).toBeTruthy();
    expect(corpoEnviado(api, `PATCH ${CAMINHO}`)).toEqual({ valor: "180.00", atualizado_em: detalhe().atualizado_em });
  });

  it("422 de valor abaixo do pago mostra o detalhe", async () => {
    const mensagem = "O valor da cobrança não pode ficar abaixo do total já pago, de R$ 50,00.";
    await abrir(PSICOLOGA, PARCIAL, {
      [`PATCH ${CAMINHO}`]: respostaJson(422, { detalhe: mensagem, erros: [{ campo: "valor", mensagem }] }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Alterar valor" }));
    const dialogo = screen.getByRole("dialog", { name: "Alterar valor" });
    digitar("Valor da cobrança", "30");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await within(dialogo).findAllByText(mensagem)).toHaveLength(2);
  });

  it("409 do controle otimista recarrega o diálogo com o aviso (DF2-5)", async () => {
    const alterada = detalhe({ valor: "170.00", saldo: "170.00", atualizado_em: "2026-10-06T13:00:00-03:00" });
    await abrir(PSICOLOGA, detalhe(), {
      [`GET ${CAMINHO}`]: leituras(detalhe(), alterada),
      [`PATCH ${CAMINHO}`]: respostaJson(409, { detalhe: "Esta cobrança foi alterada por outra pessoa." }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Alterar valor" }));
    const dialogo = screen.getByRole("dialog", { name: "Alterar valor" });
    digitar("Valor da cobrança", "180");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await within(dialogo).findByText(COBRANCA_ALTERADA)).toBeTruthy();
    expect(campo("Valor da cobrança", dialogo).value).toBe("170,00");
  });

  it("a secretária altera o vencimento, sem enviar valor", async () => {
    const api = await abrir(SECRETARIA, detalhe(), {
      [`PATCH ${CAMINHO}`]: respostaJson(200, detalhe({ data_vencimento: null })),
    });
    fireEvent.click(screen.getByRole("button", { name: "Alterar vencimento" }));
    const dialogo = screen.getByRole("dialog", { name: "Alterar vencimento" });
    const data = document.querySelector('input[name="cobranca-vencimento"]') as HTMLInputElement;
    fireEvent.change(data, { target: { value: "05/10/2026" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Vencimento alterado.")).toBeTruthy();
    expect(corpoEnviado(api, `PATCH ${CAMINHO}`)).toEqual({ data_vencimento: "2026-10-05", atualizado_em: detalhe().atualizado_em });
  });

  it("cancelar envia o motivo e mostra o aviso de definitivo", async () => {
    const api = await abrir(PSICOLOGA, detalhe(), {
      [`POST ${CAMINHO}/cancelar`]: respostaJson(200, detalhe({ cancelada: true, situacao: "cancelada" })),
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar cobrança" }));
    const dialogo = screen.getByRole("dialog", { name: "Cancelar cobrança" });
    expect(within(dialogo).getByText(AVISO_CANCELAMENTO_DEFINITIVO)).toBeTruthy();
    escolherOpcao("Motivo", "Isenção", dialogo);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Cancelar cobrança" }));

    expect(await screen.findByText("Cobrança cancelada.")).toBeTruthy();
    expect(corpoEnviado(api, `POST ${CAMINHO}/cancelar`)).toEqual({ motivo: "isencao" });
  });

  it("409 de cobrança com pagamento mostra o detalhe", async () => {
    const mensagem = "Esta cobrança tem pagamentos e não pode ser cancelada. Para corrigir o valor, altere a cobrança.";
    await abrir(PSICOLOGA, detalhe(), { [`POST ${CAMINHO}/cancelar`]: respostaJson(409, { detalhe: mensagem }) });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar cobrança" }));
    const dialogo = screen.getByRole("dialog", { name: "Cancelar cobrança" });
    escolherOpcao("Motivo", "Erro de lançamento", dialogo);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Cancelar cobrança" }));

    expect(await within(dialogo).findByText(mensagem)).toBeTruthy();
  });

  it("403 de cobrança de outro psicólogo mostra o detalhe", async () => {
    const mensagem = "Você só tem acesso às cobranças dos seus próprios atendimentos.";
    simularApiLogado(PSICOLOGA, { [`GET ${CAMINHO}`]: respostaJson(403, { detalhe: mensagem }) });
    renderizarAppComEndereco(`/financeiro/${ID}`);
    expect(await screen.findByText(mensagem)).toBeTruthy();
  });
});
