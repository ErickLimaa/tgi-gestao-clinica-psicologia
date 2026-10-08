// Integração do próprio psicólogo com o Google Calendar (Etapa 10). Nenhuma
// resposta traz o token do Google.

import { requisicao } from "./cliente";
import type { DesconexaoGoogle, EstadoGoogle, ResultadoSincronizacao } from "./tipos";

export function obterEstadoGoogle(sinal?: AbortSignal): Promise<EstadoGoogle> {
  return requisicao<EstadoGoogle>("GET", "/api/integracoes/google", { sinal });
}

/** O endereço de autorização do Google, que a tela abre na mesma aba (DF6-4). */
export function pedirAutorizacaoGoogle(): Promise<{ url: string }> {
  return requisicao<{ url: string }>("GET", "/api/integracoes/google/autorizar");
}

export function reenviarPendentesGoogle(): Promise<ResultadoSincronizacao> {
  return requisicao<ResultadoSincronizacao>("POST", "/api/integracoes/google/sincronizar");
}

export function desconectarGoogle(): Promise<DesconexaoGoogle> {
  return requisicao<DesconexaoGoogle>("POST", "/api/integracoes/google/desconectar");
}
