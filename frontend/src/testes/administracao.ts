// Dados de exemplo para os testes das telas de administração (F6). Inventados.

import type { ConfiguracaoAtendimento, HorarioAtendimento, ItemLog } from "../api/tipos";
import { PSICOLOGA } from "./auxiliares";

export const OUTRO_PSICOLOGO = { id: "00000000-0000-0000-0000-000000000004", nome: "Bruno Psicólogo" };

export function configuracao(dados: Partial<ConfiguracaoAtendimento> = {}): ConfiguracaoAtendimento {
  return {
    id: "aaaaaaaa-0000-0000-0000-000000000001",
    psicologo_id: PSICOLOGA.id,
    duracao_sessao_minutos: 50,
    antecedencia_cancelamento_horas: 24,
    cobra_cancelamento_tardio: true,
    cobra_falta: false,
    criado_em: "2026-10-01T12:00:00-03:00",
    atualizado_em: "2026-10-02T09:00:00-03:00",
    ...dados,
  };
}

export function bloco(
  id: string,
  dia: number,
  inicio: string,
  fim: string,
  psicologoId: string = PSICOLOGA.id,
): HorarioAtendimento {
  return {
    id,
    psicologo_id: psicologoId,
    dia_semana: dia,
    hora_inicio: `${inicio}:00`,
    hora_fim: `${fim}:00`,
    criado_em: "2026-10-01T12:00:00-03:00",
    atualizado_em: "2026-10-01T12:00:00-03:00",
  };
}

/** Segunda das 08:00 às 12:00 e das 13:00 às 18:00; quarta das 09:00 às 17:00. */
export const GRADE: HorarioAtendimento[] = [
  bloco("bbbbbbbb-0000-0000-0000-000000000002", 1, "13:00", "18:00"),
  bloco("bbbbbbbb-0000-0000-0000-000000000001", 1, "08:00", "12:00"),
  bloco("bbbbbbbb-0000-0000-0000-000000000003", 3, "09:00", "17:00"),
];

export function itemLog(id: number, dados: Partial<ItemLog> = {}): ItemLog {
  return {
    id,
    ocorrido_em: "2026-10-06T10:30:00-03:00",
    usuario: { id: PSICOLOGA.id, nome: PSICOLOGA.nome, email: PSICOLOGA.email },
    acao: "editar",
    entidade: "agendamento",
    entidade_id: "cccccccc-1111-2222-3333-444444444444",
    origem: "interface",
    ip: "192.168.0.10",
    ...dados,
  };
}
