// Permissões de tela. São só conveniência: quem garante o acesso é o backend
// (regra 5).

import type { Perfil, Usuario } from "../api/tipos";

export interface Permissao {
  /** Perfis que veem a tela. Sem a lista, todos os perfis. */
  perfis?: Perfil[];
  /** Exige acesso_administrativo, qualquer que seja o perfil. */
  administrativo?: boolean;
  /** O acesso administrativo também libera a tela, fora dos perfis da lista (F6). */
  ouAdministrativo?: boolean;
}

export function temPermissao(usuario: Usuario, permissao: Permissao): boolean {
  const liberadoPeloAcesso = Boolean(permissao.ouAdministrativo && usuario.acesso_administrativo);
  if (permissao.perfis && !permissao.perfis.includes(usuario.perfil) && !liberadoPeloAcesso) {
    return false;
  }
  if (permissao.administrativo && !usuario.acesso_administrativo) {
    return false;
  }
  return true;
}

export const ROTULO_PERFIL: Record<Perfil, string> = {
  psicologo: "Psicólogo",
  secretaria: "Secretária",
  administrador: "Administrador",
};
