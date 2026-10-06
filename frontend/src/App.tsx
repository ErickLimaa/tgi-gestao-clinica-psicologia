import "./utilitarios/datas";

import type { ReactNode } from "react";
import { Route, Routes } from "react-router";
import { CssBaseline, ThemeProvider } from "@mui/material";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";

import { ProvedorAuth } from "./auth/ContextoAuth";
import { RotaProtegida } from "./auth/RotaProtegida";
import { TelaEsqueciSenha } from "./auth/TelaEsqueciSenha";
import { TelaLogin } from "./auth/TelaLogin";
import { TelaRedefinirSenha } from "./auth/TelaRedefinirSenha";
import { Layout } from "./layout/Layout";
import { TELAS } from "./layout/telas";
import { TelaNaoEncontrada } from "./telas/nao-encontrada/TelaNaoEncontrada";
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
    </Provedores>
  );
}
