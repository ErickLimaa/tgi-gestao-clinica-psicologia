// Rótulos em português das ações, entidades e origens do log (DF6-5). As
// listas seguem as tuplas de app/modulos/auditoria/repositorio.py, que repetem
// os CHECK do banco.

import type { AcaoLog, EntidadeLog, OrigemLog } from "../../api/tipos";

export const ROTULO_ACAO: Record<AcaoLog, string> = {
  login: "Entrada no sistema",
  login_falho: "Tentativa de entrada recusada",
  visualizar: "Visualização",
  criar: "Criação",
  editar: "Alteração",
  excluir: "Exclusão",
  exportar: "Exportação",
};

export const ROTULO_ENTIDADE: Record<EntidadeLog, string> = {
  usuario: "Usuário",
  configuracao_atendimento: "Configuração de atendimento",
  horario_atendimento: "Horário de atendimento",
  paciente: "Paciente",
  responsavel_legal: "Responsável legal",
  agendamento: "Agendamento",
  prontuario: "Prontuário",
  prontuario_encerramento: "Encerramento de prontuário",
  sessao: "Sessão",
  sessao_adendo: "Adendo de sessão",
  cobranca: "Cobrança",
  pagamento: "Pagamento",
  integracao_google: "Integração com o Google",
  interacao_ia: "Assistente de IA",
  log_auditoria: "Log de auditoria",
};

export const ROTULO_ORIGEM: Record<OrigemLog, string> = {
  interface: "Tela do sistema",
  assistente_ia: "Assistente de IA",
};

/** Usuário da linha: o nome, ou "Tentativa de login" quando não há (login_falho). */
export function rotuloDoUsuario(usuario: { nome: string } | null): string {
  return usuario ? usuario.nome : "Tentativa de login";
}

/** Os 8 primeiros caracteres do id, para a coluna; o id inteiro fica no balão. */
export function idAbreviado(id: string | null): string {
  return id ? id.slice(0, 8) : "";
}
