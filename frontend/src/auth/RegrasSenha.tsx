// Regras da senha, só para informar. Quem confere é o backend (regra 1 do
// frontend), e a mensagem dele diz o que falta.

import { Box, Typography } from "@mui/material";

const REGRAS = [
  "pelo menos 10 caracteres",
  "uma letra maiúscula",
  "uma letra minúscula",
  "um número",
  "um caractere especial, como @, # ou !",
];

export function RegrasSenha() {
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        A senha precisa ter:
      </Typography>
      <Box component="ul" sx={{ m: 0, pl: 3, color: "text.secondary", typography: "body2" }}>
        {REGRAS.map((regra) => (
          <li key={regra}>{regra}</li>
        ))}
      </Box>
    </Box>
  );
}
