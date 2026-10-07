// Rotas do conteúdo clínico (Etapa 7). Todas pedem que o 401 não leve ao
// login: a tela pede a senha de novo e repete a operação, sem perder o texto
// (DF4-3). Nenhuma função escreve no console o corpo enviado nem o recebido
// (regra 6).

import { requisicao } from "./cliente";
import type { Adendo, MotivoEncerramento, Prontuario, ProntuarioResumo, Sessao } from "./tipos";

const CLINICO = { semSairNo401: true } as const;

export function listarProntuarios(sinal?: AbortSignal): Promise<ProntuarioResumo[]> {
  return requisicao<ProntuarioResumo[]>("GET", "/api/prontuarios", { ...CLINICO, sinal });
}

/** Grava "visualizar" na auditoria (D-E7-3): a tela lê uma vez ao abrir. */
export function obterProntuarioDoPaciente(pacienteId: string, sinal?: AbortSignal): Promise<Prontuario> {
  return requisicao<Prontuario>("GET", `/api/pacientes/${pacienteId}/prontuario`, { ...CLINICO, sinal });
}

export function alterarProntuario(
  id: string,
  dados: { demanda_inicial: string | null; objetivos_trabalho: string | null; atualizado_em: string },
): Promise<Prontuario> {
  return requisicao<Prontuario>("PATCH", `/api/prontuarios/${id}`, { ...CLINICO, corpo: dados });
}

export function encerrarProntuario(
  id: string,
  dados: { motivo: MotivoEncerramento; data_encerramento: string; observacoes: string | null },
): Promise<Prontuario> {
  return requisicao<Prontuario>("POST", `/api/prontuarios/${id}/encerrar`, { ...CLINICO, corpo: dados });
}

export function reabrirProntuario(id: string): Promise<Prontuario> {
  return requisicao<Prontuario>("POST", `/api/prontuarios/${id}/reabrir`, CLINICO);
}

/** Cria a sessão em rascunho, sem texto. O prontuário nasce com a primeira (D-E7-1). */
export function criarSessao(agendamentoId: string): Promise<Sessao> {
  return requisicao<Sessao>("POST", "/api/sessoes", { ...CLINICO, corpo: { agendamento_id: agendamentoId } });
}

/** Grava "visualizar" na auditoria (D-E7-3). */
export function obterSessao(id: string, sinal?: AbortSignal): Promise<Sessao> {
  return requisicao<Sessao>("GET", `/api/sessoes/${id}`, { ...CLINICO, sinal });
}

export function alterarSessao(
  id: string,
  dados: { anotacoes_topicos: string | null; registro_evolucao: string | null; atualizado_em: string },
): Promise<Sessao> {
  return requisicao<Sessao>("PATCH", `/api/sessoes/${id}`, { ...CLINICO, corpo: dados });
}

export function finalizarSessao(id: string, atualizadoEm: string): Promise<Sessao> {
  return requisicao<Sessao>("POST", `/api/sessoes/${id}/finalizar`, {
    ...CLINICO,
    corpo: { atualizado_em: atualizadoEm },
  });
}

/** Só rascunho. Responde 204. */
export function excluirSessao(id: string): Promise<void> {
  return requisicao<void>("DELETE", `/api/sessoes/${id}`, CLINICO);
}

export function criarAdendo(sessaoId: string, texto: string): Promise<Adendo> {
  return requisicao<Adendo>("POST", `/api/sessoes/${sessaoId}/adendos`, { ...CLINICO, corpo: { texto } });
}
