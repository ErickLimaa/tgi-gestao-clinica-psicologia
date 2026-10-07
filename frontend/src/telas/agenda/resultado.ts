// O que cada operação devolve à tela da agenda: a mensagem e o resultado do
// envio ao Google, para o aviso de falha (D-E10-7).

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import type { SincronizacaoGoogle } from "../../api/tipos";

export const AVISO_GOOGLE =
  "Agendamento salvo, mas não enviado ao Google Calendar. Ele será reenviado na próxima sincronização.";

export const MENSAGEM_ALTERADO_POR_OUTRO =
  "Outra pessoa alterou este agendamento. Os dados foram recarregados.";

export interface ResultadoOperacao {
  mensagem: string;
  /** "warning" quando a operação não foi feita, como no 409 do arraste. */
  severidade?: "success" | "warning";
  google?: (SincronizacaoGoogle | null | undefined)[];
}

/** Só a falha de envio avisa; sem integração, nada aparece. */
export function falhouNoGoogle(google: ResultadoOperacao["google"] = []): boolean {
  return google.some((item) => item?.situacao === "falhou");
}

export function comoErroApi(falha: unknown): ErroApi {
  return falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA);
}
