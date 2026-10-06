// Diálogo para acrescentar ou editar um responsável legal no detalhe do
// paciente. Editar envia o atualizado_em lido; no 409, relê o paciente e
// compara (DF2-5), como o formulário do paciente.

import { useState } from "react";
import type { FormEvent } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack } from "@mui/material";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { errosPorCampo } from "../../api/errosDeCampo";
import type { ErrosPorCampo } from "../../api/errosDeCampo";
import { alterarResponsavel, criarResponsavel, obterPaciente } from "../../api/pacientes";
import type { Responsavel } from "../../api/tipos";
import {
  CamposResponsavel,
  conferirResponsavel,
  RESPONSAVEL_VAZIO,
  responsavelParaApi,
  responsavelParaForm,
} from "./CamposResponsavel";
import type { FormResponsavel } from "./CamposResponsavel";

export const MENSAGEM_RESPONSAVEL_ALTERADO =
  "Outra pessoa alterou este responsável. Os dados foram recarregados.";

interface Props {
  pacienteId: string;
  /** Sem ele, o diálogo acrescenta um responsável. */
  responsavel: Responsavel | null;
  aoSalvar: (mensagem: string) => void;
  aoFechar: () => void;
}

/** Montado só quando aberto, para começar sempre com os dados certos. */
export function DialogoResponsavel({ pacienteId, responsavel, aoSalvar, aoFechar }: Props) {
  const editando = responsavel !== null;
  const [form, setForm] = useState<FormResponsavel>(() =>
    responsavel ? responsavelParaForm(responsavel) : RESPONSAVEL_VAZIO,
  );
  const [atualizadoEm, setAtualizadoEm] = useState(responsavel?.atualizado_em ?? null);
  const [errosLocais, setErrosLocais] = useState<ErrosPorCampo>({});
  const [erroApi, setErroApi] = useState<ErroApi | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErroApi(null);
    setAviso(null);
    const erros = conferirResponsavel(form);
    setErrosLocais(erros);
    if (Object.keys(erros).length > 0) {
      return;
    }

    setEnviando(true);
    try {
      const dados = responsavelParaApi(form);
      if (responsavel) {
        await alterarResponsavel(responsavel.id, { ...dados, atualizado_em: atualizadoEm as string });
        aoSalvar("Responsável atualizado.");
      } else {
        await criarResponsavel(pacienteId, dados);
        aoSalvar("Responsável cadastrado.");
      }
    } catch (falha) {
      const erro = falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA);
      if (responsavel && erro.status === 409 && (await recarregarSeAlterado(responsavel.id))) {
        setEnviando(false);
        return;
      }
      setErroApi(erro);
      setEnviando(false);
    }
  }

  async function recarregarSeAlterado(responsavelId: string): Promise<boolean> {
    try {
      const paciente = await obterPaciente(pacienteId);
      const atual = paciente.responsaveis.find((item) => item.id === responsavelId);
      if (!atual || atual.atualizado_em === atualizadoEm) {
        return false;
      }
      setForm(responsavelParaForm(atual));
      setAtualizadoEm(atual.atualizado_em);
      setErrosLocais({});
      setAviso(MENSAGEM_RESPONSAVEL_ALTERADO);
      return true;
    } catch {
      return false;
    }
  }

  const titulo = editando ? "Editar responsável" : "Acrescentar responsável";

  return (
    <Dialog open onClose={enviando ? undefined : aoFechar} aria-labelledby="dialogo-responsavel-titulo" maxWidth="md" fullWidth>
      <Box component="form" onSubmit={enviar} noValidate>
        <DialogTitle id="dialogo-responsavel-titulo">{titulo}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {aviso && <Alert severity="warning">{aviso}</Alert>}
            {erroApi && <Alert severity="error">{erroApi.detalhe}</Alert>}
            <CamposResponsavel
              idBase="dialogo-responsavel"
              valor={form}
              aoMudar={setForm}
              erros={{ ...errosPorCampo(erroApi), ...errosLocais }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={aoFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" disabled={enviando}>
            {enviando ? "Salvando..." : "Salvar"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
