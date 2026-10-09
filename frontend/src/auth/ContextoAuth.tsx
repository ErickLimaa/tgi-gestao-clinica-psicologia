// Guarda o usuário logado só no estado do React e controla a sessão (DF4-6,
// revisão da D2). O token nunca é decodificado no frontend.
//
// - No F5, o token está no sessionStorage, e a tela entra pela renovação
//   (POST /api/auth/renovar), que devolve token, validade e usuário.
// - A validade (validade_segundos) é também o tempo de inatividade. Enquanto há
//   uso (teclado, mouse, toque e rolagem, sem guardar nada do que foi digitado),
//   o token é renovado na metade da validade. Sem uso, a sessão é encerrada.
// - Com texto clínico não salvo (ProtecaoDeTexto), a saída por inatividade ou o
//   401 abrem o diálogo de reentrada, para o texto não se perder (DF4-3).
// - Com senha provisória (DF6-3), a RotaProtegida mostra só a tela "Crie sua
//   senha". O 403 de senha provisória de qualquer chamada leva a ela também.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";

import { entrar as entrarNaApi, renovarToken } from "../api/auth";
import {
  definirAoExigirTrocaDeSenha,
  definirAoExpirarSessao,
  ErroApi,
  MENSAGEM_GENERICA,
  MENSAGEM_SESSAO_EXPIRADA,
} from "../api/cliente";
import type { LoginResposta, Usuario } from "../api/tipos";
import { DialogoReentrada } from "./DialogoReentrada";
import { apagarToken, guardarToken, lerToken } from "./token";

export const MENSAGEM_INATIVIDADE = "Sua sessão foi encerrada por inatividade.";
export const MENSAGEM_REENTRADA = "Sua sessão expirou. Entre novamente para salvar.";
/** Fora das telas clínicas, como no assistente (F8, DF8-8). */
export const MENSAGEM_REENTRADA_CONTINUAR = "Sua sessão expirou. Entre novamente para continuar.";

/** Opções do comReentrada. `clinico`: texto clínico em jogo (prontuário e sessão). */
export interface OpcoesReentrada {
  clinico?: boolean;
}
export const MENSAGEM_REENTRADA_INATIVIDADE =
  "Sua sessão foi encerrada por inatividade. Entre novamente para salvar o que você escreveu.";

/** De quanto em quanto tempo a tela confere a atividade e a validade. */
export const INTERVALO_VERIFICACAO_MS = 15_000;

/** Atividade que mantém a sessão. Só o momento é anotado, nunca o conteúdo. */
const EVENTOS_DE_ATIVIDADE = ["keydown", "mousedown", "mousemove", "touchstart", "wheel", "scroll"] as const;

/** Estado da navegação que a tela de login lê. Nada disso vai para a URL. */
export interface EstadoLogin {
  /** Aviso de sucesso vindo de outra tela, como o da senha redefinida. */
  mensagem?: string;
}

/** Tela para voltar depois do login, só na memória, com quem estava nela. */
interface Retorno {
  caminho: string;
  usuarioId: string;
}

/** Telas públicas: nunca são tela de retorno. */
const TELAS_PUBLICAS = ["/login", "/esqueci-senha", "/redefinir-senha"];

interface ValorAuth {
  usuario: Usuario | null;
  /** Entrando pelo token guardado, depois de um F5. */
  carregando: boolean;
  /** Falha ao entrar pelo token guardado que não foi 401, como o servidor fora do ar. */
  erroAoCarregar: string | null;
  recarregar: () => void;
  /** Aviso para a tela de login, como o de sessão expirada ou de inatividade. */
  aviso: string | null;
  /**
   * Para onde o login leva: a tela anterior, só depois de sessão expirada ou de
   * saída por inatividade e só se quem entrou é o mesmo usuário; senão, "/".
   */
  telaDepoisDoLogin: string;
  entrar: (email: string, senha: string) => Promise<void>;
  sair: () => void;
  /** Marca (ou desmarca) uma tela com texto clínico não salvo. */
  protegerTexto: (chave: symbol, ativo: boolean) => void;
  /** Há texto clínico não salvo em alguma tela aberta. */
  temTextoProtegido: () => boolean;
  /**
   * Executa a operação clínica e, num 401, pede a senha de novo no diálogo de
   * reentrada e repete a operação, sem sair da tela (DF4-3).
   */
  comReentrada: <T>(acao: () => Promise<T>, opcoes?: OpcoesReentrada) => Promise<T>;
  /** Depois da troca da senha provisória: o sistema abre normalmente (DF6-3). */
  concluirTrocaDeSenha: () => void;
}

const ContextoAuth = createContext<ValorAuth | null>(null);

interface Reentrada {
  mensagem: string;
  /** Texto do diálogo: o clínico fala em salvar; o geral, em continuar (DF8-8). */
  clinico: boolean;
  /** Promessas à espera: true se a pessoa entrou de novo. */
  esperando: ((entrou: boolean) => void)[];
}

export function ProvedorAuth({ children }: { children: ReactNode }) {
  const navegar = useNavigate();
  const local = useLocation();
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [telaDepoisDoLogin, setTelaDepoisDoLogin] = useState("/");
  const [carregando, setCarregando] = useState(() => lerToken() !== null);
  const [erroAoCarregar, setErroAoCarregar] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);
  const [reentrada, setReentrada] = useState<Reentrada | null>(null);
  const reentradaAtual = useRef<Reentrada | null>(null);

  // Controle da sessão, só na memória (F-4): nada disso vai para o armazenamento.
  const emitidoEm = useRef(0);
  const validadeMs = useRef(0);
  const limiteInatividadeMs = useRef(0);
  const ultimaAtividade = useRef(0);
  const renovando = useRef(false);
  const textosProtegidos = useRef(new Set<symbol>());

  // Tela de retorno, só na memória (nada vai para o armazenamento do navegador).
  // Guardada na sessão expirada e na saída por inatividade; "Sair" a limpa.
  const retorno = useRef<Retorno | null>(null);
  const usuarioAtual = useRef<Usuario | null>(null);
  const caminhoAtual = useRef("/");
  usuarioAtual.current = usuario;
  caminhoAtual.current = `${local.pathname}${local.search}`;

  const aplicarLogin = useCallback((resposta: LoginResposta) => {
    const agora = Date.now();
    guardarToken(resposta.token);
    emitidoEm.current = agora;
    validadeMs.current = resposta.validade_segundos * 1000;
    // Perto do limite absoluto da sessão, a validade vem cortada; o tempo de
    // inatividade continua o da configuração, o maior já visto.
    limiteInatividadeMs.current = Math.max(limiteInatividadeMs.current, validadeMs.current);
    ultimaAtividade.current = agora;
    setUsuario(resposta.usuario);
  }, []);

  /**
   * Sai sem navegar: sem usuário, a RotaProtegida leva ao login com o aviso.
   * Usado na sessão expirada e na inatividade: guarda a tela de retorno, que só
   * vale se o mesmo usuário entrar de novo.
   */
  const encerrar = useCallback((mensagem: string) => {
    const quem = usuarioAtual.current;
    const onde = caminhoAtual.current;
    const telaInterna = !TELAS_PUBLICAS.includes(onde.split("?")[0]);
    retorno.current = quem && telaInterna ? { caminho: onde, usuarioId: quem.id } : null;
    apagarToken();
    textosProtegidos.current.clear();
    limiteInatividadeMs.current = 0;
    setAviso(mensagem);
    setUsuario(null);
  }, []);

  const pedirReentrada = useCallback((mensagem: string, clinico = true): Promise<boolean> => {
    return new Promise((resolver) => {
      const atual = reentradaAtual.current ?? { mensagem, clinico, esperando: [] };
      atual.esperando.push(resolver);
      reentradaAtual.current = atual;
      setReentrada({ ...atual });
    });
  }, []);

  const concluirReentrada = useCallback((entrou: boolean) => {
    const atual = reentradaAtual.current;
    reentradaAtual.current = null;
    setReentrada(null);
    atual?.esperando.forEach((resolver) => resolver(entrou));
  }, []);

  const temTextoProtegido = useCallback(() => textosProtegidos.current.size > 0, []);

  // Sem usuário, a RotaProtegida leva ao login (a tela de retorno fica aqui, na
  // memória, guardada pelo encerrar). O
  // aviso fica no estado, e não na navegação, para não disputar com ela.
  useEffect(() => {
    definirAoExpirarSessao(() => encerrar(MENSAGEM_SESSAO_EXPIRADA));
    return () => definirAoExpirarSessao(null);
  }, [encerrar]);

  // 403 de senha provisória (DF6-3), como a senha redefinida pelo
  // administrador durante a sessão: só a tela "Crie sua senha" fica.
  useEffect(() => {
    definirAoExigirTrocaDeSenha(() =>
      setUsuario((atual) => (atual && !atual.senha_provisoria ? { ...atual, senha_provisoria: true } : atual)),
    );
    return () => definirAoExigirTrocaDeSenha(null);
  }, []);

  const concluirTrocaDeSenha = useCallback(() => {
    setUsuario((atual) => (atual ? { ...atual, senha_provisoria: false } : atual));
  }, []);

  // F5: entra pela renovação, que devolve o usuário e a validade do token.
  useEffect(() => {
    if (lerToken() === null) {
      setCarregando(false);
      return;
    }
    const controle = new AbortController();
    setCarregando(true);
    setErroAoCarregar(null);
    renovarToken(controle.signal)
      .then((resposta) => {
        if (!controle.signal.aborted) {
          aplicarLogin(resposta);
          setCarregando(false);
        }
      })
      .catch((erro: unknown) => {
        if (controle.signal.aborted) {
          return;
        }
        if (erro instanceof ErroApi && erro.status === 401) {
          encerrar(MENSAGEM_SESSAO_EXPIRADA);
        } else {
          setErroAoCarregar(erro instanceof ErroApi ? erro.detalhe : MENSAGEM_GENERICA);
        }
        setCarregando(false);
      });
    return () => controle.abort();
  }, [tentativa, aplicarLogin, encerrar]);

  // Atividade: só o momento, nunca o que foi digitado.
  useEffect(() => {
    if (!usuario) {
      return;
    }
    const anotar = () => {
      ultimaAtividade.current = Date.now();
    };
    for (const evento of EVENTOS_DE_ATIVIDADE) {
      window.addEventListener(evento, anotar, { capture: true, passive: true });
    }
    return () => {
      for (const evento of EVENTOS_DE_ATIVIDADE) {
        window.removeEventListener(evento, anotar, { capture: true });
      }
    };
  }, [usuario]);

  // Renovação na metade da validade, se houve uso; saída por inatividade.
  useEffect(() => {
    if (!usuario || reentrada) {
      return;
    }

    async function renovarAgora() {
      renovando.current = true;
      try {
        aplicarLogin(await renovarToken());
      } catch (erro) {
        if (erro instanceof ErroApi && erro.status === 401) {
          // Token vencido, usuário desativado ou limite absoluto da sessão.
          if (textosProtegidos.current.size > 0) {
            apagarToken();
            void pedirReentrada(MENSAGEM_REENTRADA);
          } else {
            encerrar(erro.detalhe);
          }
        }
        // Falha de rede: tenta de novo na próxima verificação.
      } finally {
        renovando.current = false;
      }
    }

    const verificar = () => {
      const agora = Date.now();
      if (agora - ultimaAtividade.current >= limiteInatividadeMs.current) {
        if (textosProtegidos.current.size > 0) {
          apagarToken();
          void pedirReentrada(MENSAGEM_REENTRADA_INATIVIDADE);
        } else {
          encerrar(MENSAGEM_INATIVIDADE);
        }
        return;
      }
      const metade = emitidoEm.current + validadeMs.current / 2;
      if (agora >= metade && ultimaAtividade.current > emitidoEm.current && !renovando.current) {
        void renovarAgora();
      }
    };
    const relogio = window.setInterval(verificar, INTERVALO_VERIFICACAO_MS);
    return () => window.clearInterval(relogio);
  }, [usuario, reentrada, aplicarLogin, encerrar, pedirReentrada]);

  const recarregar = useCallback(() => setTentativa((valor) => valor + 1), []);

  const entrar = useCallback(
    async (email: string, senha: string) => {
      const resposta = await entrarNaApi(email, senha);
      // Compara o id devolvido pelo login com o de quem estava na tela de retorno.
      const anterior = retorno.current;
      retorno.current = null;
      setTelaDepoisDoLogin(anterior && anterior.usuarioId === resposta.usuario.id ? anterior.caminho : "/");
      setErroAoCarregar(null);
      setAviso(null);
      aplicarLogin(resposta);
    },
    [aplicarLogin],
  );

  const sair = useCallback(() => {
    // "Sair" limpa a tela de retorno: o próximo login abre a tela inicial.
    retorno.current = null;
    setTelaDepoisDoLogin("/");
    apagarToken();
    textosProtegidos.current.clear();
    limiteInatividadeMs.current = 0;
    setUsuario(null);
    setErroAoCarregar(null);
    setAviso(null);
    navegar("/login", { replace: true });
  }, [navegar]);

  const protegerTexto = useCallback((chave: symbol, ativo: boolean) => {
    if (ativo) {
      textosProtegidos.current.add(chave);
    } else {
      textosProtegidos.current.delete(chave);
    }
  }, []);

  const comReentrada = useCallback(
    async <T,>(acao: () => Promise<T>, opcoes: OpcoesReentrada = {}): Promise<T> => {
      try {
        return await acao();
      } catch (erro) {
        if (!(erro instanceof ErroApi && erro.status === 401)) {
          throw erro;
        }
        apagarToken();
        const clinico = Boolean(opcoes.clinico);
        const entrou = await pedirReentrada(clinico ? MENSAGEM_REENTRADA : MENSAGEM_REENTRADA_CONTINUAR, clinico);
        if (!entrou) {
          throw erro;
        }
        return acao();
      }
    },
    [pedirReentrada],
  );

  const valor = useMemo(
    () => ({
      usuario,
      carregando,
      erroAoCarregar,
      recarregar,
      aviso,
      telaDepoisDoLogin,
      entrar,
      sair,
      protegerTexto,
      temTextoProtegido,
      comReentrada,
      concluirTrocaDeSenha,
    }),
    [
      usuario,
      carregando,
      erroAoCarregar,
      recarregar,
      aviso,
      telaDepoisDoLogin,
      entrar,
      sair,
      protegerTexto,
      temTextoProtegido,
      comReentrada,
      concluirTrocaDeSenha,
    ],
  );

  return (
    <ContextoAuth.Provider value={valor}>
      {children}
      {reentrada && usuario && (
        <DialogoReentrada
          email={usuario.email}
          mensagem={reentrada.mensagem}
          clinico={reentrada.clinico}
          aoEntrar={async (senha) => {
            aplicarLogin(await entrarNaApi(usuario.email, senha));
            concluirReentrada(true);
          }}
          aoDesistir={() => {
            concluirReentrada(false);
            encerrar(MENSAGEM_SESSAO_EXPIRADA);
          }}
        />
      )}
    </ContextoAuth.Provider>
  );
}

/**
 * O comReentrada das telas clínicas (prontuário e sessão): o diálogo fala em salvar
 * o texto, e sair pede confirmação (F8, DF8-8).
 */
export function useReentradaClinica(): <T>(acao: () => Promise<T>) => Promise<T> {
  const { comReentrada } = useAuth();
  return useCallback(<T,>(acao: () => Promise<T>) => comReentrada(acao, { clinico: true }), [comReentrada]);
}

export function useAuth(): ValorAuth {
  const valor = useContext(ContextoAuth);
  if (valor === null) {
    throw new Error("useAuth precisa estar dentro do ProvedorAuth.");
  }
  return valor;
}
