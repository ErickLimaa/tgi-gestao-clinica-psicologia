import { requisicao } from "./cliente";
import type { LoginResposta, Usuario } from "./tipos";

/** O backend normaliza o e-mail; ele vai como foi digitado. */
export function entrar(email: string, senha: string): Promise<LoginResposta> {
  return requisicao<LoginResposta>("POST", "/api/auth/login", {
    corpo: { email, senha },
    ehLogin: true,
  });
}

export function obterUsuarioLogado(sinal?: AbortSignal): Promise<Usuario> {
  return requisicao<Usuario>("GET", "/api/usuarios/eu", { sinal });
}
