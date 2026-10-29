// Respostas de exemplo do assistente (F7). Dados inventados.

import type { RespostaIa, SugestaoIa } from "../api/tipos";
import { respostaJson } from "./auxiliares";
import { ADULTO, COM_NOME_SOCIAL } from "./pacientes";

export const INTERACAO_ID = "99999999-0000-0000-0000-000000000001";
export const TOKEN_PROPOSTA = "token-da-proposta";
export const AGENDAMENTO_ID = "cccccccc-0000-0000-0000-000000000077";

export function resposta(dados: Partial<RespostaIa> = {}): RespostaIa {
  return {
    interacao_id: INTERACAO_ID,
    resultado: "respondido",
    funcao: null,
    aviso: null,
    texto: "Pronto.",
    dados: null,
    sugestao: null,
    ...dados,
  };
}

export const FORA_DE_ESCOPO = resposta({
  resultado: "fora_escopo",
  texto:
    "Só consigo ajudar com perguntas sobre agenda e finanças. Para agendar ou cancelar, cite o paciente com @ e informe o dia e o horário.",
});

export const COBRANCAS_PENDENTES = resposta({
  funcao: "cobrancas_pendentes",
  texto: "Você tem 2 cobranças em aberto, uma delas de @P1.",
  dados: {
    quantidade: 2,
    total_em_aberto: "0.30",
    cobrancas: [
      {
        cobranca_id: "77777777-0000-0000-0000-000000000001",
        paciente_id: ADULTO.id,
        paciente_nome: ADULTO.nome_completo,
        paciente_nome_social: null,
        atendimento_inicio: "2026-10-05T10:00:00-03:00",
        valor: "0.10",
        total_pago: "0.00",
        saldo: "0.10",
        situacao: "pendente",
        data_vencimento: null,
      },
      {
        cobranca_id: "77777777-0000-0000-0000-000000000002",
        paciente_id: COM_NOME_SOCIAL.id,
        paciente_nome: COM_NOME_SOCIAL.nome_completo,
        paciente_nome_social: COM_NOME_SOCIAL.nome_social,
        atendimento_inicio: "2026-10-02T14:00:00-03:00",
        valor: "0.20",
        total_pago: "0.00",
        saldo: "0.20",
        situacao: "parcial",
        data_vencimento: "2026-10-10",
      },
    ],
  },
});

export const RESUMO_FINANCEIRO = resposta({
  funcao: "resumo_financeiro",
  texto: "Em outubro você recebeu parte do que cobrou.",
  dados: {
    periodo: { de: "2026-10-01", ate: "2026-10-31", padrao: null },
    quantidade_cobrancas: 3,
    total_cobrado: "1234.56",
    total_recebido: "1000.00",
    total_em_aberto: "234.56",
  },
});

export const RESUMO_ATENDIMENTOS = resposta({
  funcao: "resumo_atendimentos",
  texto: "Esta semana teve 5 atendimentos.",
  dados: {
    periodo: { de: "2026-10-05", ate: "2026-10-11", padrao: null },
    por_status: { agendado: 1, confirmado: 1, realizado: 2, cancelado: 0, falta: 1 },
    total: 5,
  },
});

export const HORARIOS_LIVRES = resposta({
  funcao: "horarios_livres",
  texto: "Você tem horários livres na quarta e na quinta.",
  dados: {
    periodo: { de: "2026-10-07", ate: "2026-10-08", padrao: null },
    horarios: [
      { inicio: "2026-10-07T08:00:00-03:00", fim: "2026-10-07T12:00:00-03:00" },
      { inicio: "2026-10-07T14:00:00-03:00", fim: "2026-10-07T18:00:00-03:00" },
      { inicio: "2026-10-08T09:00:00-03:00", fim: "2026-10-08T10:00:00-03:00" },
    ],
  },
});

export const FALTAS = resposta({
  funcao: "faltas_no_periodo",
  texto: "Houve 3 faltas.",
  dados: {
    periodo: { de: "2026-10-01", ate: "2026-10-06", padrao: null },
    faltas: { com_cobranca: 2, sem_cobranca: 1 },
    cancelamentos_pelo_paciente: { com_cobranca: 0, sem_cobranca: 4 },
  },
});

export const SUGESTAO_AGENDAMENTO: SugestaoIa = {
  tipo: "agendamento",
  token: TOKEN_PROPOSTA,
  expira_em: "2026-10-06T13:00:00-03:00",
  proposta: {
    tipo: "agendamento",
    paciente_id: COM_NOME_SOCIAL.id,
    paciente_nome: COM_NOME_SOCIAL.nome_completo,
    paciente_nome_social: COM_NOME_SOCIAL.nome_social,
    // Quarta, 07/10/2026, às 14:00 na clínica
    inicio: "2026-10-07T14:00:00-03:00",
    modalidade: "presencial",
  },
};

export const SUGESTAO_CANCELAMENTO: SugestaoIa = {
  tipo: "cancelamento",
  token: TOKEN_PROPOSTA,
  expira_em: "2026-10-06T13:00:00-03:00",
  proposta: {
    tipo: "cancelamento",
    agendamento_id: AGENDAMENTO_ID,
    paciente_id: ADULTO.id,
    paciente_nome: ADULTO.nome_completo,
    paciente_nome_social: null,
    inicio: "2026-10-08T09:00:00-03:00",
    fim: "2026-10-08T10:00:00-03:00",
    modalidade: "online",
    status: "agendado",
  },
};

export function comSugestao(sugestao: SugestaoIa): RespostaIa {
  return resposta({
    resultado: "pendente",
    funcao: sugestao.tipo === "agendamento" ? "sugerir_agendamento" : "sugerir_cancelamento",
    texto: "Enviei a sugestão para você aprovar.",
    dados: { situacao: "enviada_para_aprovacao" },
    sugestao,
  });
}

export function conflito(detalhe: string, codigo?: string) {
  return respostaJson(409, codigo ? { detalhe, codigo } : { detalhe });
}
