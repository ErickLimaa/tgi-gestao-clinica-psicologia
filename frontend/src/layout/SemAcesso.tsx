import { Alert, Box } from "@mui/material";

export function SemAcesso() {
  return (
    <Box sx={{ p: 2 }}>
      <Alert severity="warning">Você não tem acesso a esta tela.</Alert>
    </Box>
  );
}
