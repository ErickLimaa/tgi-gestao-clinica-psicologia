// Agendamentos de exemplo para os testes da agenda. Os dados são inventados.
// "Agora" nos testes: terça, 06/10/2026, ao meio-dia na clínica.

import type {
  AgendamentoListado,
  ConfiguracaoAtendimento,
  HorarioAtendimento,
  SugestaoCobranca,
} from "../api/tipos";
import { PSICOLOGA } from "./auxiliares";

export const AGORA_AGENDA = new Date("2026-10-06T15:00:00Z");

export const PSICOLOGO_BRUNO = {
  id: "00000000-0000-0000-0000-000000000004",
  nome: "Bruno Psicólogo",
};

export const PACIENTE_ID = "aaaaaaaa-0000-0000-0000-000000000001";

export function agendamento(dados: Partial<AgendamentoListado> = {}): AgendamentoListado {
  return {
    id: "cccccccc-0000-0000-0000-000000000001",
    paciente_id: PACIENTE_ID,
    psicologo_id: PSICOLOGA.id,
    // Quarta, 07/10/2026, das 14:00 às 15:00 na clínica
    inicio: "2026-10-07T14:00:00-03:00",
    fim: "2026-10-07T15:00:00-03:00",
    modalidade: "presencial",
    status: "agendado",
    cancelado_em: null,
    origem_cancelamento: null,
    grupo_recorrencia_id: null,
    criado_em: "2026-10-01T10:00:00-03:00",
    atualizado_em: "2026-10-01T10:00:00-03:00",
    cobranca_id: null,
    google: null,
    paciente_nome_completo: "Maria Souza",
    paciente_nome_social: null,
    sessao_id: null,
    ...dados,
  };
}

/** Já começou: terça, 06/10/2026, das 10:00 às 11:00. */
export const PASSADO = agendamento({
  id: "cccccccc-0000-0000-0000-000000000002",
  inicio: "2026-10-06T10:00:00-03:00",
  fim: "2026-10-06T11:00:00-03:00",
});

export function horario(dia: number, inicio: string, fim: string): HorarioAtendimento {
  return {
    id: `dddddddd-0000-0000-0000-00000000000${dia}`,
    psicologo_id: PSICOLOGA.id,
    dia_semana: dia,
    hora_inicio: `${inicio}:00`,
    hora_fim: `${fim}:00`,
    criado_em: "2026-09-01T10:00:00-03:00",
    atualizado_em: "2026-09-01T10:00:00-03:00",
  };
}

/** Segunda a sexta, das 08:00 às 18:00. */
export const GRADE = [1, 2, 3, 4, 5].map((dia) => horario(dia, "08:00", "18:00"));

export const CONFIGURACAO: ConfiguracaoAtendimento = {
  id: "eeeeeeee-0000-0000-0000-000000000001",
  psicologo_id: PSICOLOGA.id,
  duracao_sessao_minutos: 50,
  antecedencia_cancelamento_horas: 24,
  cobra_cancelamento_tardio: true,
  cobra_falta: true,
  criado_em: "2026-09-01T10:00:00-03:00",
  atualizado_em: "2026-09-01T10:00:00-03:00",
};

export function sugestao(dados: Partial<SugestaoCobranca> = {}): SugestaoCobranca {
  return {
    valor_sugerido: "150.00",
    cobra_falta: true,
    cobra_cancelamento_tardio: true,
    antecedencia_cancelamento_horas: 24,
    falta: { cobrar: true },
    cancelamento_pelo_paciente: { tardio: true, cobrar: true },
    ...dados,
  };
}
