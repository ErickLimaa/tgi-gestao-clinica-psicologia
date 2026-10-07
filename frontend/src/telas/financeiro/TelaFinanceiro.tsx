// Lista de cobranças com filtros e totais (DF5-1). Os filtros ficam só no
// estado da tela, nunca no endereço. Ao vir do cartão de vencidas ou do
// cadastro do paciente, o filtro chega pelo estado da navegação, é lido uma
// vez e sai do histórico (o nome do paciente não fica guardado no navegador).
// A rota não pagina: a paginação é na própria tela, como na F2.

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  Alert,
  Box,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  Grid,
  IconButton,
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
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import dayjs from "dayjs";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { listarCobrancas } from "../../api/financeiro";
import type { Cobranca, Psicologo, SituacaoCobranca } from "../../api/tipos";
import { listarPsicologos } from "../../api/usuarios";
import { useAuth } from "../../auth/ContextoAuth";
import { CampoBuscaPaciente } from "../../componentes/CampoBuscaPaciente";
import type { PacienteEscolhido } from "../../componentes/CampoBuscaPaciente";
import { formatarData, formatarDataHora, hojeNaClinica } from "../../utilitarios/datas";
import { formatarDinheiro } from "../../utilitarios/dinheiro";
import { doRelogio } from "../../utilitarios/relogio";
import { NomePaciente } from "../pacientes/NomePaciente";
import { ChipsCobranca } from "./ChipsCobranca";
import { totaisDasCobrancas } from "./totais";

export const POR_PAGINA = 25;

/** Filtro vindo de outra tela, pelo estado da navegação (DF5-4). */
export interface EstadoFinanceiro {
  paciente?: PacienteEscolhido;
  soVencidas?: boolean;
}

type FiltroSituacao = SituacaoCobranca | "todas";

/** Primeiro dia do mês, como "2026-10-01". */
function inicioDoMes(data: string): string {
  return `${data.slice(0, 7)}-01`;
}

function somarMeses(primeiroDia: string, meses: number): string {
  return dayjs.utc(primeiroDia).add(meses, "month").format("YYYY-MM-DD");
}

function Total({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, height: "100%" }} role="group" aria-label={rotulo}>
      <Typography variant="body2" color="text.secondary">
        {rotulo}
      </Typography>
      <Typography variant="h5" component="p" sx={{ fontWeight: 600 }}>
        {formatarDinheiro(valor)}
      </Typography>
    </Paper>
  );
}

export function TelaFinanceiro() {
  const { usuario } = useAuth();
  const local = useLocation();
  const navegar = useNavigate();
  const hoje = hojeNaClinica();
  const [vindoDeFora] = useState(() => (local.state as EstadoFinanceiro | null) ?? null);
  const daSecretaria = usuario?.perfil === "secretaria";

  const [mes, setMes] = useState(() => inicioDoMes(hoje));
  // Ao vir do cartão de vencidas ou do paciente, abre com todo o período.
  const [todoPeriodo, setTodoPeriodo] = useState(vindoDeFora !== null);
  const [situacao, setSituacao] = useState<FiltroSituacao>("todas");
  const [soVencidas, setSoVencidas] = useState(Boolean(vindoDeFora?.soVencidas));
  const [paciente, setPaciente] = useState<PacienteEscolhido | null>(vindoDeFora?.paciente ?? null);
  const [psicologoId, setPsicologoId] = useState("");
  const [psicologos, setPsicologos] = useState<Psicologo[]>([]);
  const [cobrancas, setCobrancas] = useState<Cobranca[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pagina, setPagina] = useState(0);

  // O filtro de outra tela sai do histórico assim que é lido.
  useEffect(() => {
    if (local.state) {
      navegar(local.pathname, { replace: true, state: null });
    }
  }, [local.state, local.pathname, navegar]);

  useEffect(() => {
    if (!daSecretaria) {
      return;
    }
    const controle = new AbortController();
    listarPsicologos(controle.signal)
      .then(setPsicologos)
      .catch(() => undefined);
    return () => controle.abort();
  }, [daSecretaria]);

  useEffect(() => {
    const controle = new AbortController();
    setCobrancas(null);
    setErro(null);
    listarCobrancas(
      {
        paciente_id: paciente?.id,
        psicologo_id: daSecretaria && psicologoId ? psicologoId : undefined,
        situacao: situacao === "todas" ? undefined : situacao,
        vencidas: soVencidas || undefined,
        de: todoPeriodo ? undefined : doRelogio(`${mes}T00:00:00`),
        ate: todoPeriodo ? undefined : doRelogio(`${somarMeses(mes, 1)}T00:00:00`),
      },
      controle.signal,
    )
      .then((lista) => {
        setCobrancas(lista);
        setPagina(0);
      })
      .catch((falha) => {
        if (!controle.signal.aborted) {
          setErro(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
          setCobrancas([]);
        }
      });
    return () => controle.abort();
  }, [paciente, psicologoId, situacao, soVencidas, todoPeriodo, mes, daSecretaria]);

  const lista = cobrancas ?? [];
  const totais = totaisDasCobrancas(lista);
  const visiveis = lista.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA);
  const nomeDoMes = dayjs.utc(mes).locale("pt-br").format("MMMM [de] YYYY");

  return (
    <Box>
      <Typography variant="h4" component="h1" sx={{ mb: 3 }}>
        Financeiro
      </Typography>

      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Stack spacing={2}>
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
            <IconButton aria-label="Mês anterior" onClick={() => setMes(somarMeses(mes, -1))} disabled={todoPeriodo}>
              <ChevronLeftIcon />
            </IconButton>
            <Typography
              component="h2"
              variant="h6"
              sx={{ minWidth: 190, textAlign: "center", color: todoPeriodo ? "text.disabled" : "text.primary" }}
            >
              {nomeDoMes}
            </Typography>
            <IconButton aria-label="Próximo mês" onClick={() => setMes(somarMeses(mes, 1))} disabled={todoPeriodo}>
              <ChevronRightIcon />
            </IconButton>
            <FormControlLabel
              control={<Checkbox checked={todoPeriodo} onChange={(evento) => setTodoPeriodo(evento.target.checked)} />}
              label="Todo o período"
              sx={{ ml: 1 }}
            />
            <FormControlLabel
              control={<Checkbox checked={soVencidas} onChange={(evento) => setSoVencidas(evento.target.checked)} />}
              label="Só vencidas"
            />
          </Box>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 6, md: daSecretaria ? 3 : 4 }}>
              <TextField
                id="financeiro-situacao"
                label="Situação"
                select
                fullWidth
                value={situacao}
                onChange={(evento) => setSituacao(evento.target.value as FiltroSituacao)}
              >
                <MenuItem value="todas">Todas</MenuItem>
                <MenuItem value="pendente">Pendente</MenuItem>
                <MenuItem value="parcial">Parcial</MenuItem>
                <MenuItem value="quitada">Quitada</MenuItem>
                <MenuItem value="cancelada">Cancelada</MenuItem>
              </TextField>
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: daSecretaria ? 5 : 8 }}>
              <CampoBuscaPaciente id="financeiro-paciente" valor={paciente} aoMudar={setPaciente} incluirInativos />
            </Grid>
            {daSecretaria && (
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField
                  id="financeiro-psicologo"
                  label="Psicólogo"
                  select
                  fullWidth
                  value={psicologoId}
                  onChange={(evento) => setPsicologoId(evento.target.value)}
                  slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
                >
                  <MenuItem value="">Todos</MenuItem>
                  {psicologos.map((psicologo) => (
                    <MenuItem key={psicologo.id} value={psicologo.id}>
                      {psicologo.nome}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
            )}
          </Grid>
        </Stack>
      </Paper>

      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, sm: 4 }}>
          <Total rotulo="Cobrado" valor={totais.cobrado} />
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <Total rotulo="Recebido" valor={totais.recebido} />
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <Total rotulo="Em aberto" valor={totais.emAberto} />
        </Grid>
      </Grid>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Totais do que está filtrado, sem as cobranças canceladas.
      </Typography>

      {erro && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {erro}
        </Alert>
      )}

      <Paper variant="outlined">
        {cobrancas === null ? (
          <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
            <CircularProgress aria-label="Carregando" />
          </Box>
        ) : lista.length === 0 ? (
          !erro && (
            <Typography sx={{ p: 3 }} color="text.secondary">
              Nenhuma cobrança encontrada.
            </Typography>
          )
        ) : (
          <>
            <TableContainer>
              <Table aria-label="Cobranças" size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Atendimento</TableCell>
                    <TableCell>Paciente</TableCell>
                    {daSecretaria && <TableCell>Psicólogo</TableCell>}
                    <TableCell align="right">Valor</TableCell>
                    <TableCell align="right">Pago</TableCell>
                    <TableCell align="right">Saldo</TableCell>
                    <TableCell>Vencimento</TableCell>
                    <TableCell>Situação</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {visiveis.map((item) => (
                    <TableRow key={item.id} hover onClick={() => navegar(`/financeiro/${item.id}`)} sx={{ cursor: "pointer" }}>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{formatarDataHora(item.atendimento_inicio)}</TableCell>
                      <TableCell>
                        <NomePaciente
                          paciente={{ nome_completo: item.paciente.nome, nome_social: item.paciente.nome_social }}
                        />
                      </TableCell>
                      {daSecretaria && <TableCell>{item.psicologo.nome}</TableCell>}
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        {formatarDinheiro(item.valor)}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        {formatarDinheiro(item.total_pago)}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        {formatarDinheiro(item.saldo)}
                      </TableCell>
                      <TableCell>{item.data_vencimento ? formatarData(item.data_vencimento) : "-"}</TableCell>
                      <TableCell>
                        <ChipsCobranca cobranca={item} hoje={hoje} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination
              component="div"
              count={lista.length}
              page={pagina}
              onPageChange={(_, nova) => setPagina(nova)}
              rowsPerPage={POR_PAGINA}
              rowsPerPageOptions={[]}
              labelDisplayedRows={({ from, to, count }) => `${from} a ${to} de ${count}`}
              getItemAriaLabel={(tipo) =>
                tipo === "next" ? "Próxima página" : tipo === "previous" ? "Página anterior" : tipo === "first" ? "Primeira página" : "Última página"
              }
            />
          </>
        )}
      </Paper>
    </Box>
  );
}
