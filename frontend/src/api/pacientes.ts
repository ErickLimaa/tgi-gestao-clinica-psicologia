// Rotas de pacientes e responsáveis legais (Etapa 5 do backend).

import { requisicao } from "./cliente";
import type { AtendimentosDoMes, DadosPaciente, DadosResponsavel, Paciente, PacienteDetalhe, Responsavel } from "./tipos";

export interface FiltroPacientes {
  /** Início do nome, ou do CPF quando só tem dígitos. O backend decide. */
  busca?: string;
  /** Sem ele, traz ativos e inativos. */
  ativo?: boolean;
}

export function listarPacientes(filtro: FiltroPacientes, sinal?: AbortSignal): Promise<Paciente[]> {
  const parametros = new URLSearchParams();
  const busca = filtro.busca?.trim();
  if (busca) {
    parametros.set("busca", busca);
  }
  if (filtro.ativo !== undefined) {
    parametros.set("ativo", String(filtro.ativo));
  }
  const consulta = parametros.toString();
  return requisicao<Paciente[]>("GET", `/api/pacientes${consulta ? `?${consulta}` : ""}`, { sinal });
}

export function obterPaciente(id: string, sinal?: AbortSignal): Promise<PacienteDetalhe> {
  return requisicao<PacienteDetalhe>("GET", `/api/pacientes/${id}`, { sinal });
}

export function criarPaciente(
  dados: DadosPaciente & { responsaveis: DadosResponsavel[] },
): Promise<PacienteDetalhe> {
  return requisicao<PacienteDetalhe>("POST", "/api/pacientes", { corpo: dados });
}

/** Envia todos os campos, com o atualizado_em lido (controle otimista). */
export function alterarPaciente(
  id: string,
  dados: DadosPaciente & { atualizado_em: string },
): Promise<Paciente> {
  return requisicao<Paciente>("PATCH", `/api/pacientes/${id}`, { corpo: dados });
}

export function desativarPaciente(id: string): Promise<Paciente> {
  return requisicao<Paciente>("POST", `/api/pacientes/${id}/desativar`);
}

export function reativarPaciente(id: string): Promise<Paciente> {
  return requisicao<Paciente>("POST", `/api/pacientes/${id}/reativar`);
}

export function criarResponsavel(pacienteId: string, dados: DadosResponsavel): Promise<Responsavel> {
  return requisicao<Responsavel>("POST", `/api/pacientes/${pacienteId}/responsaveis`, { corpo: dados });
}

export function alterarResponsavel(
  id: string,
  dados: DadosResponsavel & { atualizado_em: string },
): Promise<Responsavel> {
  return requisicao<Responsavel>("PATCH", `/api/responsaveis/${id}`, { corpo: dados });
}

/** Últimos 12 meses do paciente, pelo status do agendamento (F8, DF8-13). */
export function obterAtendimentosPorMes(id: string, sinal?: AbortSignal): Promise<AtendimentosDoMes[]> {
  return requisicao<AtendimentosDoMes[]>("GET", `/api/pacientes/${id}/atendimentos-por-mes`, { sinal });
}

/** Responde 204. */
export function excluirResponsavel(id: string): Promise<void> {
  return requisicao<void>("DELETE", `/api/responsaveis/${id}`);
}
