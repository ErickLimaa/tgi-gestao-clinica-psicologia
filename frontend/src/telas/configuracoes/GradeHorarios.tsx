// Grade de horários visual (DF6-2): os sete dias, cada um com seus blocos. Dia
// sem horário: "Sem atendimento" e o botão "Acrescentar". Dia com horário: um
// "+" pequeno depois do último bloco, com o balão "Acrescentar outro horário".
// Clicar num bloco abre a edição, com a exclusão. É a
// mesma grade que a agenda usa para os horários livres e os dias ocultos.

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { listarHorarios } from "../../api/configuracao";
import type { HorarioAtendimento } from "../../api/tipos";
import { useMensagens } from "../../componentes/Mensagens";
import { DialogoBloco } from "./DialogoBloco";
import type { ModoBloco } from "./DialogoBloco";
import { agruparPorDia, DIAS_DA_SEMANA, horaCurta, textoDoBloco } from "./grade";

export const AVISO_DA_GRADE = "Os agendamentos já marcados não mudam; a grade vale para os próximos.";

export function GradeHorarios({ psicologoId }: { psicologoId: string }) {
  const { sucesso } = useMensagens();
  const [blocos, setBlocos] = useState<HorarioAtendimento[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [modo, setModo] = useState<ModoBloco | null>(null);

  const reler = useCallback(async (sinal?: AbortSignal) => {
    const lista = await listarHorarios(psicologoId, sinal);
    setBlocos(lista);
    return lista;
  }, [psicologoId]);

  useEffect(() => {
    const controle = new AbortController();
    setBlocos(null);
    setErro(null);
    reler(controle.signal).catch((falha) => {
      if (!controle.signal.aborted) {
        setErro(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
      }
    });
    return () => controle.abort();
  }, [reler]);

  function concluir(mensagem: string) {
    setModo(null);
    sucesso(mensagem);
    reler().catch((falha) => setErro(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA));
  }

  const grupos = agruparPorDia(blocos ?? []);

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} role="region" aria-label="Horários de atendimento">
      <Typography variant="h6" component="h2" gutterBottom>
        Horários de atendimento
      </Typography>
      <Alert severity="info" sx={{ mb: 2 }}>
        {AVISO_DA_GRADE}
      </Alert>
      {erro && <Alert severity="error">{erro}</Alert>}
      {blocos === null && !erro && <CircularProgress size={24} aria-label="Carregando os horários" />}
      {blocos !== null && (
        <Stack divider={<Box sx={{ borderTop: 1, borderColor: "divider" }} />}>
          {DIAS_DA_SEMANA.map(({ numero, nome }) => {
            const doDia = grupos.get(numero) ?? [];
            return (
              <Box
                key={numero}
                role="group"
                aria-label={nome}
                sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, py: 1.5 }}
              >
                <Typography sx={{ width: 130, flexShrink: 0, fontWeight: 600 }}>{nome}</Typography>
                <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, flexGrow: 1 }}>
                  {doDia.length === 0 ? (
                    <>
                      <Typography variant="body2" color="text.secondary">
                        Sem atendimento
                      </Typography>
                      <Button
                        size="small"
                        startIcon={<AddIcon />}
                        aria-label={`Acrescentar horário: ${nome}`}
                        onClick={() => setModo({ tipo: "novo", dia: numero })}
                      >
                        Acrescentar
                      </Button>
                    </>
                  ) : (
                    <>
                      {doDia.map((bloco) => (
                        <Chip
                          key={bloco.id}
                          label={`${horaCurta(bloco.hora_inicio)} às ${horaCurta(bloco.hora_fim)}`}
                          aria-label={`Editar o horário de ${textoDoBloco(bloco)}`}
                          color="primary"
                          variant="outlined"
                          onClick={() => setModo({ tipo: "editar", bloco })}
                        />
                      ))}
                      {/* Dia com horário: só o "+" pequeno depois do último bloco. O
                          balão aparece também no foco pelo teclado. */}
                      <Tooltip title="Acrescentar outro horário">
                        <IconButton
                          size="small"
                          color="primary"
                          aria-label={`Acrescentar outro horário: ${nome}`}
                          onClick={() => setModo({ tipo: "novo", dia: numero })}
                        >
                          <AddIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </>
                  )}
                </Box>
              </Box>
            );
          })}
        </Stack>
      )}
      {modo && (
        <DialogoBloco
          key={modo.tipo === "editar" ? modo.bloco.id : `novo-${modo.dia}`}
          psicologoId={psicologoId}
          modo={modo}
          reler={() => reler()}
          aoConcluir={concluir}
          aoFechar={() => setModo(null)}
        />
      )}
    </Paper>
  );
}
