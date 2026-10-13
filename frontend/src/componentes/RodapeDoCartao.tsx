// Rodapé dos formulários de página (F8.1): os botões ficam dentro do cartão,
// embaixo, à direita, separados por uma linha. Quando há Cancelar, ele vem
// antes de Salvar.

import type { ReactNode } from "react";
import { Box } from "@mui/material";

export function RodapeDoCartao({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        display: "flex",
        justifyContent: "flex-end",
        flexWrap: "wrap",
        gap: 1.5,
        mt: 3,
        pt: 2,
        borderTop: 1,
        borderColor: "divider",
      }}
    >
      {children}
    </Box>
  );
}
