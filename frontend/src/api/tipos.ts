// Tipos das respostas da API. Os nomes dos campos são os mesmos do backend (regra 9).

export type Perfil = "psicologo" | "secretaria" | "administrador";

/** UsuarioResposta, de app/modulos/usuarios/schemas.py. */
export interface Usuario {
  id: string;
  nome: string;
  email: string;
  perfil: Perfil;
  acesso_administrativo: boolean;
  crp: string | null;
  ativo: boolean;
  criado_em: string;
  atualizado_em: string;
}

/** LoginResposta, de app/modulos/auth/schemas.py. */
export interface LoginResposta {
  token: string;
  tipo: string;
  expira_em: string;
  usuario: Usuario;
}

/** MensagemResposta, de app/modulos/auth/schemas.py. */
export interface MensagemResposta {
  mensagem: string;
}

/** Um item da lista "erros" do 422 (regra 11 do backend). */
export interface ErroDeCampo {
  campo: string;
  mensagem: string;
}

export type Vinculo = "mae" | "pai" | "tutor" | "curador" | "outro";

/** ResponsavelResposta, de app/modulos/pacientes/schemas.py. */
export interface Responsavel {
  id: string;
  paciente_id: string;
  nome: string;
  cpf: string | null;
  telefone: string;
  vinculo: Vinculo;
  autorizacao_atendimento_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

/** PacienteResposta, de app/modulos/pacientes/schemas.py. Valor em texto ("150.50"). */
export interface Paciente {
  id: string;
  nome_completo: string;
  nome_social: string | null;
  data_nascimento: string;
  cpf: string | null;
  telefone: string;
  email: string | null;
  contato_emergencia_nome: string | null;
  contato_emergencia_telefone: string | null;
  valor_sessao_acordado: string | null;
  ativo: boolean;
  inativado_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

/** PacienteDetalhe: o paciente com os responsáveis, em ordem de cadastro. */
export interface PacienteDetalhe extends Paciente {
  responsaveis: Responsavel[];
}

/** ResponsavelCriar. */
export interface DadosResponsavel {
  nome: string;
  cpf: string | null;
  telefone: string;
  vinculo: Vinculo;
  autorizacao_atendimento_em: string | null;
}

/** Campos cadastrais comuns a PacienteCriar e PacienteAlterar. */
export interface DadosPaciente {
  nome_completo: string;
  nome_social: string | null;
  data_nascimento: string;
  cpf: string | null;
  telefone: string;
  email: string | null;
  contato_emergencia_nome: string | null;
  contato_emergencia_telefone: string | null;
  valor_sessao_acordado: string | null;
}

export type StatusAgendamento = "agendado" | "confirmado" | "realizado" | "cancelado" | "falta";
export type Modalidade = "presencial" | "online";
export type OrigemCancelamento = "paciente" | "profissional";
export type Frequencia = "semanal" | "quinzenal";

/** SincronizacaoGoogle, de app/modulos/integracoes/schemas.py (D-E10-7). */
export interface SincronizacaoGoogle {
  situacao: "sincronizado" | "falhou" | "sem_integracao";
  motivo?: string | null;
}

/** AgendamentoResposta, de app/modulos/agenda/schemas.py. */
export interface Agendamento {
  id: string;
  paciente_id: string;
  psicologo_id: string;
  inicio: string;
  fim: string;
  modalidade: Modalidade;
  status: StatusAgendamento;
  cancelado_em: string | null;
  origem_cancelamento: OrigemCancelamento | null;
  grupo_recorrencia_id: string | null;
  criado_em: string;
  atualizado_em: string;
  cobranca_id: string | null;
  /** Só em criar, série, alterar e cancelar. */
  google?: SincronizacaoGoogle | null;
}

/** AgendamentoListado: o item da listagem traz o nome do paciente (DF3-6). */
export interface AgendamentoListado extends Agendamento {
  paciente_nome_completo: string;
  paciente_nome_social: string | null;
}

/** Item de "ocorrencias" na série recusada (D-E6-6). */
export interface OcorrenciaRecusada {
  inicio: string;
  motivo: string;
}

/** PsicologoResumo, de GET /api/usuarios/psicologos (DF3-7). */
export interface Psicologo {
  id: string;
  nome: string;
}

/** ConfiguracaoResposta, de app/modulos/configuracao/schemas.py. */
export interface ConfiguracaoAtendimento {
  id: string;
  psicologo_id: string;
  duracao_sessao_minutos: number;
  antecedencia_cancelamento_horas: number;
  cobra_cancelamento_tardio: boolean;
  cobra_falta: boolean;
  criado_em: string;
  atualizado_em: string;
}

/** HorarioResposta. Dia da semana ISO (1 = segunda) e horas como "08:00:00". */
export interface HorarioAtendimento {
  id: string;
  psicologo_id: string;
  dia_semana: number;
  hora_inicio: string;
  hora_fim: string;
  criado_em: string;
  atualizado_em: string;
}

/** SugestaoResposta, de GET /api/agendamentos/{id}/sugestao-cobranca (D-E8-3). */
export interface SugestaoCobranca {
  valor_sugerido: string | null;
  cobra_falta: boolean | null;
  cobra_cancelamento_tardio: boolean | null;
  antecedencia_cancelamento_horas: number | null;
  falta: { cobrar: boolean };
  cancelamento_pelo_paciente: { tardio: boolean | null; cobrar: boolean };
}

/** IntervaloLivre, de GET /api/usuarios/{id}/horarios-livres (F3.1). Sem dado de paciente. */
export interface IntervaloLivre {
  inicio: string;
  fim: string;
}
