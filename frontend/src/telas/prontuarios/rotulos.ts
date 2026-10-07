// Rótulos das situações e dos motivos do módulo clínico. Os valores são os do banco.

import type { MotivoEncerramento, SituacaoProntuario, SituacaoSessao } from "../../api/tipos";

export const ROTULO_SITUACAO_PRONTUARIO: Record<SituacaoProntuario, string> = {
  em_acompanhamento: "Em acompanhamento",
  encerrado: "Encerrado",
};

export const ROTULO_SITUACAO_SESSAO: Record<SituacaoSessao, string> = {
  rascunho: "Rascunho",
  finalizado: "Finalizada",
};

export const MOTIVOS_ENCERRAMENTO: { valor: MotivoEncerramento; rotulo: string }[] = [
  { valor: "alta", rotulo: "Alta" },
  { valor: "encaminhamento", rotulo: "Encaminhamento" },
  { valor: "desistencia", rotulo: "Desistência" },
  { valor: "outro", rotulo: "Outro" },
];

export const ROTULO_MOTIVO = Object.fromEntries(
  MOTIVOS_ENCERRAMENTO.map(({ valor, rotulo }) => [valor, rotulo]),
) as Record<MotivoEncerramento, string>;

/** Texto opcional vazio vai como null (regra 7 do backend). */
export function textoOuNull(valor: string): string | null {
  return valor.trim() ? valor : null;
}
