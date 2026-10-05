// Tema do MUI com as cores da marca, em português do Brasil (componentes e
// seletor de datas). A fonte é a do sistema: sem pacote de fonte nem chamada externa.

import { createTheme } from "@mui/material/styles";
import { ptBR } from "@mui/material/locale";
import { ptBR as ptBRDatas } from "@mui/x-date-pickers/locales";

import { MARCA } from "./marca";

export const tema = createTheme(
  {
    palette: {
      // A primary pinta os botões e o texto branco sobre a cor: por isso é a
      // versão acessível. A cor da marca entra direto onde é decorativa.
      primary: { main: MARCA.cores.principalAcessivel, contrastText: "#FFFFFF" },
      text: { primary: MARCA.cores.textoEscuro },
    },
    typography: {
      fontFamily: [
        "system-ui",
        "-apple-system",
        '"Segoe UI"',
        "Roboto",
        '"Helvetica Neue"',
        "Arial",
        "sans-serif",
      ].join(","),
    },
  },
  ptBRDatas,
  ptBR,
);
