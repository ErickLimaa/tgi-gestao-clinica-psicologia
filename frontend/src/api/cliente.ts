// Função única de acesso à API, usada por todas as telas. Trata token, JSON,
// erros no formato da regra 11 e sessão expirada. Nunca escreve no console o
// corpo enviado nem o recebido (regra 6).

import { apagarToken, lerToken } from "../auth/token";
import type { ErroDeCampo } from "./tipos";

export const ENDERECO_PADRAO_API = "http://localhost:8000";
export const MENSAGEM_SEM_CONEXAO = "Não foi possível conectar ao servidor.";
export const MENSAGEM_GENERICA = "Não foi possível atender a requisição.";
export const MENSAGEM_SESSAO_EXPIRADA = "Sua sessão expirou. Entre novamente.";

/** Erro de uma requisição. status 0 quer dizer que o servidor não respondeu. */
export class ErroApi extends Error {
  readonly status: number;
  readonly detalhe: string;
  readonly erros: ErroDeCampo[];
  /** Outros campos do corpo do erro, como "ocorrencias" na série recusada. */
  readonly extras: Record<string, unknown>;

  constructor(
    status: number,
    detalhe: string,
    erros: ErroDeCampo[] = [],
    extras: Record<string, unknown> = {},
  ) {
    super(detalhe);
    this.name = "ErroApi";
    this.status = status;
    this.detalhe = detalhe;
    this.erros = erros;
    this.extras = extras;
  }

  /** Mensagem do campo com erro de validação, para destacar no formulário. */
  mensagemDoCampo(campo: string): string | undefined {
    return this.erros.find((erro) => erro.campo === campo)?.mensagem;
  }
}

type Metodo = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface OpcoesRequisicao {
  corpo?: unknown;
  /**
   * Requisição pública (login e recuperação de senha): vai sem o token, e o 401
   * é só "e-mail ou senha inválidos", não sessão expirada.
   */
  ehLogin?: boolean;
  /**
   * O 401 não leva ao login: vira um ErroApi(401) para a tela tratar. Usado nas
   * telas clínicas, que pedem a senha de novo sem perder o texto (DF4-3), e na
   * renovação do token (DF4-6).
   */
  semSairNo401?: boolean;
  sinal?: AbortSignal;
}

let aoExpirarSessao: (() => void) | null = null;
let aoExigirTrocaDeSenha: (() => void) | null = null;

/** O ContextoAuth registra aqui o que fazer quando a sessão expira. */
export function definirAoExpirarSessao(acao: (() => void) | null): void {
  aoExpirarSessao = acao;
}

/**
 * Código do 403 de senha provisória (DF6-3). A tela o reconhece pelo campo
 * "codigo", e não pelo texto da mensagem.
 */
export const CODIGO_SENHA_PROVISORIA = "senha_provisoria";

/** O ContextoAuth registra aqui o que fazer quando o backend exige a troca da senha. */
export function definirAoExigirTrocaDeSenha(acao: (() => void) | null): void {
  aoExigirTrocaDeSenha = acao;
}

export function ehSenhaProvisoria(erro: unknown): boolean {
  return erro instanceof ErroApi && erro.status === 403 && erro.extras.codigo === CODIGO_SENHA_PROVISORIA;
}

export function enderecoDaApi(caminho: string): string {
  const base = (import.meta.env.VITE_API_URL || ENDERECO_PADRAO_API).replace(/\/+$/, "");
  return `${base}${caminho}`;
}

export async function requisicao<T>(
  metodo: Metodo,
  caminho: string,
  opcoes: OpcoesRequisicao = {},
): Promise<T> {
  const cabecalhos: Record<string, string> = { Accept: "application/json" };
  const token = opcoes.ehLogin ? null : lerToken();
  if (token) {
    cabecalhos.Authorization = `Bearer ${token}`;
  }

  let corpo: string | undefined;
  if (opcoes.corpo !== undefined) {
    cabecalhos["Content-Type"] = "application/json";
    corpo = JSON.stringify(opcoes.corpo);
  }

  let resposta: Response;
  try {
    resposta = await fetch(enderecoDaApi(caminho), {
      method: metodo,
      headers: cabecalhos,
      body: corpo,
      signal: opcoes.sinal,
    });
  } catch (erro) {
    // Requisição cancelada pela própria tela não é falha de conexão.
    if (opcoes.sinal?.aborted) {
      throw erro;
    }
    throw new ErroApi(0, MENSAGEM_SEM_CONEXAO);
  }

  if (resposta.ok) {
    return lerSucesso<T>(resposta);
  }

  if (resposta.status === 401 && opcoes.semSairNo401) {
    // O detalhe do backend explica o motivo, como o limite da sessão (DF4-6).
    const erro = await lerErro(resposta);
    throw new ErroApi(401, erro.detalhe === MENSAGEM_GENERICA ? MENSAGEM_SESSAO_EXPIRADA : erro.detalhe);
  }

  if (resposta.status === 401 && !opcoes.ehLogin) {
    apagarToken();
    aoExpirarSessao?.();
    throw new ErroApi(401, MENSAGEM_SESSAO_EXPIRADA);
  }

  const erro = await lerErro(resposta);
  if (ehSenhaProvisoria(erro)) {
    // O administrador redefiniu a senha durante a sessão: o sistema passa a
    // mostrar só a tela "Crie sua senha" (DF6-3).
    aoExigirTrocaDeSenha?.();
  }
  throw erro;
}

async function lerSucesso<T>(resposta: Response): Promise<T> {
  const texto = await resposta.text();
  if (!texto) {
    return undefined as T;
  }
  try {
    return JSON.parse(texto) as T;
  } catch {
    throw new ErroApi(resposta.status, MENSAGEM_GENERICA);
  }
}

function ehErroDeCampo(item: unknown): item is ErroDeCampo {
  if (typeof item !== "object" || item === null) {
    return false;
  }
  const { campo, mensagem } = item as Record<string, unknown>;
  return typeof campo === "string" && typeof mensagem === "string";
}

/** Transforma o corpo {"detalhe", "erros", ...} num ErroApi. */
async function lerErro(resposta: Response): Promise<ErroApi> {
  let dados: unknown;
  try {
    dados = await resposta.json();
  } catch {
    return new ErroApi(resposta.status, MENSAGEM_GENERICA);
  }
  if (typeof dados !== "object" || dados === null) {
    return new ErroApi(resposta.status, MENSAGEM_GENERICA);
  }
  const { detalhe, erros, ...extras } = dados as Record<string, unknown>;
  if (typeof detalhe !== "string" || !detalhe) {
    return new ErroApi(resposta.status, MENSAGEM_GENERICA);
  }
  const lista = Array.isArray(erros) ? erros.filter(ehErroDeCampo) : [];
  return new ErroApi(resposta.status, detalhe, lista, extras);
}
