// Texto do motivo da sugestão de cobrança, montado a partir dos campos que o
// backend devolve (D-E8-3). A sugestão só pré-marca a resposta; quem decide é
// o psicólogo.

import type { SugestaoCobranca } from "../../api/tipos";

const SEM_CONFIGURACAO = "O psicólogo não tem configuração de atendimento.";

function horas(quantidade: number): string {
  return quantidade === 1 ? "1 hora" : `${quantidade} horas`;
}

export function motivoDaFalta(sugestao: SugestaoCobranca): string {
  if (sugestao.cobra_falta === null) {
    return SEM_CONFIGURACAO;
  }
  return sugestao.cobra_falta
    ? "A configuração prevê cobrança de falta."
    : "A configuração não prevê cobrança de falta.";
}

export function motivoDoCancelamento(sugestao: SugestaoCobranca): string {
  const { tardio } = sugestao.cancelamento_pelo_paciente;
  const antecedencia = sugestao.antecedencia_cancelamento_horas;
  if (tardio === null || antecedencia === null) {
    return SEM_CONFIGURACAO;
  }
  if (!tardio) {
    return `Cancelamento com ${horas(antecedencia)} ou mais de antecedência.`;
  }
  const base = `Cancelamento com menos de ${horas(antecedencia)} de antecedência`;
  return sugestao.cobra_cancelamento_tardio
    ? `${base}.`
    : `${base}, e a configuração não prevê cobrança de cancelamento tardio.`;
}
