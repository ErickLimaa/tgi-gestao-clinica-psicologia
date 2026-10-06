// Nome do paciente com o nome social em primeiro plano (DF2-4): quando há nome
// social, ele vem em destaque e o nome completo aparece menor, logo abaixo.

import { Box, Typography } from "@mui/material";

import type { Paciente } from "../../api/tipos";

interface Props {
  paciente: Pick<Paciente, "nome_completo" | "nome_social">;
  /** "cabecalho" é o título da tela de detalhe. */
  variante?: "lista" | "cabecalho";
}

export function NomePaciente({ paciente, variante = "lista" }: Props) {
  const principal = paciente.nome_social ?? paciente.nome_completo;
  const cabecalho = variante === "cabecalho";
  return (
    <Box>
      <Typography
        variant={cabecalho ? "h4" : "body2"}
        component={cabecalho ? "h1" : "span"}
        sx={{ fontWeight: cabecalho ? 400 : 600, display: "block" }}
      >
        {principal}
      </Typography>
      {paciente.nome_social && (
        <Typography variant={cabecalho ? "body1" : "caption"} color="text.secondary" component="span" sx={{ display: "block" }}>
          {paciente.nome_completo}
        </Typography>
      )}
    </Box>
  );
}
