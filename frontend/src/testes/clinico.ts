// Prontuário e sessões de exemplo para os testes das telas clínicas. Os dados
// são inventados. O MARCADOR aparece em todo texto clínico, para os testes de
// segurança procurarem por ele no navegador, no console e no endereço.

import type { Agendamento, Prontuario, Sessao } from "../api/tipos";
import { PSICOLOGA, respostaJson } from "./auxiliares";
import { ADULTO } from "./pacientes";

export const MARCADOR = "MARCADOR-CLINICO-7Q";

export const PRONTUARIO: Prontuario = {
  id: "ffffffff-0000-0000-0000-000000000001",
  paciente_id: ADULTO.id,
  psicologo_responsavel_id: PSICOLOGA.id,
  data_abertura: "2026-09-01",
  situacao: "em_acompanhamento",
  demanda_inicial: `Demanda ${MARCADOR}`,
  objetivos_trabalho: null,
  criado_em: "2026-09-01T10:00:00-03:00",
  atualizado_em: "2026-09-01T10:00:00-03:00",
  encerramentos: [],
  sessoes: [
    {
      id: "99999999-0000-0000-0000-000000000001",
      agendamento_id: "cccccccc-0000-0000-0000-000000000002",
      data_atendimento: "2026-10-06T10:00:00-03:00",
      situacao_registro: "rascunho",
      finalizado_em: null,
    },
  ],
};

export const ENCERRADO: Prontuario = {
  ...PRONTUARIO,
  situacao: "encerrado",
  atualizado_em: "2026-10-05T10:00:00-03:00",
  encerramentos: [
    {
      id: "eeeeeeee-0000-0000-0000-000000000009",
      data_encerramento: "2026-10-05",
      motivo: "alta",
      observacoes: "Objetivos alcançados.",
      registrado_por: PSICOLOGA.id,
      criado_em: "2026-10-05T10:00:00-03:00",
    },
  ],
};

/** O atendimento da sessão: terça, 06/10/2026, das 10:00 às 11:00. */
export const ATENDIMENTO: Agendamento = {
  id: "cccccccc-0000-0000-0000-000000000002",
  paciente_id: ADULTO.id,
  psicologo_id: PSICOLOGA.id,
  inicio: "2026-10-06T10:00:00-03:00",
  fim: "2026-10-06T11:00:00-03:00",
  modalidade: "presencial",
  status: "realizado",
  cancelado_em: null,
  origem_cancelamento: null,
  grupo_recorrencia_id: null,
  criado_em: "2026-10-01T10:00:00-03:00",
  atualizado_em: "2026-10-06T11:00:00-03:00",
  cobranca_id: null,
};

export const RASCUNHO: Sessao = {
  id: "99999999-0000-0000-0000-000000000001",
  agendamento_id: ATENDIMENTO.id,
  situacao_registro: "rascunho",
  anotacoes_topicos: `Tópicos ${MARCADOR}`,
  registro_evolucao: null,
  finalizado_por: null,
  finalizado_em: null,
  criado_em: "2026-10-06T11:05:00-03:00",
  atualizado_em: "2026-10-06T11:05:00-03:00",
  adendos: [],
};

export const FINALIZADA: Sessao = {
  ...RASCUNHO,
  situacao_registro: "finalizado",
  anotacoes_topicos: null,
  registro_evolucao: `Evolução ${MARCADOR}`,
  finalizado_por: PSICOLOGA.id,
  finalizado_em: "2026-10-06T11:30:00-03:00",
  atualizado_em: "2026-10-06T11:30:00-03:00",
  adendos: [
    {
      id: "88888888-0000-0000-0000-000000000001",
      sessao_id: RASCUNHO.id,
      texto: `Adendo ${MARCADOR}`,
      autor_id: PSICOLOGA.id,
      criado_em: "2026-10-06T12:00:00-03:00",
    },
  ],
};

/** As rotas que a tela da sessão lê ao abrir. */
export function rotasDaSessao(sessao: Sessao) {
  return {
    [`GET /api/sessoes/${sessao.id}`]: respostaJson(200, sessao),
    [`GET /api/agendamentos/${ATENDIMENTO.id}`]: respostaJson(200, ATENDIMENTO),
    [`GET /api/pacientes/${ADULTO.id}`]: respostaJson(200, ADULTO),
  };
}
