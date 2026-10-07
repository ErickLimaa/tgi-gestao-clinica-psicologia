// Lista dos prontuários do psicólogo logado (DF4-1): paciente, situação e data
// de abertura, sem nenhum conteúdo clínico. A listagem não grava auditoria. O
// filtro de situação fica só no estado da tela.

import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  Alert,
  Box,
  CircularProgress,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";

import { listarProntuarios } from "../../api/clinico";
import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import type { ProntuarioResumo, SituacaoProntuario } from "../../api/tipos";
import { useAuth } from "../../auth/ContextoAuth";
import { formatarData } from "../../utilitarios/datas";
import { NomePaciente } from "../pacientes/NomePaciente";
import { ROTULO_SITUACAO_PRONTUARIO } from "./rotulos";

type Filtro = SituacaoProntuario | "todos";

export function TelaListaProntuarios() {
  const { comReentrada } = useAuth();
  const navegar = useNavigate();
  const [prontuarios, setProntuarios] = useState<ProntuarioResumo[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("em_acompanhamento");

  useEffect(() => {
    let ativo = true;
    comReentrada(() => listarProntuarios())
      .then((lista) => ativo && setProntuarios(lista))
      .catch((falha) => ativo && setErro(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA));
    return () => {
      ativo = false;
    };
  }, [comReentrada]);

  const visiveis = (prontuarios ?? []).filter((item) => filtro === "todos" || item.situacao === filtro);

  return (
    <Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2, mb: 3 }}>
        <Typography variant="h4" component="h1" sx={{ flexGrow: 1 }}>
          Prontuários
        </Typography>
        <TextField
          id="prontuarios-situacao"
          label="Situação"
          select
          value={filtro}
          onChange={(evento) => setFiltro(evento.target.value as Filtro)}
          sx={{ minWidth: 220 }}
        >
          <MenuItem value="em_acompanhamento">Em acompanhamento</MenuItem>
          <MenuItem value="encerrado">Encerrados</MenuItem>
          <MenuItem value="todos">Todos</MenuItem>
        </TextField>
      </Box>

      {erro && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {erro}
        </Alert>
      )}

      <Paper variant="outlined">
        {prontuarios === null && !erro ? (
          <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
            <CircularProgress aria-label="Carregando" />
          </Box>
        ) : visiveis.length === 0 ? (
          !erro && (
            <Typography sx={{ p: 3 }} color="text.secondary">
              Nenhum prontuário encontrado.
            </Typography>
          )
        ) : (
          <TableContainer>
            <Table aria-label="Prontuários">
              <TableHead>
                <TableRow>
                  <TableCell>Paciente</TableCell>
                  <TableCell>Situação</TableCell>
                  <TableCell>Aberto em</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {visiveis.map((item) => (
                  <TableRow
                    key={item.id}
                    hover
                    onClick={() => navegar(`/pacientes/${item.paciente_id}/prontuario`)}
                    sx={{ cursor: "pointer" }}
                  >
                    <TableCell>
                      <NomePaciente
                        paciente={{ nome_completo: item.paciente_nome, nome_social: item.paciente_nome_social }}
                      />
                    </TableCell>
                    <TableCell>{ROTULO_SITUACAO_PRONTUARIO[item.situacao]}</TableCell>
                    <TableCell>{formatarData(item.data_abertura)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>
    </Box>
  );
}
