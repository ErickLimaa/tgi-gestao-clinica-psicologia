// Tela inicial com o resumo do dia (DF4-5, item 4), só com o que já existe:
// - para todos, os atendimentos de hoje: do próprio psicólogo ou, para a
//   secretária e o administrador, de todos os psicólogos;
// - só para o psicólogo, os atendimentos realizados sem sessão registrada, com
//   o atalho "Registrar sessão" (DF4-2).
// - para a secretária e o psicólogo, as cobranças vencidas (F5, DF5-4): para a
//   secretária, de todos os psicólogos; para o psicólogo, só as dele (o backend
//   garante). O administrador não acessa o financeiro e não vê o indicador.
// - para o psicólogo sem grade de horários, o aviso com o link para as
//   configurações (F6): sem grade, a agenda não oferece horário.
// - para o psicólogo, o cartão "Pergunte ao assistente" (F7, DF7-2), que só
//   chama a IA quando ele envia ou clica num atalho.
//
// F8.1: a data de hoje abaixo da saudação e os indicadores no topo (Atendimentos
// hoje, Cobranças vencidas e Sessões sem registro), cada um só para quem já via
// o bloco. Os dados são carregados uma vez aqui e entregues aos indicadores e
// aos blocos, sem chamada a mais. O bloco das vencidas virou só o indicador,
// com o valor em aberto numa linha pequena.

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link as LinkDoRoteador, useNavigate } from "react-router";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Grid,
  Link,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import EditNoteIcon from "@mui/icons-material/EditNote";
import EventIcon from "@mui/icons-material/Event";
import PaidIcon from "@mui/icons-material/Paid";
import dayjs from "dayjs";

import { listarAgendamentos } from "../../api/agenda";
import { listarHorarios } from "../../api/configuracao";
import { listarCobrancas } from "../../api/financeiro";
import { criarSessao } from "../../api/clinico";
import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import type { AgendamentoListado, Psicologo, Usuario } from "../../api/tipos";
import { listarPsicologos } from "../../api/usuarios";
import { useAuth } from "../../auth/ContextoAuth";
import { formatarDataHora, formatarHora, hojeNaClinica } from "../../utilitarios/datas";
import { formatarDinheiro, somarValores } from "../../utilitarios/dinheiro";
import { doRelogio, somarMinutos } from "../../utilitarios/relogio";
import type { EstadoFinanceiro } from "../financeiro/TelaFinanceiro";
import { ChipSituacaoAgendamento } from "../agenda/ChipSituacaoAgendamento";
import { NomePaciente } from "../pacientes/NomePaciente";
import { CartaoAssistente } from "./CartaoAssistente";
import { Indicador } from "./Indicadores";

function comoErro(falha: unknown): string {
  return falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA;
}

/** "Terça-feira, 6 de outubro de 2026", no fuso da clínica. */
export function hojePorExtenso(): string {
  const texto = dayjs.utc(hojeNaClinica()).locale("pt-br").format("dddd, D [de] MMMM [de] YYYY");
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

interface Carga<T> {
  dados: T | null;
  erro: string | null;
}

/** Carrega uma vez ao abrir; sem `ativo`, não chama nada. */
function useCarga<T>(carregar: (sinal: AbortSignal) => Promise<T>, ativo: boolean): Carga<T> {
  const [carga, setCarga] = useState<Carga<T>>({ dados: null, erro: null });
  useEffect(() => {
    if (!ativo) {
      return;
    }
    const controle = new AbortController();
    carregar(controle.signal)
      .then((dados) => setCarga({ dados, erro: null }))
      .catch((falha) => !controle.signal.aborted && setCarga({ dados: null, erro: comoErro(falha) }));
    return () => controle.abort();
    // Só na abertura da tela.
  }, [ativo]);
  return carga;
}

function NomeComLink({ agendamento }: { agendamento: AgendamentoListado }) {
  return (
    <Link component={LinkDoRoteador} to={`/pacientes/${agendamento.paciente_id}`} underline="hover" color="inherit">
      <NomePaciente
        paciente={{ nome_completo: agendamento.paciente_nome_completo, nome_social: agendamento.paciente_nome_social }}
      />
    </Link>
  );
}

function CabecalhoDoBloco({ titulo, id, acao }: { titulo: string; id?: string; acao?: ReactNode }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 1.5 }}>
      <Typography variant="h6" component="h2" id={id} tabIndex={id ? -1 : undefined} sx={{ outline: "none" }}>
        {titulo}
      </Typography>
      {acao}
    </Box>
  );
}

function AtendimentosDeHoje({ usuario, carga }: { usuario: Usuario; carga: Carga<AgendamentoListado[]> }) {
  const doPsicologo = usuario.perfil === "psicologo";
  const [psicologos, setPsicologos] = useState<Psicologo[]>([]);
  const { dados: lista, erro } = carga;

  useEffect(() => {
    if (doPsicologo) {
      return;
    }
    const controle = new AbortController();
    listarPsicologos(controle.signal)
      .then(setPsicologos)
      .catch(() => undefined);
    return () => controle.abort();
  }, [doPsicologo]);

  const nomeDoPsicologo = (id: string) => psicologos.find((psicologo) => psicologo.id === id)?.nome ?? "";

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, height: "100%" }}>
      <CabecalhoDoBloco
        titulo="Atendimentos de hoje"
        acao={
          <Button component={LinkDoRoteador} to="/agenda" size="small">
            Ver agenda
          </Button>
        }
      />
      {erro && <Alert severity="error">{erro}</Alert>}
      {lista === null && !erro && <CircularProgress size={24} aria-label="Carregando os atendimentos de hoje" />}
      {lista !== null && lista.length === 0 && <Typography color="text.secondary">Nenhum atendimento hoje.</Typography>}
      {lista !== null && lista.length > 0 && (
        <TableContainer>
          <Table size="small" aria-label="Atendimentos de hoje">
            <TableHead>
              <TableRow>
                <TableCell>Horário</TableCell>
                <TableCell>Paciente</TableCell>
                {!doPsicologo && <TableCell>Psicólogo</TableCell>}
                <TableCell>Situação</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {lista.map((item) => (
                <TableRow key={item.id}>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>
                    {formatarHora(item.inicio)} às {formatarHora(item.fim)}
                  </TableCell>
                  <TableCell>
                    <NomeComLink agendamento={item} />
                  </TableCell>
                  {!doPsicologo && <TableCell>{nomeDoPsicologo(item.psicologo_id)}</TableCell>}
                  <TableCell>
                    <ChipSituacaoAgendamento agendamento={item} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Paper>
  );
}

export const ID_SESSOES_SEM_REGISTRO = "sessoes-sem-registro";

function SessoesSemRegistro({ carga }: { carga: Carga<AgendamentoListado[]> }) {
  const { comReentrada } = useAuth();
  const navegar = useNavigate();
  const [erroDoRegistro, setErroDoRegistro] = useState<string | null>(null);
  const [registrando, setRegistrando] = useState<string | null>(null);
  const { dados: lista } = carga;
  const erro = erroDoRegistro ?? carga.erro;

  async function registrar(agendamento: AgendamentoListado) {
    setErroDoRegistro(null);
    setRegistrando(agendamento.id);
    try {
      const sessao = await comReentrada(() => criarSessao(agendamento.id));
      navegar(`/sessoes/${sessao.id}`);
    } catch (falha) {
      setErroDoRegistro(comoErro(falha));
      setRegistrando(null);
    }
  }

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, height: "100%" }}>
      <CabecalhoDoBloco titulo="Sessões sem registro" id={ID_SESSOES_SEM_REGISTRO} />
      {erro && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {erro}
        </Alert>
      )}
      {lista === null && !erro && <CircularProgress size={24} aria-label="Carregando os atendimentos sem sessão" />}
      {lista !== null && lista.length === 0 && (
        <Typography color="text.secondary">Nenhum atendimento sem sessão.</Typography>
      )}
      {lista !== null && lista.length > 0 && (
        <TableContainer>
          <Table size="small" aria-label="Sessões sem registro">
            <TableHead>
              <TableRow>
                <TableCell>Atendimento</TableCell>
                <TableCell>Paciente</TableCell>
                <TableCell align="right">Ação</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {lista.map((item) => (
                <TableRow key={item.id}>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>{formatarDataHora(item.inicio)}</TableCell>
                  <TableCell>
                    <NomeComLink agendamento={item} />
                  </TableCell>
                  <TableCell align="right">
                    <Button size="small" variant="outlined" onClick={() => registrar(item)} disabled={registrando !== null}>
                      Registrar sessão
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Paper>
  );
}

export const AVISO_SEM_GRADE = "Cadastre seus horários de atendimento para usar a agenda.";

function AvisoSemGrade({ psicologoId }: { psicologoId: string }) {
  const [semGrade, setSemGrade] = useState(false);

  useEffect(() => {
    const controle = new AbortController();
    listarHorarios(psicologoId, controle.signal)
      .then((blocos) => setSemGrade(blocos.length === 0))
      // Sem a grade, o aviso não aparece; os outros cartões seguem.
      .catch(() => undefined);
    return () => controle.abort();
  }, [psicologoId]);

  if (!semGrade) {
    return null;
  }
  return (
    <Alert
      severity="warning"
      action={
        <Button component={LinkDoRoteador} to="/configuracoes" color="inherit" size="small">
          Cadastrar horários
        </Button>
      }
    >
      {AVISO_SEM_GRADE}
    </Alert>
  );
}

function Resumo({ usuario }: { usuario: Usuario }) {
  const doPsicologo = usuario.perfil === "psicologo";
  const veCobrancas = usuario.perfil === "secretaria" || doPsicologo;
  const blocoSemSessao = useRef<HTMLDivElement>(null);

  const hoje = useCarga((sinal) => {
    const inicio = `${hojeNaClinica()}T00:00:00`;
    const filtros = {
      psicologo_id: doPsicologo ? usuario.id : undefined,
      de: doRelogio(inicio),
      ate: doRelogio(somarMinutos(inicio, 24 * 60)),
    };
    // Os cancelados não ocupam o dia; ficam de fora do resumo.
    return listarAgendamentos(filtros, sinal).then((itens) => itens.filter((item) => item.status !== "cancelado"));
  }, true);
  const vencidas = useCarga((sinal) => listarCobrancas({ vencidas: true }, sinal), veCobrancas);
  const semSessao = useCarga((sinal) => listarAgendamentos({ status: "realizado", sem_sessao: true }, sinal), doPsicologo);

  // Em aberto somado em centavos inteiros (DF5-2)
  const emAberto = vencidas.dados && vencidas.dados.length > 0 ? somarValores(vencidas.dados.map((item) => item.saldo)) : null;
  const quantosIndicadores = 1 + (veCobrancas ? 1 : 0) + (doPsicologo ? 1 : 0);
  const larguraDoIndicador = { xs: 12, sm: 12 / quantosIndicadores };

  function abrirSemSessao() {
    const bloco = blocoSemSessao.current;
    bloco?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    document.getElementById(ID_SESSOES_SEM_REGISTRO)?.focus({ preventScroll: true });
  }

  return (
    <Stack spacing={3}>
      {doPsicologo && <AvisoSemGrade psicologoId={usuario.id} />}
      <Grid container spacing={2.5}>
        <Grid size={larguraDoIndicador}>
          <Indicador
            rotulo="Atendimentos hoje"
            icone={<EventIcon />}
            valor={hoje.dados?.length ?? null}
            erro={hoje.erro}
            destino={{ para: "/agenda" }}
          />
        </Grid>
        {veCobrancas && (
          <Grid size={larguraDoIndicador}>
            <Indicador
              rotulo="Cobranças vencidas"
              icone={<PaidIcon />}
              valor={vencidas.dados?.length ?? null}
              erro={vencidas.erro}
              detalhe={emAberto ? `${formatarDinheiro(emAberto)} em aberto` : null}
              alertaAcimaDeZero
              destino={{ para: "/financeiro", estado: { soVencidas: true } satisfies EstadoFinanceiro }}
            />
          </Grid>
        )}
        {doPsicologo && (
          <Grid size={larguraDoIndicador}>
            <Indicador
              rotulo="Sessões sem registro"
              icone={<EditNoteIcon />}
              valor={semSessao.dados?.length ?? null}
              erro={semSessao.erro}
              destino={{ aoAbrir: abrirSemSessao }}
            />
          </Grid>
        )}
      </Grid>
      {doPsicologo && <CartaoAssistente />}
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: doPsicologo ? 6 : 12 }}>
          <AtendimentosDeHoje usuario={usuario} carga={hoje} />
        </Grid>
        {doPsicologo && (
          <Grid size={{ xs: 12, md: 6 }} ref={blocoSemSessao}>
            <SessoesSemRegistro carga={semSessao} />
          </Grid>
        )}
      </Grid>
    </Stack>
  );
}

export function TelaInicio() {
  const { usuario } = useAuth();
  if (!usuario) {
    return null;
  }
  return (
    <>
      {/* DF8-8: sem a frase "Você entrou como...". */}
      <Typography variant="h4" component="h1">
        Olá, {usuario.nome}.
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        {hojePorExtenso()}
      </Typography>
      <Resumo usuario={usuario} />
    </>
  );
}
