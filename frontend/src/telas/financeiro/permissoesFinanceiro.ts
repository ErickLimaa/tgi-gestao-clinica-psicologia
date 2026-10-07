// Quem vê o quê no financeiro (D-E8-2). Só conveniência (regra 5): quem
// garante é o ServicoFinanceiro.
// - A secretária vê todas as cobranças, registra, corrige e exclui pagamentos
//   e muda o vencimento.
// - O psicólogo vê só as dos próprios atendimentos, faz o mesmo que a
//   secretária nelas e é o único que muda o valor e cancela.
// - O administrador (perfil) não acessa o financeiro.

import type { Cobranca, Usuario } from "../../api/tipos";
import { paraCentavos } from "../../utilitarios/dinheiro";

export type AcaoCobranca =
  | "registrar_pagamento"
  | "corrigir_pagamento"
  | "excluir_pagamento"
  | "alterar_vencimento"
  | "alterar_valor"
  | "cancelar";

export function acessaFinanceiro(usuario: Usuario): boolean {
  return usuario.perfil === "secretaria" || usuario.perfil === "psicologo";
}

/** A secretária, ou o psicólogo do atendimento. */
export function participaDaCobranca(usuario: Usuario, cobranca: Pick<Cobranca, "psicologo">): boolean {
  return usuario.perfil === "secretaria" || ehPsicologoDaCobranca(usuario, cobranca);
}

export function ehPsicologoDaCobranca(usuario: Usuario, cobranca: Pick<Cobranca, "psicologo">): boolean {
  return usuario.perfil === "psicologo" && usuario.id === cobranca.psicologo.id;
}

/** As ações que aparecem no detalhe da cobrança, conforme o perfil e a situação. */
export function acoesDaCobranca(usuario: Usuario, cobranca: Cobranca): Set<AcaoCobranca> {
  const acoes = new Set<AcaoCobranca>();
  if (cobranca.cancelada || !participaDaCobranca(usuario, cobranca)) {
    return acoes;
  }
  if (paraCentavos(cobranca.saldo) > 0) {
    acoes.add("registrar_pagamento");
  }
  acoes.add("corrigir_pagamento");
  acoes.add("excluir_pagamento");
  acoes.add("alterar_vencimento");
  if (ehPsicologoDaCobranca(usuario, cobranca)) {
    acoes.add("alterar_valor");
    if (paraCentavos(cobranca.total_pago) === 0) {
      acoes.add("cancelar");
    }
  }
  return acoes;
}
