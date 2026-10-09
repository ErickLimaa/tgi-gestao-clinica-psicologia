// Atendimentos do paciente por mês, no detalhe (F8, DF8-13): os últimos 12
// meses, com realizados, faltas e cancelados, pelo status do agendamento. Sem
// dado clínico. A secretária vê todos; o psicólogo, só os dele com o paciente
// (o backend garante); o administrador não vê a seção.

import { useEffect, useState } from "react";
import {
  Alert,
  CircularProgress,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import dayjs from "dayjs";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { obterAtendimentosPorMes } from "../../api/pacientes";
import type { AtendimentosDoMes } from "../../api/tipos";

/** "2026-10" vira "outubro de 2026". */
export function nomeDoMes(mes: string): string {
  return dayjs.utc(`${mes}-01`).locale("pt-br").format("MMMM [de] YYYY");
}

export function AtendimentosPorMes({ pacienteId, soOsMeus }: { pacienteId: string; soOsMeus: boolean }) {
  const [meses, setMeses] = useState<AtendimentosDoMes[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    const controle = new AbortController();
    obterAtendimentosPorMes(pacienteId, controle.signal)
      .then(setMeses)
      .catch((falha) => {
        if (!controle.signal.aborted) {
          setErro(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
        }
      });
    return () => controle.abort();
  }, [pacienteId]);

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} role="region" aria-label="Atendimentos por mês">
      <Typography variant="h6" component="h2">
        Atendimentos por mês
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Últimos 12 meses{soOsMeus ? ", só os seus atendimentos com este paciente" : ""}.
      </Typography>
      {erro && <Alert severity="error">{erro}</Alert>}
      {meses === null && !erro && <CircularProgress size={24} aria-label="Carregando os atendimentos por mês" />}
      {meses !== null && (
        <TableContainer>
          <Table size="small" aria-label="Atendimentos por mês">
            <TableHead>
              <TableRow>
                <TableCell>Mês</TableCell>
                <TableCell align="right">Realizados</TableCell>
                <TableCell align="right">Faltas</TableCell>
                <TableCell align="right">Cancelados</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {meses.map((mes) => (
                <TableRow key={mes.mes}>
                  <TableCell sx={{ textTransform: "capitalize" }}>{nomeDoMes(mes.mes)}</TableCell>
                  <TableCell align="right">{mes.realizados}</TableCell>
                  <TableCell align="right">{mes.faltas}</TableCell>
                  <TableCell align="right">{mes.cancelados}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Paper>
  );
}
