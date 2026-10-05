// Tela provisória. A recuperação de senha por e-mail vem na etapa RS, logo
// depois da F1.

import { Link as LinkDoRoteador } from "react-router";
import { Box, Button, Typography } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";

import { MARCA } from "../marca";

export function TelaEsqueciSenha() {
  return (
    <Box
      component="main"
      sx={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", px: 2, py: 6 }}
    >
      <Box sx={{ width: "100%", maxWidth: 400, textAlign: "center" }}>
        <Box
          component="img"
          src={MARCA.logo}
          alt={`${MARCA.nome}: ${MARCA.slogan}`}
          sx={{ width: "70%", maxWidth: 240, mx: "auto", mb: 4, display: "block" }}
        />
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700, mb: 2 }}>
          Esqueci minha senha
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 4 }}>
          A recuperação de senha por e-mail está em preparação.
        </Typography>
        <Button component={LinkDoRoteador} to="/login" variant="contained" startIcon={<ArrowBackIcon />}>
          Voltar ao login
        </Button>
      </Box>
    </Box>
  );
}
