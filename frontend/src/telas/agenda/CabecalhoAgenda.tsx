// Cabeçalho próprio da agenda (DF3.1-1), com componentes do MUI nas cores do
// MindCare. O cabeçalho padrão do FullCalendar fica desligado; os botões usam
// a API do calendário.

import { Box, Button, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";

import type { TipoDeVisao } from "./titulo";

const VISOES: { tipo: TipoDeVisao; rotulo: string }[] = [
  { tipo: "timeGridDay", rotulo: "Dia" },
  { tipo: "timeGridWeek", rotulo: "Semana" },
  { tipo: "dayGridMonth", rotulo: "Mês" },
];

interface Props {
  titulo: string;
  tipo: TipoDeVisao;
  aoAnterior: () => void;
  aoProximo: () => void;
  aoHoje: () => void;
  aoMudarVisao: (tipo: TipoDeVisao) => void;
}

const BOTAO_PEQUENO = { minWidth: 40, px: 1, color: "text.primary", borderColor: "divider" } as const;

export function CabecalhoAgenda({ titulo, tipo, aoAnterior, aoProximo, aoHoje, aoMudarVisao }: Props) {
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "1fr auto 1fr" },
        alignItems: "center",
        gap: 1.5,
        mb: 1.5,
      }}
    >
      <Box sx={{ display: "flex", gap: 1 }}>
        <Button variant="outlined" size="small" sx={BOTAO_PEQUENO} onClick={aoAnterior} aria-label="Período anterior">
          <ChevronLeftIcon fontSize="small" />
        </Button>
        <Button variant="outlined" size="small" sx={BOTAO_PEQUENO} onClick={aoProximo} aria-label="Próximo período">
          <ChevronRightIcon fontSize="small" />
        </Button>
        <Button variant="outlined" size="small" sx={{ ...BOTAO_PEQUENO, px: 2 }} onClick={aoHoje}>
          Hoje
        </Button>
      </Box>
      <Typography component="h2" variant="h6" sx={{ textAlign: { md: "center" }, fontWeight: 500 }} aria-live="polite">
        {titulo}
      </Typography>
      <Box sx={{ display: "flex", justifyContent: { md: "flex-end" } }}>
        <ToggleButtonGroup
          exclusive
          size="small"
          color="primary"
          value={tipo}
          onChange={(_, novo: TipoDeVisao | null) => novo && aoMudarVisao(novo)}
          aria-label="Visão da agenda"
          sx={{
            "& .MuiToggleButton-root": { px: 2, textTransform: "none", color: "primary.main" },
            "& .MuiToggleButton-root.Mui-selected, & .MuiToggleButton-root.Mui-selected:hover": {
              bgcolor: "primary.main",
              color: "primary.contrastText",
            },
          }}
        >
          {VISOES.map((visao) => (
            <ToggleButton key={visao.tipo} value={visao.tipo}>
              {visao.rotulo}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>
    </Box>
  );
}
