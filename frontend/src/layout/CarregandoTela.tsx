import { Box, CircularProgress } from "@mui/material";

/** Enquanto o pedaço de uma tela é baixado (DF3-5). */
export function CarregandoTela() {
  return (
    <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
      <CircularProgress aria-label="Carregando a tela" />
    </Box>
  );
}
