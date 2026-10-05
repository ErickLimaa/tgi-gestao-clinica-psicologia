import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { Alert, Box, Button, CircularProgress } from "@mui/material";

import { SemAcesso } from "../layout/SemAcesso";
import { useAuth } from "./ContextoAuth";
import type { EstadoLogin } from "./ContextoAuth";
import { temPermissao } from "./permissoes";
import type { Permissao } from "./permissoes";

interface Props {
  permissao?: Permissao;
  children: ReactNode;
}

/** Exige login e, se houver, a permissão da tela. */
export function RotaProtegida({ permissao, children }: Props) {
  const { usuario, carregando, erroAoCarregar, recarregar } = useAuth();
  const local = useLocation();

  if (carregando) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
        <CircularProgress aria-label="Carregando" />
      </Box>
    );
  }

  if (erroAoCarregar) {
    return (
      <Box sx={{ maxWidth: 480, mx: "auto", p: 4 }}>
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={recarregar}>
              Tentar novamente
            </Button>
          }
        >
          {erroAoCarregar}
        </Alert>
      </Box>
    );
  }

  if (!usuario) {
    const estado: EstadoLogin = { de: local.pathname };
    return <Navigate to="/login" replace state={estado} />;
  }

  if (permissao && !temPermissao(usuario, permissao)) {
    return <SemAcesso />;
  }

  return <>{children}</>;
}
