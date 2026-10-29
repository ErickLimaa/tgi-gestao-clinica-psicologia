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
  /** DF6-3: senha definida pelo administrador, ainda não trocada pela pessoa. */
  senha_provisoria: boolean;
  criado_em: string;
  atualizado_em: string;
}

/** UsuarioCriar: a senha é a provisória (DF6-3). */
export interface DadosUsuarioNovo {
  nome: string;
  email: string;
  senha: string;
  perfil: Perfil;
  acesso_administrativo: boolean;
  crp: string | null;
}

/** UsuarioAlterar, com o atualizado_em lido (controle otimista). */
export interface DadosUsuarioAlterar {
  nome: string;
  email: string;
  perfil: Perfil;
  acesso_administrativo: boolean;
  crp: string | null;
  atualizado_em: string;
}

/** LoginResposta, de app/modulos/auth/schemas.py. */
export interface LoginResposta {
  token: string;
  tipo: string;
  expira_em: string;
  /** Duração do token a partir da resposta (DF4-6), sem depender do relógio do computador. */
  validade_segundos: number;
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
  /** Só para o psicólogo do agendamento; nulo para os outros e sem sessão (F4). */
  sessao_id: string | null;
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

export type SituacaoProntuario = "em_acompanhamento" | "encerrado";
export type SituacaoSessao = "rascunho" | "finalizado";
export type MotivoEncerramento = "alta" | "encaminhamento" | "desistencia" | "outro";

/** ProntuarioResumo, de GET /api/prontuarios: sem conteúdo clínico. */
export interface ProntuarioResumo {
  id: string;
  paciente_id: string;
  paciente_nome: string;
  paciente_nome_social: string | null;
  situacao: SituacaoProntuario;
  data_abertura: string;
}

export interface SessaoResumo {
  id: string;
  agendamento_id: string;
  data_atendimento: string;
  situacao_registro: SituacaoSessao;
  finalizado_em: string | null;
}

export interface Encerramento {
  id: string;
  data_encerramento: string;
  motivo: MotivoEncerramento;
  observacoes: string | null;
  registrado_por: string;
  criado_em: string;
}

/** ProntuarioDetalhe: conteúdo clínico. Nunca vai para console, endereço ou armazenamento. */
export interface Prontuario {
  id: string;
  paciente_id: string;
  psicologo_responsavel_id: string;
  data_abertura: string;
  situacao: SituacaoProntuario;
  demanda_inicial: string | null;
  objetivos_trabalho: string | null;
  criado_em: string;
  atualizado_em: string;
  encerramentos: Encerramento[];
  sessoes: SessaoResumo[];
}

export interface Adendo {
  id: string;
  sessao_id: string;
  texto: string;
  autor_id: string;
  criado_em: string;
}

/** SessaoDetalhe: conteúdo clínico. */
export interface Sessao {
  id: string;
  agendamento_id: string;
  situacao_registro: SituacaoSessao;
  anotacoes_topicos: string | null;
  registro_evolucao: string | null;
  finalizado_por: string | null;
  finalizado_em: string | null;
  criado_em: string;
  atualizado_em: string;
  adendos: Adendo[];
}

export type SituacaoCobranca = "pendente" | "parcial" | "quitada" | "cancelada";
export type FormaPagamento = "pix" | "dinheiro" | "cartao_debito" | "cartao_credito" | "transferencia";
export type MotivoCancelamentoCobranca =
  | "isencao"
  | "cancelamento_no_prazo"
  | "cancelamento_pelo_profissional"
  | "erro_lancamento"
  | "outro";

/** CobrancaResposta, de app/modulos/financeiro/schemas.py. Valores em texto ("150.00"). */
export interface Cobranca {
  id: string;
  agendamento_id: string;
  atendimento_inicio: string;
  status_agendamento: StatusAgendamento;
  paciente: { id: string; nome: string; nome_social: string | null };
  psicologo: { id: string; nome: string };
  valor: string;
  total_pago: string;
  /** Zero na cancelada. */
  saldo: string;
  situacao: SituacaoCobranca;
  data_vencimento: string | null;
  cancelada: boolean;
  motivo_cancelamento: MotivoCancelamentoCobranca | null;
  criado_em: string;
  atualizado_em: string;
}

/** PagamentoResposta. */
export interface Pagamento {
  id: string;
  cobranca_id: string;
  valor: string;
  data_pagamento: string;
  forma_pagamento: FormaPagamento;
  registrado_por: string;
  criado_em: string;
  atualizado_em: string;
}

/** Pagamento no detalhe da cobrança, com o nome de quem registrou (F5). */
export interface PagamentoDetalhado extends Pagamento {
  registrado_por_nome: string | null;
}

export interface CobrancaDetalhe extends Cobranca {
  pagamentos: PagamentoDetalhado[];
}

/** ConfiguracaoSubstituir. Sem atualizado_em, o PUT cria a configuração (D-E4-2). */
export interface DadosConfiguracao {
  duracao_sessao_minutos: number;
  antecedencia_cancelamento_horas: number;
  cobra_cancelamento_tardio: boolean;
  cobra_falta: boolean;
  atualizado_em?: string;
}

/** HorarioCriar. Horas como "08:00". */
export interface DadosHorario {
  dia_semana: number;
  hora_inicio: string;
  hora_fim: string;
}

/** EstadoIntegracao, de GET /api/integracoes/google. Nunca traz o token. */
export interface EstadoGoogle {
  conectada: boolean;
  conectada_em: string | null;
  pendentes: number;
}

/** ResultadoSincronizacao, de POST /api/integracoes/google/sincronizar. */
export interface ResultadoSincronizacao {
  enviados: number;
  falhas: number;
}

/** Desconexao, de POST /api/integracoes/google/desconectar. */
export interface DesconexaoGoogle {
  conectada: boolean;
  revogado_no_google: boolean;
  motivo: string | null;
}

export type AcaoLog = "login" | "login_falho" | "visualizar" | "criar" | "editar" | "excluir" | "exportar";
export type EntidadeLog =
  | "usuario"
  | "configuracao_atendimento"
  | "horario_atendimento"
  | "paciente"
  | "responsavel_legal"
  | "agendamento"
  | "prontuario"
  | "prontuario_encerramento"
  | "sessao"
  | "sessao_adendo"
  | "cobranca"
  | "pagamento"
  | "integracao_google"
  | "interacao_ia"
  | "log_auditoria";
export type OrigemLog = "interface" | "assistente_ia";

/** ItemLog, de GET /api/auditoria. Nunca traz nome de paciente (D-E9-3). */
export interface ItemLog {
  id: number;
  ocorrido_em: string;
  /** null em login_falho. */
  usuario: { id: string; nome: string; email: string } | null;
  acao: AcaoLog;
  entidade: EntidadeLog;
  entidade_id: string | null;
  origem: OrigemLog;
  ip: string | null;
}

/** PaginaLog: proximo é o cursor da página seguinte, ou null. */
export interface PaginaLog {
  itens: ItemLog[];
  proximo: number | null;
}

// --------------------------------------------------------------------------
// Assistente de IA (Etapa 11 e F7)
// --------------------------------------------------------------------------

export type ResultadoIa =
  | "pendente"
  | "respondido"
  | "aprovado"
  | "aprovado_com_edicao"
  | "descartado"
  | "fora_escopo"
  | "erro";

export type FuncaoIa =
  | "resumo_atendimentos"
  | "resumo_financeiro"
  | "cobrancas_pendentes"
  | "horarios_livres"
  | "faltas_no_periodo"
  | "sugerir_agendamento"
  | "sugerir_cancelamento";

/** PerguntaCriar: o texto vai com os marcadores (@P1), e o mapa só com os ids. */
export interface PerguntaIa {
  texto: string;
  mencoes: Record<string, string>;
}

export interface PeriodoIa {
  de: string;
  ate: string;
  /** Período usado porque a pergunta não informou nenhum (0.25.0); null quando foi informado. */
  padrao: "este mês" | "próximos 7 dias" | null;
}

export interface CobrancaPendenteIa {
  cobranca_id: string;
  paciente_id: string;
  paciente_nome: string;
  paciente_nome_social: string | null;
  atendimento_inicio: string;
  valor: string;
  total_pago: string;
  saldo: string;
  situacao: SituacaoCobranca;
  data_vencimento: string | null;
}

/** Os "dados" de cada função, para a tela (nunca vão ao modelo os nomes). */
/** O paciente do filtro, quando a função foi chamada com ele (0.22.0). Só para a tela. */
export interface PacienteFiltradoIa {
  id: string;
  nome_completo: string;
  nome_social: string | null;
}

export interface DadosResumoAtendimentos {
  paciente?: PacienteFiltradoIa;
  periodo: PeriodoIa;
  por_status: Record<StatusAgendamento, number>;
  total: number;
}
export interface DadosResumoFinanceiro {
  paciente?: PacienteFiltradoIa;
  periodo: PeriodoIa;
  quantidade_cobrancas: number;
  total_cobrado: string;
  total_recebido: string;
  total_em_aberto: string;
}
export interface DadosCobrancasPendentes {
  paciente?: PacienteFiltradoIa;
  quantidade: number;
  total_em_aberto: string;
  cobrancas: CobrancaPendenteIa[];
}
export interface DadosHorariosLivres {
  periodo: PeriodoIa;
  horarios?: { inicio: string; fim: string }[];
  erro?: string;
}
export interface ContagemCobrancaIa {
  com_cobranca: number;
  sem_cobranca: number;
}
export interface DadosFaltas {
  paciente?: PacienteFiltradoIa;
  periodo: PeriodoIa;
  faltas: ContagemCobrancaIa;
  cancelamentos_pelo_paciente: ContagemCobrancaIa;
}
export interface DadosSugestaoIa {
  situacao:
    | "enviada_para_aprovacao"
    | "paciente_nao_identificado"
    | "paciente_nao_informado"
    | "agendamento_nao_encontrado";
}

export interface PropostaAgendamentoIa {
  tipo: "agendamento";
  paciente_id: string;
  paciente_nome: string;
  paciente_nome_social: string | null;
  inicio: string;
  modalidade: Modalidade;
}

export interface PropostaCancelamentoIa {
  tipo: "cancelamento";
  agendamento_id: string;
  paciente_id: string;
  paciente_nome: string;
  paciente_nome_social: string | null;
  inicio: string;
  fim: string;
  modalidade: Modalidade;
  status: StatusAgendamento;
}

export type SugestaoIa =
  | { tipo: "agendamento"; proposta: PropostaAgendamentoIa; token: string; expira_em: string }
  | { tipo: "cancelamento"; proposta: PropostaCancelamentoIa; token: string; expira_em: string };

/** AtendimentosDoMes, de GET /api/pacientes/{id}/atendimentos-por-mes (F8, DF8-13). */
export interface AtendimentosDoMes {
  /** "2026-10" */
  mes: string;
  realizados: number;
  faltas: number;
  cancelados: number;
}

/** RespostaPergunta. `funcao` diz como mostrar os `dados` (F7). */
export interface RespostaIa {
  interacao_id: string;
  resultado: ResultadoIa;
  funcao: FuncaoIa | null;
  /**
   * Com menção, nas funções que não filtram por paciente: o resultado é de todos
   * os atendimentos, e não do paciente citado. A tela mostra acima dos dados.
   */
  aviso: string | null;
  texto: string;
  dados: Record<string, unknown> | null;
  sugestao: SugestaoIa | null;
}

export interface AprovacaoAgendamentoIa {
  tipo: "agendamento";
  token: string;
  paciente_id: string;
  inicio: string;
  modalidade: Modalidade;
  /** Só quando o psicólogo muda a duração no diálogo de edição. */
  fim?: string;
}

export interface AprovacaoCancelamentoIa {
  tipo: "cancelamento";
  token: string;
  agendamento_id: string;
  origem: OrigemCancelamento;
  cobrar?: boolean;
  valor?: string;
  data_vencimento?: string;
}

export interface RespostaAprovacaoIa {
  interacao_id: string;
  resultado: ResultadoIa;
  agendamento: Agendamento;
}
