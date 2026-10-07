// Proteção do texto clínico não salvo (DF4-3). Com `sujo`, a tela:
// - pergunta antes de trocar de tela (useBlocker, do roteador de dados);
// - pede a confirmação do navegador ao fechar ou recarregar a aba;
// - avisa o controle da sessão, para a inatividade e o 401 abrirem o diálogo de
//   reentrada em vez de levar ao login.
// O texto continua só na memória da tela: nada vai para o armazenamento.

import { useCallback, useEffect, useRef } from "react";
import { useBeforeUnload, useBlocker } from "react-router";

import { DialogoConfirmacao } from "../componentes/DialogoConfirmacao";
import { useAuth } from "./ContextoAuth";

export const PERGUNTA_SAIR_SEM_SALVAR = "As alterações não salvas serão perdidas. Deseja sair mesmo assim?";

export function ProtecaoDeTexto({ sujo }: { sujo: boolean }) {
  const { protegerTexto, temTextoProtegido } = useAuth();
  const chave = useRef(Symbol("texto-clinico"));

  useEffect(() => {
    const atual = chave.current;
    protegerTexto(atual, sujo);
    return () => protegerTexto(atual, false);
  }, [sujo, protegerTexto]);

  // Lido do controle da sessão, e não do `sujo`: quando a pessoa desiste no
  // diálogo de reentrada, a proteção é retirada, e a saída para o login passa.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      sujo && temTextoProtegido() && currentLocation.pathname !== nextLocation.pathname,
  );

  useBeforeUnload(
    useCallback(
      (evento: BeforeUnloadEvent) => {
        if (sujo) {
          evento.preventDefault();
          evento.returnValue = "";
        }
      },
      [sujo],
    ),
  );

  return (
    <DialogoConfirmacao
      aberto={blocker.state === "blocked"}
      titulo="Sair sem salvar?"
      mensagem={PERGUNTA_SAIR_SEM_SALVAR}
      rotuloConfirmar="Sair sem salvar"
      perigoso
      aoConfirmar={() => blocker.proceed?.()}
      aoCancelar={() => blocker.reset?.()}
    />
  );
}
