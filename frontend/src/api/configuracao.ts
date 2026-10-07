// Configuração de atendimento e grade de horários do psicólogo. Qualquer
// usuário logado lê as de qualquer psicólogo (D-E4-4).

import { ErroApi, requisicao } from "./cliente";
import type { ConfiguracaoAtendimento, HorarioAtendimento } from "./tipos";

/** Sem configuração cadastrada, o backend responde 404; aqui isso vira null. */
export async function obterConfiguracao(
  psicologoId: string,
  sinal?: AbortSignal,
): Promise<ConfiguracaoAtendimento | null> {
  try {
    return await requisicao<ConfiguracaoAtendimento>("GET", `/api/usuarios/${psicologoId}/configuracao`, { sinal });
  } catch (erro) {
    if (erro instanceof ErroApi && erro.status === 404) {
      return null;
    }
    throw erro;
  }
}

export function listarHorarios(psicologoId: string, sinal?: AbortSignal): Promise<HorarioAtendimento[]> {
  return requisicao<HorarioAtendimento[]>("GET", `/api/usuarios/${psicologoId}/horarios`, { sinal });
}
