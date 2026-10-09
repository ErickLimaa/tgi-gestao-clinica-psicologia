// Encerramento do prontuário (DF4-4): motivo, data (padrão hoje, sem data
// futura) e observações opcionais. O 409 do rascunho pendente (V5) aparece no
// próprio diálogo, com o detalhe do backend.

import { useState } from "react";
import type { FormEvent } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
} from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";

import { encerrarProntuario } from "../../api/clinico";
import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import type { MotivoEncerramento, Prontuario } from "../../api/tipos";
import { useReentradaClinica } from "../../auth/ContextoAuth";
import { dataParaApi, hojeNaClinica } from "../../utilitarios/datas";
import { MOTIVOS_ENCERRAMENTO, textoOuNull } from "./rotulos";

interface Props {
  prontuario: Prontuario;
  aoConcluir: (prontuario: Prontuario) => void;
  aoFechar: () => void;
}

export function DialogoEncerrar({ prontuario, aoConcluir, aoFechar }: Props) {
  const comReentrada = useReentradaClinica();
  const hoje = hojeNaClinica();
  const [motivo, setMotivo] = useState<MotivoEncerramento | "">("");
  const [data, setData] = useState<Dayjs | null>(() => dayjs(hoje));
  const [observacoes, setObservacoes] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const locais: Record<string, string> = {};
    if (!motivo) {
      locais.motivo = "Escolha o motivo.";
    }
    if (!data || !data.isValid()) {
      locais.data = "Informe a data do encerramento.";
    } else if (dataParaApi(data) > hoje) {
      locais.data = "A data de encerramento não pode estar no futuro.";
    }
    setErros(locais);
    setErro(null);
    if (Object.keys(locais).length > 0) {
      return;
    }
    setEnviando(true);
    try {
      const encerrado = await comReentrada(() =>
        encerrarProntuario(prontuario.id, {
          motivo: motivo as MotivoEncerramento,
          data_encerramento: dataParaApi(data as Dayjs),
          observacoes: textoOuNull(observacoes),
        }),
      );
      aoConcluir(encerrado);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
      setEnviando(false);
    }
  }

  return (
    <Dialog open onClose={enviando ? undefined : aoFechar} aria-labelledby="dialogo-encerrar-titulo" maxWidth="sm" fullWidth>
      <Box component="form" onSubmit={enviar} noValidate>
        <DialogTitle id="dialogo-encerrar-titulo">Encerrar prontuário</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {erro && <Alert severity="error">{erro}</Alert>}
            <TextField
              id="encerrar-motivo"
              label="Motivo"
              select
              required
              value={motivo}
              onChange={(evento) => setMotivo(evento.target.value as MotivoEncerramento)}
              error={Boolean(erros.motivo)}
              helperText={erros.motivo}
            >
              {MOTIVOS_ENCERRAMENTO.map(({ valor, rotulo }) => (
                <MenuItem key={valor} value={valor}>
                  {rotulo}
                </MenuItem>
              ))}
            </TextField>
            <DatePicker
              label="Data do encerramento"
              value={data}
              onChange={setData}
              maxDate={dayjs(hoje)}
              slotProps={{
                textField: {
                  id: "encerrar-data",
                  name: "encerrar-data",
                  required: true,
                  error: Boolean(erros.data),
                  helperText: erros.data,
                },
              }}
            />
            <TextField
              id="encerrar-observacoes"
              label="Observações"
              multiline
              minRows={3}
              value={observacoes}
              onChange={(evento) => setObservacoes(evento.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={aoFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" color="error" disabled={enviando}>
            {enviando ? "Encerrando..." : "Encerrar prontuário"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
