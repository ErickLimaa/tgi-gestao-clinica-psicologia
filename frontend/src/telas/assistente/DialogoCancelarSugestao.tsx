// Aprovação de uma sugestão de cancelamento (DF7-5). A origem é decisão do
// psicólogo, e nada vem marcado. Pelo paciente, a decisão de cobrança usa o
// diálogo da F3 (DialogoDecisaoCobranca), que envia pela rota da IA. Pelo
// profissional, não há cobrança.

import { useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
  Stack,
} from "@mui/material";

import type { DadosCobranca } from "../../api/agenda";
import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import type { OrigemCancelamento, RespostaAprovacaoIa } from "../../api/tipos";
import { DialogoDecisaoCobranca } from "../agenda/DialogosCobranca";
import type { ResultadoOperacao } from "../agenda/resultado";

interface Props {
  agendamentoId: string;
  /** Aprova pela rota da IA. Erros sobem para o diálogo mostrar. */
  aprovar: (origem: OrigemCancelamento, cobrar?: boolean, dados?: DadosCobranca) => Promise<RespostaAprovacaoIa>;
  aoConcluir: (resposta: RespostaAprovacaoIa) => void;
  aoFechar: () => void;
}

export function DialogoCancelarSugestao({ agendamentoId, aprovar, aoConcluir, aoFechar }: Props) {
  const [origem, setOrigem] = useState<OrigemCancelamento | null>(null);
  const [decidindoCobranca, setDecidindoCobranca] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (decidindoCobranca) {
    return (
      <DialogoDecisaoCobranca
        agendamento={{ id: agendamentoId }}
        tipo="cancelamento_paciente"
        semPreSelecao
        enviar={async (cobrar, dados): Promise<ResultadoOperacao> => {
          const resposta = await aprovar("paciente", cobrar, dados);
          aoConcluir(resposta);
          return { mensagem: "" };
        }}
        aoConcluir={() => undefined}
        aoFechar={aoFechar}
      />
    );
  }

  async function continuar() {
    if (origem === "paciente") {
      setDecidindoCobranca(true);
      return;
    }
    if (origem !== "profissional") {
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      aoConcluir(await aprovar("profissional"));
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
      setEnviando(false);
    }
  }

  return (
    <Dialog open onClose={enviando ? undefined : aoFechar} aria-labelledby="dialogo-cancelar-sugestao" maxWidth="xs" fullWidth>
      <DialogTitle id="dialogo-cancelar-sugestao">Aprovar o cancelamento</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {erro && <Alert severity="error">{erro}</Alert>}
          <FormControl>
            <FormLabel id="origem-cancelamento-sugestao">Quem cancelou?</FormLabel>
            <RadioGroup
              aria-labelledby="origem-cancelamento-sugestao"
              value={origem ?? ""}
              onChange={(evento) => setOrigem(evento.target.value as OrigemCancelamento)}
            >
              <FormControlLabel value="paciente" control={<Radio />} label="O paciente" />
              <FormControlLabel value="profissional" control={<Radio />} label="O profissional" />
            </RadioGroup>
          </FormControl>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={aoFechar} disabled={enviando}>
          Voltar
        </Button>
        <Button variant="contained" color="error" onClick={continuar} disabled={enviando || origem === null}>
          {origem === "paciente" ? "Continuar" : enviando ? "Cancelando..." : "Confirmar cancelamento"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
