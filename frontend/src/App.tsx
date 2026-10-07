import "./utilitarios/datas";

import { lazy, Suspense } from "react";
import type { ReactNode } from "react";
import { Route, Routes } from "react-router";
import { CssBaseline, ThemeProvider } from "@mui/material";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";

import { ProvedorAuth } from "./auth/ContextoAuth";
import { RotaProtegida } from "./auth/RotaProtegida";
import { CarregandoTela } from "./layout/CarregandoTela";
import { Layout } from "./layout/Layout";
import { TELAS } from "./layout/telas";
import { TelaNaoEncontrada } from "./telas/nao-encontrada/TelaNaoEncontrada";

// As telas públicas também são carregadas só quando abertas (DF3-5).
const TelaLogin = lazy(() => import("./auth/TelaLogin").then((m) => ({ default: m.TelaLogin })));
const TelaEsqueciSenha = lazy(() => import("./auth/TelaEsqueciSenha").then((m) => ({ default: m.TelaEsqueciSenha })));
const TelaRedefinirSenha = lazy(() =>
  import("./auth/TelaRedefinirSenha").then((m) => ({ default: m.TelaRedefinirSenha })),
);
import { tema } from "./tema";

/** Tema, datas e autenticação. Precisa estar dentro de um roteador. */
export function Provedores({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider theme={tema}>
      <CssBaseline />
      <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale="pt-br">
        <ProvedorAuth>{children}</ProvedorAuth>
      </LocalizationProvider>
    </ThemeProvider>
  );
}

export function App() {
  return (
    <Provedores>
      <Suspense fallback={<CarregandoTela />}>
        <Routes>
          <Route path="/login" element={<TelaLogin />} />
          <Route path="/esqueci-senha" element={<TelaEsqueciSenha />} />
          <Route path="/redefinir-senha" element={<TelaRedefinirSenha />} />
          <Route
            element={
              <RotaProtegida>
                <Layout />
              </RotaProtegida>
            }
          >
            {TELAS.map((tela) => (
              <Route
                key={tela.caminho}
                path={tela.caminho}
                element={<RotaProtegida permissao={tela}>{tela.elemento}</RotaProtegida>}
              />
            ))}
            <Route path="*" element={<TelaNaoEncontrada />} />
          </Route>
        </Routes>
      </Suspense>
    </Provedores>
  );
}
