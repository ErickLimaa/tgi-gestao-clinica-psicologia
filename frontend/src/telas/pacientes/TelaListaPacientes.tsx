// Lista de pacientes. A busca consulta a API depois da pausa de digitação
// (DF2-2) e, com o filtro, fica só no estado da tela, nunca no endereço do
// navegador. A tabela não mostra o CPF (DF2-3), e a busca por CPF continua
// funcionando. A paginação é feita aqui, porque a rota não pagina.

import { useEffect, useState } from "react";
import { Link as LinkDoRoteador, useNavigate } from "react-router";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  InputAdornment,
  Link,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import SearchIcon from "@mui/icons-material/Search";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { listarPacientes } from "../../api/pacientes";
import type { Paciente } from "../../api/tipos";
import { useValorComAtraso } from "../../utilitarios/atraso";
import { formatarData } from "../../utilitarios/datas";
import { formatarTelefone } from "../../utilitarios/telefone";
import { NomePaciente } from "./NomePaciente";
import { ChipSituacao, textoIdade } from "./TelaDetalhePaciente";

export const POR_PAGINA = 25;

type Situacao = "ativos" | "inativos" | "todos";

const FILTRO_ATIVO: Record<Situacao, boolean | undefined> = {
  ativos: true,
  inativos: false,
  todos: undefined,
};

export function TelaListaPacientes() {
  const navegar = useNavigate();
  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState<Situacao>("ativos");
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [pagina, setPagina] = useState(0);
  const buscaAtrasada = useValorComAtraso(busca.trim());

  useEffect(() => {
    // Cancela a consulta anterior, para uma resposta antiga não sobrescrever a nova.
    const controle = new AbortController();
    setCarregando(true);
    setErro(null);
    listarPacientes({ busca: buscaAtrasada, ativo: FILTRO_ATIVO[situacao] }, controle.signal)
      .then((lista) => {
        setPacientes(lista);
        setPagina(0);
        setCarregando(false);
      })
      .catch((falha) => {
        if (controle.signal.aborted) {
          return;
        }
        setErro(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
        setPacientes([]);
        setCarregando(false);
      });
    return () => controle.abort();
  }, [buscaAtrasada, situacao]);

  const visiveis = pacientes.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA);

  return (
    <Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2, mb: 3 }}>
        <Typography variant="h4" component="h1" sx={{ flexGrow: 1 }}>
          Pacientes
        </Typography>
        <Button variant="contained" startIcon={<AddIcon />} component={LinkDoRoteador} to="/pacientes/novo">
          Novo paciente
        </Button>
      </Box>

      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 2 }}>
        <TextField
          id="busca"
          label="Buscar por nome ou CPF"
          value={busca}
          onChange={(evento) => setBusca(evento.target.value)}
          sx={{ flexGrow: 1 }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon />
                </InputAdornment>
              ),
            },
            htmlInput: { autoComplete: "off" },
          }}
        />
        <TextField
          id="situacao"
          label="Situação"
          select
          value={situacao}
          onChange={(evento) => setSituacao(evento.target.value as Situacao)}
          sx={{ minWidth: 160 }}
        >
          <MenuItem value="ativos">Ativos</MenuItem>
          <MenuItem value="inativos">Inativos</MenuItem>
          <MenuItem value="todos">Todos</MenuItem>
        </TextField>
      </Stack>

      {erro && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {erro}
        </Alert>
      )}

      <Paper variant="outlined">
        {carregando ? (
          <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
            <CircularProgress aria-label="Carregando" />
          </Box>
        ) : pacientes.length === 0 ? (
          !erro && <Typography sx={{ p: 3 }} color="text.secondary">Nenhum paciente encontrado.</Typography>
        ) : (
          <>
            <TableContainer>
              <Table aria-label="Pacientes">
                <TableHead>
                  <TableRow>
                    <TableCell>Nome</TableCell>
                    <TableCell>Data de nascimento</TableCell>
                    <TableCell>Telefone</TableCell>
                    <TableCell>Situação</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {visiveis.map((paciente) => (
                    <TableRow
                      key={paciente.id}
                      hover
                      onClick={() => navegar(`/pacientes/${paciente.id}`)}
                      sx={{ cursor: "pointer" }}
                    >
                      <TableCell>
                        <Link
                          component={LinkDoRoteador}
                          to={`/pacientes/${paciente.id}`}
                          underline="hover"
                          color="inherit"
                          onClick={(evento) => evento.stopPropagation()}
                        >
                          <NomePaciente paciente={paciente} />
                        </Link>
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        {formatarData(paciente.data_nascimento)} ({textoIdade(paciente.data_nascimento)})
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{formatarTelefone(paciente.telefone)}</TableCell>
                      <TableCell>
                        <ChipSituacao ativo={paciente.ativo} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination
              component="div"
              count={pacientes.length}
              page={pagina}
              onPageChange={(_, nova) => setPagina(nova)}
              rowsPerPage={POR_PAGINA}
              rowsPerPageOptions={[]}
              labelDisplayedRows={({ from, to, count }) => `${from} a ${to} de ${count}`}
              getItemAriaLabel={(tipo) => (tipo === "next" ? "Próxima página" : tipo === "previous" ? "Página anterior" : tipo === "first" ? "Primeira página" : "Última página")}
            />
          </>
        )}
      </Paper>
    </Box>
  );
}
