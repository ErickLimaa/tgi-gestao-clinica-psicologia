// Acrescentar, editar ou excluir um bloco da grade de horários (DF6-2).
// Sobreposição (409) e hora inválida (422) mostram o detalhe do backend, que é
// quem confere (D-E4-1). No 409 da edição, a grade é relida: se o bloco mudou
// em outra janela, o diálogo recarrega com o aviso (DF2-5).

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

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { alterarHorario, criarHorario, excluirHorario } from "../../api/configuracao";
import type { HorarioAtendimento } from "../../api/tipos";
import { DialogoConfirmacao } from "../../componentes/DialogoConfirmacao";
import { DIAS_DA_SEMANA, horaCurta, textoDoBloco } from "./grade";

export const MENSAGEM_BLOCO_ALTERADO = "Este horário foi alterado em outra janela. Os dados foram recarregados.";
export const MENSAGEM_BLOCO_EXCLUIDO = "Este horário foi excluído em outra janela.";

export type ModoBloco = { tipo: "novo"; dia: number } | { tipo: "editar"; bloco: HorarioAtendimento };

interface Props {
  psicologoId: string;
  modo: ModoBloco;
  /** Relê a grade e devolve a lista nova, para o 409 da edição. */
  reler: () => Promise<HorarioAtendimento[]>;
  aoConcluir: (mensagem: string) => void;
  aoFechar: () => void;
}

export function DialogoBloco({ psicologoId, modo, reler, aoConcluir, aoFechar }: Props) {
  const inicial = modo.tipo === "editar" ? modo.bloco : null;
  const [dia, setDia] = useState(modo.tipo === "editar" ? modo.bloco.dia_semana : modo.dia);
  const [inicio, setInicio] = useState(inicial ? horaCurta(inicial.hora_inicio) : "");
  const [fim, setFim] = useState(inicial ? horaCurta(inicial.hora_fim) : "");
  const [atualizadoEm, setAtualizadoEm] = useState(inicial?.atualizado_em ?? "");
  const [faltando, setFaltando] = useState(false);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);
  const [excluidoPorOutro, setExcluidoPorOutro] = useState(false);

  async function recarregarSeAlterado(): Promise<boolean> {
    if (!inicial) {
      return false;
    }
    try {
      const atual = (await reler()).find((bloco) => bloco.id === inicial.id);
      if (!atual) {
        setExcluidoPorOutro(true);
        setAviso(MENSAGEM_BLOCO_EXCLUIDO);
        return true;
      }
      if (atual.atualizado_em === atualizadoEm) {
        return false;
      }
      setDia(atual.dia_semana);
      setInicio(horaCurta(atual.hora_inicio));
      setFim(horaCurta(atual.hora_fim));
      setAtualizadoEm(atual.atualizado_em);
      setAviso(MENSAGEM_BLOCO_ALTERADO);
      return true;
    } catch {
      return false;
    }
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setAviso(null);
    setFaltando(!inicio || !fim);
    if (!inicio || !fim) {
      return;
    }
    setOcupado(true);
    const dados = { dia_semana: dia, hora_inicio: inicio, hora_fim: fim };
    try {
      if (inicial) {
        const salvo = await alterarHorario(inicial.id, { ...dados, atualizado_em: atualizadoEm });
        aoConcluir(`Horário alterado: ${textoDoBloco(salvo)}.`);
      } else {
        const criado = await criarHorario(psicologoId, dados);
        aoConcluir(`Horário acrescentado: ${textoDoBloco(criado)}.`);
      }
    } catch (falha) {
      const erroApi = falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA);
      if (!(erroApi.status === 409 && (await recarregarSeAlterado()))) {
        setErro(erroApi);
      }
      setOcupado(false);
    }
  }

  async function excluir() {
    if (!inicial) {
      return;
    }
    setErroExclusao(null);
    setOcupado(true);
    try {
      await excluirHorario(inicial.id);
      setConfirmandoExclusao(false);
      aoConcluir(`Horário excluído: ${textoDoBloco(inicial)}.`);
    } catch (falha) {
      setErroExclusao(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
      setOcupado(false);
    }
  }

  const erroDo = (campo: string) => erro?.mensagemDoCampo(campo);

  return (
    <>
      <Dialog open onClose={ocupado ? undefined : aoFechar} aria-labelledby="dialogo-bloco-titulo" maxWidth="xs" fullWidth>
        <Box component="form" onSubmit={salvar} noValidate>
          <DialogTitle id="dialogo-bloco-titulo">{inicial ? "Editar horário" : "Novo horário"}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
              {aviso && <Alert severity="warning">{aviso}</Alert>}
              {erro && <Alert severity="error">{erro.detalhe}</Alert>}
              {faltando && <Alert severity="error">Informe a hora inicial e a hora final.</Alert>}
              <TextField
                id="dia_semana"
                label="Dia da semana"
                select
                fullWidth
                value={dia}
                onChange={(evento) => setDia(Number(evento.target.value))}
                disabled={excluidoPorOutro}
              >
                {DIAS_DA_SEMANA.map(({ numero, nome }) => (
                  <MenuItem key={numero} value={numero}>
                    {nome}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                id="hora_inicio"
                label="Hora inicial"
                type="time"
                fullWidth
                value={inicio}
                onChange={(evento) => setInicio(evento.target.value)}
                error={Boolean(erroDo("hora_inicio")) || (faltando && !inicio)}
                helperText={erroDo("hora_inicio")}
                disabled={excluidoPorOutro}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 300 } }}
              />
              <TextField
                id="hora_fim"
                label="Hora final"
                type="time"
                fullWidth
                value={fim}
                onChange={(evento) => setFim(evento.target.value)}
                error={Boolean(erroDo("hora_fim")) || (faltando && !fim)}
                helperText={erroDo("hora_fim")}
                disabled={excluidoPorOutro}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 300 } }}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            {inicial && !excluidoPorOutro && (
              <Button
                color="error"
                onClick={() => {
                  setErroExclusao(null);
                  setConfirmandoExclusao(true);
                }}
                disabled={ocupado}
                sx={{ mr: "auto" }}
              >
                Excluir
              </Button>
            )}
            <Button onClick={aoFechar} disabled={ocupado}>
              {excluidoPorOutro ? "Fechar" : "Cancelar"}
            </Button>
            {!excluidoPorOutro && (
              <Button type="submit" variant="contained" disabled={ocupado}>
                Salvar
              </Button>
            )}
          </DialogActions>
        </Box>
      </Dialog>
      {inicial && (
        <DialogoConfirmacao
          aberto={confirmandoExclusao}
          titulo="Excluir horário"
          mensagem={`Excluir o horário de ${textoDoBloco(inicial)}? Os agendamentos já marcados não mudam.`}
          rotuloConfirmar="Excluir"
          perigoso
          ocupado={ocupado}
          erro={erroExclusao}
          aoConfirmar={excluir}
          aoCancelar={() => setConfirmandoExclusao(false)}
        />
      )}
    </>
  );
}
