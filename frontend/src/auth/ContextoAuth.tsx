// Guarda o usuário logado só no estado do React. No F5, o token está no
// sessionStorage, e o usuário é relido do backend em /api/usuarios/eu. O token
// nunca é decodificado no frontend.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { entrar as entrarNaApi, obterUsuarioLogado } from "../api/auth";
import { definirAoExpirarSessao, ErroApi, MENSAGEM_GENERICA, MENSAGEM_SESSAO_EXPIRADA } from "../api/cliente";
import type { Usuario } from "../api/tipos";
import { apagarToken, guardarToken, lerToken } from "./token";

/** Estado da navegação que a tela de login lê. Nada disso vai para a URL. */
export interface EstadoLogin {
  /** Tela interna que a pessoa tentou abrir, para voltar a ela depois do login. */
  de?: string;
  /** Aviso de sucesso vindo de outra tela, como o da senha redefinida. */
  mensagem?: string;
}

interface ValorAuth {
  usuario: Usuario | null;
  /** Relendo o usuário do token guardado, depois de um F5. */
  carregando: boolean;
  /** Falha ao reler o usuário que não foi 401, como o servidor fora do ar. */
  erroAoCarregar: string | null;
  recarregar: () => void;
  /** Aviso para a tela de login, como o de sessão expirada. */
  aviso: string | null;
  entrar: (email: string, senha: string) => Promise<void>;
  sair: () => void;
}

const ContextoAuth = createContext<ValorAuth | null>(null);

export function ProvedorAuth({ children }: { children: ReactNode }) {
  const navegar = useNavigate();
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [carregando, setCarregando] = useState(() => lerToken() !== null);
  const [erroAoCarregar, setErroAoCarregar] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);

  // Sem usuário, a RotaProtegida leva ao login, lembrando a tela de origem. O
  // aviso fica no estado, e não na navegação, para não disputar com ela.
  useEffect(() => {
    definirAoExpirarSessao(() => {
      setAviso(MENSAGEM_SESSAO_EXPIRADA);
      setUsuario(null);
    });
    return () => definirAoExpirarSessao(null);
  }, []);

  useEffect(() => {
    if (lerToken() === null) {
      setCarregando(false);
      return;
    }
    const controle = new AbortController();
    setCarregando(true);
    setErroAoCarregar(null);
    obterUsuarioLogado(controle.signal)
      .then((lido) => {
        if (!controle.signal.aborted) {
          setUsuario(lido);
          setCarregando(false);
        }
      })
      .catch((erro: unknown) => {
        if (controle.signal.aborted) {
          return;
        }
        // O 401 já foi tratado pela camada da API, que levou ao login.
        if (!(erro instanceof ErroApi && erro.status === 401)) {
          setErroAoCarregar(erro instanceof ErroApi ? erro.detalhe : MENSAGEM_GENERICA);
        }
        setCarregando(false);
      });
    return () => controle.abort();
  }, [tentativa]);

  const recarregar = useCallback(() => setTentativa((valor) => valor + 1), []);

  const entrar = useCallback(async (email: string, senha: string) => {
    const resposta = await entrarNaApi(email, senha);
    guardarToken(resposta.token);
    setErroAoCarregar(null);
    setAviso(null);
    setUsuario(resposta.usuario);
  }, []);

  const sair = useCallback(() => {
    apagarToken();
    setUsuario(null);
    setErroAoCarregar(null);
    setAviso(null);
    navegar("/login", { replace: true });
  }, [navegar]);

  const valor = useMemo(
    () => ({ usuario, carregando, erroAoCarregar, recarregar, aviso, entrar, sair }),
    [usuario, carregando, erroAoCarregar, recarregar, aviso, entrar, sair],
  );

  return <ContextoAuth.Provider value={valor}>{children}</ContextoAuth.Provider>;
}

export function useAuth(): ValorAuth {
  const valor = useContext(ContextoAuth);
  if (valor === null) {
    throw new Error("useAuth precisa estar dentro do ProvedorAuth.");
  }
  return valor;
}
