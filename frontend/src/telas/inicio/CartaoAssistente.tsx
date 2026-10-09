// Cartão "Pergunte ao assistente" da tela inicial (DF7-2), só para o psicólogo.
// A tela inicial nunca chama a IA sozinha: só quando o psicólogo envia ou clica
// num atalho, para não gastar a cota do Groq nem criar interação e auditoria a
// cada entrada. A pergunta vai para o /assistente pelo estado da navegação,
// nunca pelo endereço, e lá é enviada.

import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router";
import { Box, Button, Chip, Paper, Stack, TextField, Typography } from "@mui/material";

import type { EstadoAssistente } from "../assistente/TelaAssistente";

export const ATALHOS_DO_ASSISTENTE = [
  "Quais são meus horários livres nesta semana?",
  "Quais cobranças estão pendentes?",
  "Como está o financeiro deste mês?",
];

const LIMITE = 500;

export function CartaoAssistente() {
  const navegar = useNavigate();
  const [pergunta, setPergunta] = useState("");

  function abrir(texto: string) {
    const limpo = texto.trim();
    if (!limpo || limpo.length > LIMITE) {
      return;
    }
    const estado: EstadoAssistente = { pergunta: limpo };
    navegar("/assistente", { state: estado });
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    abrir(pergunta);
  }

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} role="region" aria-label="Pergunte ao assistente">
      <Typography variant="h6" component="h2" gutterBottom>
        Pergunte ao assistente
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Sobre a sua agenda e as suas finanças. Ele não acessa prontuários nem sessões.
      </Typography>
      <Box component="form" onSubmit={enviar} sx={{ display: "flex", gap: 1, alignItems: "flex-start", mb: 1.5 }}>
        <TextField
          id="pergunta-inicial"
          label="Sua pergunta"
          size="small"
          fullWidth
          value={pergunta}
          onChange={(evento) => setPergunta(evento.target.value)}
          error={pergunta.trim().length > LIMITE}
          helperText={pergunta.trim().length > LIMITE ? `A pergunta pode ter no máximo ${LIMITE} caracteres.` : undefined}
        />
        <Button type="submit" variant="contained" disabled={!pergunta.trim() || pergunta.trim().length > LIMITE}>
          Perguntar
        </Button>
      </Box>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
        {ATALHOS_DO_ASSISTENTE.map((atalho) => (
          <Chip key={atalho} label={atalho} variant="outlined" color="primary" onClick={() => abrir(atalho)} />
        ))}
      </Stack>
    </Paper>
  );
}
