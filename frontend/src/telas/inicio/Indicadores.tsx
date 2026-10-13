// Indicadores do topo da tela inicial (F8.1): número grande, rótulo e "Abrir".
// Usam os dados que a tela já carrega; nenhum faz chamada própria.

import type { ReactNode } from "react";
import { Link as LinkDoRoteador } from "react-router";
import { Box, Button, CircularProgress, Paper, Typography } from "@mui/material";

import { MARCA } from "../../marca";

export interface PropsIndicador {
  rotulo: string;
  icone: ReactNode;
  /** null enquanto carrega. */
  valor: number | null;
  erro?: string | null;
  /** Linha pequena abaixo do rótulo, como o valor em aberto das vencidas. */
  detalhe?: string | null;
  /** Cor de alerta quando o valor for maior que zero. */
  alertaAcimaDeZero?: boolean;
  /** Para onde o "Abrir" leva: uma tela, com estado da navegação, ou uma ação na própria tela. */
  destino: { para: string; estado?: unknown } | { aoAbrir: () => void };
}

/** Cores do ícone e do número; o contraste é conferido no tema.test.ts. */
export const CORES_DO_INDICADOR = {
  normal: { fundo: MARCA.cores.fundoDestaque, cor: MARCA.cores.principalAcessivel },
  alerta: { fundo: "#FDECEA", cor: "#B3261E" },
};

export function Indicador({ rotulo, icone, valor, erro, detalhe, alertaAcimaDeZero, destino }: PropsIndicador) {
  const emAlerta = Boolean(alertaAcimaDeZero && valor !== null && valor > 0);
  const cores = emAlerta ? CORES_DO_INDICADOR.alerta : CORES_DO_INDICADOR.normal;
  const rotuloDoBotao = `Abrir ${rotulo.toLowerCase()}`;
  return (
    <Paper
      variant="outlined"
      role="region"
      aria-label={rotulo}
      sx={{ p: { xs: 2, sm: 2.5 }, display: "flex", alignItems: "center", gap: 2, height: "100%" }}
    >
      <Box
        aria-hidden
        sx={{
          width: 52,
          height: 52,
          borderRadius: 2,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          bgcolor: cores.fundo,
          color: cores.cor,
        }}
      >
        {icone}
      </Box>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        {valor === null && !erro && <CircularProgress size={24} aria-label={`Carregando: ${rotulo}`} />}
        {valor === null && erro && (
          <Typography variant="body2" color="error">
            {erro}
          </Typography>
        )}
        {valor !== null && (
          <Typography
            component="p"
            data-testid="valor-do-indicador"
            sx={{ fontSize: "2rem", fontWeight: 700, lineHeight: 1.1, color: emAlerta ? cores.cor : "text.primary" }}
          >
            {valor}
          </Typography>
        )}
        <Typography color="text.secondary">{rotulo}</Typography>
        {detalhe && (
          <Typography variant="body2" sx={{ color: emAlerta ? cores.cor : "text.secondary" }}>
            {detalhe}
          </Typography>
        )}
      </Box>
      {"para" in destino ? (
        <Button component={LinkDoRoteador} to={destino.para} state={destino.estado} aria-label={rotuloDoBotao}>
          Abrir
        </Button>
      ) : (
        <Button onClick={destino.aoAbrir} aria-label={rotuloDoBotao}>
          Abrir
        </Button>
      )}
    </Paper>
  );
}
