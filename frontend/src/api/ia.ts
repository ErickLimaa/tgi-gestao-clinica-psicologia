// Assistente de IA (Etapa 11). Só o psicólogo usa; o backend garante.
//
// As três chamadas vão com semSairNo401: a tela passa pelo comReentrada do
// ContextoAuth, e o 401 abre o diálogo de reentrada sem perder a conversa (F7).
// Não há tempo limite aqui: o backend já limita cada chamada ao Groq a 20 s.
// Nada do corpo nem da resposta vai para o console nem para o armazenamento.

import { ErroApi, requisicao } from "./cliente";
import type {
  AprovacaoAgendamentoIa,
  AprovacaoCancelamentoIa,
  PerguntaIa,
  RespostaAprovacaoIa,
  RespostaIa,
} from "./tipos";

/** Códigos dos 409 das sugestões. O 409 sem código (horário ocupado) mantém a sugestão pendente. */
export const CODIGO_SUGESTAO_VENCIDA = "sugestao_vencida";
export const CODIGO_SUGESTAO_DECIDIDA = "sugestao_decidida";

export function perguntarAoAssistente(pergunta: PerguntaIa): Promise<RespostaIa> {
  return requisicao<RespostaIa>("POST", "/api/ia/perguntas", { corpo: pergunta, semSairNo401: true });
}

export function aprovarSugestao(
  interacaoId: string,
  aprovacao: AprovacaoAgendamentoIa | AprovacaoCancelamentoIa,
): Promise<RespostaAprovacaoIa> {
  return requisicao<RespostaAprovacaoIa>("POST", `/api/ia/sugestoes/${interacaoId}/aprovar`, {
    corpo: aprovacao,
    semSairNo401: true,
  });
}

export function descartarSugestao(interacaoId: string): Promise<{ interacao_id: string; resultado: string }> {
  return requisicao("POST", `/api/ia/sugestoes/${interacaoId}/descartar`, { semSairNo401: true });
}

/** "vencida", "decidida" ou null (qualquer outro erro, inclusive o 409 de horário ocupado). */
export function tipoDoConflito(erro: unknown): "vencida" | "decidida" | null {
  if (!(erro instanceof ErroApi) || erro.status !== 409) {
    return null;
  }
  if (erro.extras.codigo === CODIGO_SUGESTAO_VENCIDA) {
    return "vencida";
  }
  if (erro.extras.codigo === CODIGO_SUGESTAO_DECIDIDA) {
    return "decidida";
  }
  return null;
}
