// Rótulo da situação do agendamento, na cor do status e sempre com o texto (DF3-10).
// Usado no detalhe da agenda e na tela inicial.

import { Chip } from "@mui/material";

import type { AgendamentoListado } from "../../api/tipos";
import { CORES_SITUACAO, ROTULO_SITUACAO, situacaoDe } from "./status";

export function ChipSituacaoAgendamento({ agendamento }: { agendamento: AgendamentoListado }) {
  const situacao = situacaoDe(agendamento);
  const cores = CORES_SITUACAO[situacao];
  return (
    <Chip
      label={ROTULO_SITUACAO[situacao]}
      size="small"
      sx={{
        bgcolor: cores.fundo,
        color: cores.texto,
        border: `1px ${cores.tracejado ? "dashed" : "solid"} ${cores.borda}`,
      }}
    />
  );
}
