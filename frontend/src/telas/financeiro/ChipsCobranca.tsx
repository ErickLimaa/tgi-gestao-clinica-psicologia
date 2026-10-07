// Situação da cobrança e a marca "Vencida", sempre com o texto (a cor nunca
// vem sozinha).

import { Chip, Stack } from "@mui/material";

import type { Cobranca } from "../../api/tipos";
import { CORES_SITUACAO_COBRANCA, CORES_VENCIDA, estaVencida, ROTULO_SITUACAO_COBRANCA } from "./situacao";

export function ChipsCobranca({ cobranca, hoje }: { cobranca: Pick<Cobranca, "situacao" | "data_vencimento">; hoje: string }) {
  const cores = CORES_SITUACAO_COBRANCA[cobranca.situacao];
  return (
    <Stack direction="row" spacing={0.5} sx={{ flexWrap: "wrap", gap: 0.5 }}>
      <Chip
        size="small"
        label={ROTULO_SITUACAO_COBRANCA[cobranca.situacao]}
        sx={{ bgcolor: cores.fundo, color: cores.texto }}
      />
      {estaVencida(cobranca, hoje) && (
        <Chip size="small" label="Vencida" sx={{ bgcolor: CORES_VENCIDA.fundo, color: CORES_VENCIDA.texto }} />
      )}
    </Stack>
  );
}
