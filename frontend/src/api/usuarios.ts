import { requisicao } from "./cliente";
import type { Psicologo } from "./tipos";

/** Psicólogos ativos, só com id e nome, para qualquer usuário logado (DF3-7). */
export function listarPsicologos(sinal?: AbortSignal): Promise<Psicologo[]> {
  return requisicao<Psicologo[]>("GET", "/api/usuarios/psicologos", { sinal });
}
