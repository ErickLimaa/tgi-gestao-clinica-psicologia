// Quais botões aparecem para quem, no detalhe do agendamento. É só
// conveniência (regra 5): quem garante é o ServicoAgenda.
//
// - Gere qualquer agenda: secretária, administrador e quem tem acesso
//   administrativo (D-E6-5, D-E6-7 e DF3-9). Cria, edita, confirma e cancela
//   pelo profissional em qualquer agenda.
// - O psicólogo faz isso na própria agenda.
// - Realizado, falta e cancelamento pelo paciente: só o psicólogo do
//   atendimento, com ou sem acesso administrativo (V2).

import type { Agendamento, AgendamentoListado, Usuario } from "../../api/tipos";
import { emAberto } from "./status";
import { paraRelogio } from "../../utilitarios/relogio";

export type Botao = "editar" | "confirmar" | "cancelar_profissional" | "cancelar_paciente" | "falta" | "realizado";

export function gereQualquerAgenda(usuario: Usuario): boolean {
  return usuario.perfil === "secretaria" || usuario.perfil === "administrador" || usuario.acesso_administrativo;
}

export function podeEscreverNaAgenda(usuario: Usuario, psicologoId: string): boolean {
  return gereQualquerAgenda(usuario) || (usuario.perfil === "psicologo" && usuario.id === psicologoId);
}

export function ehPsicologoDoAtendimento(usuario: Usuario, agendamento: Pick<Agendamento, "psicologo_id">): boolean {
  return usuario.perfil === "psicologo" && usuario.id === agendamento.psicologo_id;
}

/** Botões do detalhe, na ordem em que aparecem. `agora` em hora de relógio. */
export function botoesDoDetalhe(usuario: Usuario, agendamento: Agendamento, agora: string): Botao[] {
  if (!emAberto(agendamento)) {
    return [];
  }
  const botoes: Botao[] = [];
  const escreve = podeEscreverNaAgenda(usuario, agendamento.psicologo_id);
  const doAtendimento = ehPsicologoDoAtendimento(usuario, agendamento);
  const comecou = agora >= paraRelogio(agendamento.inicio);

  if (escreve) {
    botoes.push("editar");
    if (agendamento.status === "agendado") {
      botoes.push("confirmar");
    }
  }
  if (doAtendimento && comecou) {
    botoes.push("realizado", "falta");
  }
  if (doAtendimento) {
    botoes.push("cancelar_paciente");
  }
  if (escreve) {
    botoes.push("cancelar_profissional");
  }
  return botoes;
}

/** Arrastar só para quem edita, em aberto e no futuro (DF3-3). */
export function podeArrastar(usuario: Usuario, agendamento: Agendamento, agora: string): boolean {
  return (
    emAberto(agendamento) &&
    podeEscreverNaAgenda(usuario, agendamento.psicologo_id) &&
    paraRelogio(agendamento.inicio) > agora
  );
}

/**
 * Registrar ou abrir a sessão (DF4-2): só o psicólogo do atendimento, só no
 * realizado. O sessao_id vem do backend apenas para ele (minimização, F4).
 */
export function acaoDeSessao(usuario: Usuario, agendamento: AgendamentoListado): "registrar" | "abrir" | null {
  if (agendamento.status !== "realizado" || !ehPsicologoDoAtendimento(usuario, agendamento)) {
    return null;
  }
  return agendamento.sessao_id ? "abrir" : "registrar";
}
