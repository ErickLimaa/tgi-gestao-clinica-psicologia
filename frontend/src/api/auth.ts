import { requisicao } from "./cliente";
import type { LoginResposta, MensagemResposta, Usuario } from "./tipos";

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

/** Pede o link de redefinição. A resposta é a mesma exista ou não o e-mail. */
export function pedirRedefinicao(email: string): Promise<MensagemResposta> {
  return requisicao<MensagemResposta>("POST", "/api/auth/esqueci-senha", {
    corpo: { email },
    ehLogin: true,
  });
}

/** Troca a senha com o token do link recebido por e-mail. Responde 204. */
export function redefinirSenha(token: string, senhaNova: string): Promise<void> {
  return requisicao<void>("POST", "/api/auth/redefinir-senha", {
    corpo: { token, senha_nova: senhaNova },
    ehLogin: true,
  });
}
