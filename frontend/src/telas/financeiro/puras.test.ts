import { describe, expect, it } from "vitest";

import { ADMIN, PSICOLOGA, SECRETARIA } from "../../testes/auxiliares";
import { cobranca, PSICOLOGO_OUTRO } from "../../testes/financeiro";
import type { AcaoCobranca } from "./permissoesFinanceiro";
import { acessaFinanceiro, acoesDaCobranca } from "./permissoesFinanceiro";
import { estaVencida } from "./situacao";
import { totaisDasCobrancas } from "./totais";

const OUTRO_PSICOLOGO = { ...PSICOLOGA, id: PSICOLOGO_OUTRO.id, nome: PSICOLOGO_OUTRO.nome };
const ordenadas = (acoes: Set<AcaoCobranca>) => [...acoes].sort();

describe("matriz de ações da cobrança (D-E8-2)", () => {
  const PENDENTE = cobranca();
  const PARCIAL = cobranca({ total_pago: "50.00", saldo: "100.00", situacao: "parcial" });
  const QUITADA = cobranca({ total_pago: "150.00", saldo: "0.00", situacao: "quitada" });
  const CANCELADA = cobranca({ cancelada: true, situacao: "cancelada", saldo: "0.00", motivo_cancelamento: "isencao" });

  it("a secretária recebe, corrige, exclui e muda o vencimento, mas não muda valor nem cancela", () => {
    expect(ordenadas(acoesDaCobranca(SECRETARIA, PENDENTE))).toEqual(
      ["alterar_vencimento", "corrigir_pagamento", "excluir_pagamento", "registrar_pagamento"].sort(),
    );
  });

  it("o psicólogo do atendimento também muda o valor e cancela sem pagamentos", () => {
    expect(ordenadas(acoesDaCobranca(PSICOLOGA, PENDENTE))).toEqual(
      ["alterar_valor", "alterar_vencimento", "cancelar", "corrigir_pagamento", "excluir_pagamento", "registrar_pagamento"].sort(),
    );
  });

  it("com pagamentos, não há cancelar; quitada, não há registrar", () => {
    expect(acoesDaCobranca(PSICOLOGA, PARCIAL).has("cancelar")).toBe(false);
    expect(acoesDaCobranca(PSICOLOGA, PARCIAL).has("registrar_pagamento")).toBe(true);
    expect(acoesDaCobranca(PSICOLOGA, QUITADA).has("registrar_pagamento")).toBe(false);
    expect(acoesDaCobranca(PSICOLOGA, QUITADA).has("alterar_valor")).toBe(true);
  });

  it("cancelada não tem ações", () => {
    expect(acoesDaCobranca(PSICOLOGA, CANCELADA).size).toBe(0);
    expect(acoesDaCobranca(SECRETARIA, CANCELADA).size).toBe(0);
  });

  it("outro psicólogo, mesmo com acesso administrativo, e o administrador não têm ações", () => {
    expect(acoesDaCobranca(OUTRO_PSICOLOGO, PENDENTE).size).toBe(0);
    expect(acoesDaCobranca({ ...OUTRO_PSICOLOGO, acesso_administrativo: true }, PENDENTE).size).toBe(0);
    expect(acoesDaCobranca(ADMIN, PENDENTE).size).toBe(0);
  });

  it("só secretária e psicólogo acessam o financeiro", () => {
    expect(acessaFinanceiro(SECRETARIA)).toBe(true);
    expect(acessaFinanceiro(PSICOLOGA)).toBe(true);
    expect(acessaFinanceiro(ADMIN)).toBe(false);
  });
});

describe("vencida", () => {
  const HOJE = "2026-10-06";
  it("vencimento antes de hoje e ainda com saldo", () => {
    expect(estaVencida({ data_vencimento: "2026-10-05", situacao: "pendente" }, HOJE)).toBe(true);
    expect(estaVencida({ data_vencimento: "2026-10-05", situacao: "parcial" }, HOJE)).toBe(true);
  });

  it("não vence hoje, sem vencimento, quitada nem cancelada", () => {
    expect(estaVencida({ data_vencimento: HOJE, situacao: "pendente" }, HOJE)).toBe(false);
    expect(estaVencida({ data_vencimento: null, situacao: "pendente" }, HOJE)).toBe(false);
    expect(estaVencida({ data_vencimento: "2026-10-01", situacao: "quitada" }, HOJE)).toBe(false);
    expect(estaVencida({ data_vencimento: "2026-10-01", situacao: "cancelada" }, HOJE)).toBe(false);
  });
});

describe("totais (DF5-1 e DF5-2)", () => {
  it("somam em centavos exatos e ignoram as canceladas", () => {
    const lista = [
      cobranca({ valor: "0.10", total_pago: "0.00", saldo: "0.10" }),
      cobranca({ valor: "0.20", total_pago: "0.20", saldo: "0.00", situacao: "quitada" }),
      cobranca({ valor: "999.99", total_pago: "0.00", saldo: "0.00", cancelada: true, situacao: "cancelada" }),
    ];
    expect(totaisDasCobrancas(lista)).toEqual({ cobrado: "0.30", recebido: "0.20", emAberto: "0.10" });
  });

  it("sem cobranças, tudo zero", () => {
    expect(totaisDasCobrancas([])).toEqual({ cobrado: "0.00", recebido: "0.00", emAberto: "0.00" });
  });

  it("valor zero entra como zero", () => {
    expect(totaisDasCobrancas([cobranca({ valor: "0.00", total_pago: "0.00", saldo: "0.00", situacao: "quitada" })]))
      .toEqual({ cobrado: "0.00", recebido: "0.00", emAberto: "0.00" });
  });
});
