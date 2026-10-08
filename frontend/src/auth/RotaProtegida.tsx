import { lazy } from "react";
import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { Alert, Box, Button, CircularProgress } from "@mui/material";

import { SemAcesso } from "../layout/SemAcesso";
import { useAuth } from "./ContextoAuth";
import { temPermissao } from "./permissoes";
import type { Permissao } from "./permissoes";

// Carregada só quando precisa, como as outras telas (DF3-5).
const TelaCrieSuaSenha = lazy(() => import("./TelaCrieSuaSenha").then((m) => ({ default: m.TelaCrieSuaSenha })));

interface Props {
  permissao?: Permissao;
  children: ReactNode;
}

/** Exige login e, se houver, a permissão da tela. */
export function RotaProtegida({ permissao, children }: Props) {
  const { usuario, carregando, erroAoCarregar, recarregar } = useAuth();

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

  // A tela de retorno não vai pela navegação: fica na memória do ContextoAuth,
  // que só a usa depois de sessão expirada ou inatividade e para o mesmo usuário.
  if (!usuario) {
    return <Navigate to="/login" replace />;
  }

  // Senha provisória (DF6-3): no lugar de todo o sistema, sem menu, só a troca
  // da senha. O backend recusa as outras rotas com 403 de qualquer forma.
  if (usuario.senha_provisoria) {
    return <TelaCrieSuaSenha />;
  }

  if (permissao && !temPermissao(usuario, permissao)) {
    return <SemAcesso />;
  }

  return <>{children}</>;
}
