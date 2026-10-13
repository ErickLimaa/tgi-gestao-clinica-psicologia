// Tema do MUI com as cores da marca, em português do Brasil (componentes e
// seletor de datas). A fonte é a do sistema: sem pacote de fonte nem chamada externa.
//
// F8.1: fundo cinza bem claro com cartões brancos de borda suave, e texto um
// pouco maior (item 14 das sugestões): body2, botões e células de tabela com
// 15 px, legendas com 13 px e linhas de tabela mais altas. O body1 continua
// com 16 px.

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
      background: { default: MARCA.cores.fundoPagina, paper: "#FFFFFF" },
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
      body2: { fontSize: "0.9375rem" },
      button: { fontSize: "0.9375rem" },
      caption: { fontSize: "0.8125rem" },
    },
    components: {
      MuiPaper: {
        styleOverrides: {
          outlined: { borderColor: MARCA.cores.bordaCartao, borderRadius: 8 },
        },
      },
      MuiTableCell: {
        styleOverrides: {
          root: { fontSize: "0.9375rem" },
          // Linha de cerca de 44 px na tabela compacta (antes, cerca de 33 px)
          sizeSmall: { paddingTop: 10, paddingBottom: 10 },
        },
      },
    },
  },
  ptBRDatas,
  ptBR,
);
