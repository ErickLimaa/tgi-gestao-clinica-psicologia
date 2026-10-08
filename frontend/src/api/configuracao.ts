// Configuração de atendimento e grade de horários do psicólogo. Qualquer
// usuário logado lê as de qualquer psicólogo (D-E4-4). Escrevem o próprio
// psicólogo e quem tem acesso administrativo (V6): o backend garante.

import { ErroApi, requisicao } from "./cliente";
import type { ConfiguracaoAtendimento, DadosConfiguracao, DadosHorario, HorarioAtendimento } from "./tipos";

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

/** Grava a configuração. Sem atualizado_em, cria a que faltava (D-E4-2). */
export function salvarConfiguracao(psicologoId: string, dados: DadosConfiguracao): Promise<ConfiguracaoAtendimento> {
  return requisicao<ConfiguracaoAtendimento>("PUT", `/api/usuarios/${psicologoId}/configuracao`, { corpo: dados });
}

export function listarHorarios(psicologoId: string, sinal?: AbortSignal): Promise<HorarioAtendimento[]> {
  return requisicao<HorarioAtendimento[]>("GET", `/api/usuarios/${psicologoId}/horarios`, { sinal });
}

export function criarHorario(psicologoId: string, dados: DadosHorario): Promise<HorarioAtendimento> {
  return requisicao<HorarioAtendimento>("POST", `/api/usuarios/${psicologoId}/horarios`, { corpo: dados });
}

export function alterarHorario(
  horarioId: string,
  dados: DadosHorario & { atualizado_em: string },
): Promise<HorarioAtendimento> {
  return requisicao<HorarioAtendimento>("PATCH", `/api/horarios/${horarioId}`, { corpo: dados });
}

/** O bloco é excluído de verdade, sem atualizado_em (D-E4-3). Responde 204. */
export function excluirHorario(horarioId: string): Promise<void> {
  return requisicao<void>("DELETE", `/api/horarios/${horarioId}`);
}
