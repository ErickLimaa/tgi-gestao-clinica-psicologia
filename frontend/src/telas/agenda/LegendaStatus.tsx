// Legenda das cores dos status (DF3.1-1). A cor nunca vem sozinha: cada
// quadrado tem o nome do status ao lado.

import { Box, Typography } from "@mui/material";

import { LEGENDA } from "./status";

export function LegendaStatus({ mostrarCancelados }: { mostrarCancelados: boolean }) {
  return (
    <Box component="ul" aria-label="Legenda dos status" sx={{ display: "flex", flexWrap: "wrap", gap: 2, listStyle: "none", m: 0, mb: 1.5, p: 0 }}>
      {LEGENDA.map(({ rotulo, cores }) => (
        <Box component="li" key={rotulo} sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
          <Box
            aria-hidden
            sx={{
              width: 14,
              height: 14,
              borderRadius: "3px",
              bgcolor: cores.tracejado ? "transparent" : cores.fundo,
              border: cores.tracejado ? `1px dashed ${cores.borda}` : "none",
            }}
          />
          <Typography variant="body2">
            {cores.tracejado && !mostrarCancelados ? `${rotulo} (oculto)` : rotulo}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}
