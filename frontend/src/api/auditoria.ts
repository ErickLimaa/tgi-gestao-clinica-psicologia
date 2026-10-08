// Consulta do log de auditoria (Etapa 9). Cada consulta grava uma linha
// "visualizar" no próprio log (D-E9-1): a tela consulta só por ação do usuário.

import { requisicao } from "./cliente";
import type { AcaoLog, EntidadeLog, OrigemLog, PaginaLog } from "./tipos";

export interface FiltrosAuditoria {
  usuario_id?: string;
  acao?: AcaoLog;
  entidade?: EntidadeLog;
  origem?: OrigemLog;
  /** Data e hora com deslocamento; período semiaberto (D-E6-8). */
  de?: string;
  ate?: string;
  /** Cursor: o "proximo" da página anterior. */
  antes_de?: number;
}

export function listarAuditoria(filtros: FiltrosAuditoria = {}, sinal?: AbortSignal): Promise<PaginaLog> {
  const consulta = new URLSearchParams();
  for (const [chave, valor] of Object.entries(filtros)) {
    if (valor !== undefined && valor !== "") {
      consulta.set(chave, String(valor));
    }
  }
  const texto = consulta.toString();
  return requisicao<PaginaLog>("GET", `/api/auditoria${texto ? `?${texto}` : ""}`, { sinal });
}
