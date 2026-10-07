// Mensagens de sucesso que somem sozinhas (DF4-5, item 1): Snackbar no canto,
// por cerca de 5 segundos, em todo o sistema. Erros continuam fixos na tela,
// com Alert, porque pedem atenção. Nenhum dado clínico vai para as mensagens.

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Alert, Snackbar } from "@mui/material";

export const DURACAO_MENSAGEM_MS = 5000;

interface ValorMensagens {
  sucesso: (texto: string) => void;
}

const ContextoMensagens = createContext<ValorMensagens | null>(null);

interface Mensagem {
  chave: number;
  texto: string;
}

export function ProvedorMensagens({ children }: { children: ReactNode }) {
  const [mensagem, setMensagem] = useState<Mensagem | null>(null);

  const sucesso = useCallback((texto: string) => {
    setMensagem({ chave: Date.now() + Math.random(), texto });
  }, []);

  const valor = useMemo(() => ({ sucesso }), [sucesso]);

  return (
    <ContextoMensagens.Provider value={valor}>
      {children}
      <Snackbar
        key={mensagem?.chave}
        open={mensagem !== null}
        autoHideDuration={DURACAO_MENSAGEM_MS}
        onClose={(_, motivo) => {
          if (motivo !== "clickaway") {
            setMensagem(null);
          }
        }}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      >
        <Alert severity="success" variant="filled" onClose={() => setMensagem(null)} sx={{ width: "100%" }}>
          {mensagem?.texto}
        </Alert>
      </Snackbar>
    </ContextoMensagens.Provider>
  );
}

export function useMensagens(): ValorMensagens {
  const valor = useContext(ContextoMensagens);
  if (valor === null) {
    throw new Error("useMensagens precisa estar dentro do ProvedorMensagens.");
  }
  return valor;
}
