import { requisicao } from "./cliente";
import type { DadosUsuarioAlterar, DadosUsuarioNovo, Perfil, Psicologo, Usuario } from "./tipos";

/** Psicólogos ativos, só com id e nome, para qualquer usuário logado (DF3-7). */
export function listarPsicologos(sinal?: AbortSignal): Promise<Psicologo[]> {
  return requisicao<Psicologo[]>("GET", "/api/usuarios/psicologos", { sinal });
}

/**
 * Troca a própria senha. Responde 204. A senha atual errada é 401 com o
 * detalhe, e não sessão expirada: por isso o 401 vem para a tela. No primeiro
 * acesso, com a senha provisória, a senha atual não vai (null): o login
 * recém-feito já a comprovou (DF6-3).
 */
export function trocarPropriaSenha(senhaAtual: string | null, senhaNova: string): Promise<void> {
  const corpo = senhaAtual === null ? { senha_nova: senhaNova } : { senha_atual: senhaAtual, senha_nova: senhaNova };
  return requisicao<void>("POST", "/api/usuarios/eu/senha", { corpo, semSairNo401: true });
}

// Gestão de usuários: só com acesso administrativo (o backend garante).

export interface FiltrosUsuarios {
  ativo?: boolean;
  perfil?: Perfil;
}

export function listarUsuarios(filtros: FiltrosUsuarios = {}, sinal?: AbortSignal): Promise<Usuario[]> {
  const consulta = new URLSearchParams();
  if (filtros.ativo !== undefined) {
    consulta.set("ativo", String(filtros.ativo));
  }
  if (filtros.perfil) {
    consulta.set("perfil", filtros.perfil);
  }
  const texto = consulta.toString();
  return requisicao<Usuario[]>("GET", `/api/usuarios${texto ? `?${texto}` : ""}`, { sinal });
}

export function obterUsuario(id: string, sinal?: AbortSignal): Promise<Usuario> {
  return requisicao<Usuario>("GET", `/api/usuarios/${id}`, { sinal });
}

export function criarUsuario(dados: DadosUsuarioNovo): Promise<Usuario> {
  return requisicao<Usuario>("POST", "/api/usuarios", { corpo: dados });
}

export function alterarUsuario(id: string, dados: DadosUsuarioAlterar): Promise<Usuario> {
  return requisicao<Usuario>("PATCH", `/api/usuarios/${id}`, { corpo: dados });
}

export function desativarUsuario(id: string): Promise<Usuario> {
  return requisicao<Usuario>("POST", `/api/usuarios/${id}/desativar`);
}

export function reativarUsuario(id: string): Promise<Usuario> {
  return requisicao<Usuario>("POST", `/api/usuarios/${id}/reativar`);
}

/** Redefine a senha de outra pessoa. A senha nova é provisória (DF6-3). Responde 204. */
export function redefinirSenhaDoUsuario(id: string, senhaNova: string): Promise<void> {
  return requisicao<void>("POST", `/api/usuarios/${id}/senha`, { corpo: { senha_nova: senhaNova } });
}
