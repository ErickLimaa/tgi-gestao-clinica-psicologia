// Rotas da agenda (Etapas 6, 8 e 10 do backend). Horários sempre com o
// deslocamento, como "2026-10-13T14:00:00-03:00" (DF3-1).

import { requisicao } from "./cliente";
import type {
  Agendamento,
  AgendamentoListado,
  Frequencia,
  IntervaloLivre,
  Modalidade,
  StatusAgendamento,
  SugestaoCobranca,
} from "./tipos";

export interface FiltroAgenda {
  /** Sem ele, todos os psicólogos (a tela inicial da secretária). */
  psicologo_id?: string;
  /** Período semiaberto: início a partir de `de` e antes de `ate` (D-E6-8). */
  de?: string;
  ate?: string;
  status?: StatusAgendamento;
  /** Só os agendamentos do psicólogo logado ainda sem sessão (F4). */
  sem_sessao?: boolean;
}

export interface DadosAgendamento {
  paciente_id: string;
  psicologo_id: string;
  inicio: string;
  /** Sem ele, o backend usa a duração da configuração do psicólogo. */
  fim?: string;
  modalidade: Modalidade;
}

export interface DadosSerie extends DadosAgendamento {
  frequencia: Frequencia;
  /** Data pura, inclusiva (V12). */
  data_final: string;
}

export interface DadosCobranca {
  valor?: string;
  data_vencimento?: string;
}

export function listarAgendamentos(filtro: FiltroAgenda, sinal?: AbortSignal): Promise<AgendamentoListado[]> {
  const parametros = new URLSearchParams();
  for (const [chave, valor] of Object.entries(filtro)) {
    if (valor !== undefined) {
      parametros.set(chave, String(valor));
    }
  }
  return requisicao<AgendamentoListado[]>("GET", `/api/agendamentos?${parametros.toString()}`, { sinal });
}

export function obterAgendamento(id: string): Promise<Agendamento> {
  return requisicao<Agendamento>("GET", `/api/agendamentos/${id}`);
}

export function criarAgendamento(dados: DadosAgendamento): Promise<Agendamento> {
  return requisicao<Agendamento>("POST", "/api/agendamentos", { corpo: dados });
}

/** Tudo ou nada: na recusa, o 422 traz "ocorrencias" com cada data e o motivo (D-E6-2). */
export function criarSerie(dados: DadosSerie): Promise<Agendamento[]> {
  return requisicao<Agendamento[]>("POST", "/api/agendamentos/recorrentes", { corpo: dados });
}

export function alterarAgendamento(
  id: string,
  dados: Partial<DadosAgendamento> & { atualizado_em: string },
): Promise<Agendamento> {
  return requisicao<Agendamento>("PATCH", `/api/agendamentos/${id}`, { corpo: dados });
}

export function confirmarAgendamento(id: string): Promise<Agendamento> {
  return requisicao<Agendamento>("POST", `/api/agendamentos/${id}/confirmar`);
}

/** Pelo profissional, nunca envia cobrar. */
export function cancelarPeloProfissional(id: string): Promise<Agendamento> {
  return requisicao<Agendamento>("POST", `/api/agendamentos/${id}/cancelar`, {
    corpo: { origem: "profissional" },
  });
}

/** Pelo paciente, cobrar é sempre enviado (V1). */
export function cancelarPeloPaciente(id: string, cobrar: boolean, cobranca: DadosCobranca = {}): Promise<Agendamento> {
  return requisicao<Agendamento>("POST", `/api/agendamentos/${id}/cancelar`, {
    corpo: { origem: "paciente", cobrar, ...cobranca },
  });
}

export function marcarFalta(id: string, cobrar: boolean, cobranca: DadosCobranca = {}): Promise<Agendamento> {
  return requisicao<Agendamento>("POST", `/api/agendamentos/${id}/falta`, { corpo: { cobrar, ...cobranca } });
}

/** Sem valor, vale o valor acordado do paciente (D-E8-1). */
export function marcarRealizado(id: string, cobranca: DadosCobranca = {}): Promise<Agendamento> {
  return requisicao<Agendamento>("POST", `/api/agendamentos/${id}/realizado`, { corpo: cobranca });
}

export function obterSugestaoCobranca(id: string, sinal?: AbortSignal): Promise<SugestaoCobranca> {
  return requisicao<SugestaoCobranca>("GET", `/api/agendamentos/${id}/sugestao-cobranca`, { sinal });
}

/**
 * Intervalos livres do psicólogo na data, no fuso da clínica: o mesmo cálculo
 * da função horarios_livres do assistente. `data` como "2026-10-08".
 */
export function listarHorariosLivres(psicologoId: string, data: string, sinal?: AbortSignal): Promise<IntervaloLivre[]> {
  const parametros = new URLSearchParams({ data });
  return requisicao<IntervaloLivre[]>("GET", `/api/usuarios/${psicologoId}/horarios-livres?${parametros.toString()}`, {
    sinal,
  });
}
