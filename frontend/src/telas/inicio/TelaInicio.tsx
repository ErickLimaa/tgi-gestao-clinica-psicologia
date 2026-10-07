// Tela inicial com o resumo do dia (DF4-5, item 4), só com o que já existe:
// - para todos, os atendimentos de hoje: do próprio psicólogo ou, para a
//   secretária e o administrador, de todos os psicólogos;
// - só para o psicólogo, os atendimentos realizados sem sessão registrada, com
//   o atalho "Registrar sessão" (DF4-2).
// Pendências financeiras entram depois da F5.

import { useEffect, useState } from "react";
import { Link as LinkDoRoteador, useNavigate } from "react-router";
import {
  Alert,
  Button,
  CircularProgress,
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

import { listarAgendamentos } from "../../api/agenda";
import { criarSessao } from "../../api/clinico";
import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import type { AgendamentoListado, Psicologo, Usuario } from "../../api/tipos";
import { listarPsicologos } from "../../api/usuarios";
import { useAuth } from "../../auth/ContextoAuth";
import { ROTULO_PERFIL } from "../../auth/permissoes";
import { formatarDataHora, formatarHora, hojeNaClinica } from "../../utilitarios/datas";
import { doRelogio, somarMinutos } from "../../utilitarios/relogio";
import { ChipSituacaoAgendamento } from "../agenda/ChipSituacaoAgendamento";
import { NomePaciente } from "../pacientes/NomePaciente";

function comoErro(falha: unknown): string {
  return falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA;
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

function AtendimentosDeHoje({ usuario }: { usuario: Usuario }) {
  const doPsicologo = usuario.perfil === "psicologo";
  const [lista, setLista] = useState<AgendamentoListado[] | null>(null);
  const [psicologos, setPsicologos] = useState<Psicologo[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    const controle = new AbortController();
    const hoje = `${hojeNaClinica()}T00:00:00`;
    listarAgendamentos(
      {
        psicologo_id: doPsicologo ? usuario.id : undefined,
        de: doRelogio(hoje),
        ate: doRelogio(somarMinutos(hoje, 24 * 60)),
      },
      controle.signal,
    )
      // Os cancelados não ocupam o dia; ficam de fora do resumo.
      .then((itens) => setLista(itens.filter((item) => item.status !== "cancelado")))
      .catch((falha) => !controle.signal.aborted && setErro(comoErro(falha)));
    if (!doPsicologo) {
      listarPsicologos(controle.signal)
        .then(setPsicologos)
        .catch(() => undefined);
    }
    return () => controle.abort();
  }, [doPsicologo, usuario.id]);

  const nomeDoPsicologo = (id: string) => psicologos.find((psicologo) => psicologo.id === id)?.nome ?? "";

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Atendimentos de hoje
      </Typography>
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

function RealizadosSemSessao() {
  const { comReentrada } = useAuth();
  const navegar = useNavigate();
  const [lista, setLista] = useState<AgendamentoListado[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [registrando, setRegistrando] = useState<string | null>(null);

  useEffect(() => {
    const controle = new AbortController();
    listarAgendamentos({ status: "realizado", sem_sessao: true }, controle.signal)
      .then(setLista)
      .catch((falha) => !controle.signal.aborted && setErro(comoErro(falha)));
    return () => controle.abort();
  }, []);

  async function registrar(agendamento: AgendamentoListado) {
    setErro(null);
    setRegistrando(agendamento.id);
    try {
      const sessao = await comReentrada(() => criarSessao(agendamento.id));
      navegar(`/sessoes/${sessao.id}`);
    } catch (falha) {
      setErro(comoErro(falha));
      setRegistrando(null);
    }
  }

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Atendimentos realizados sem sessão registrada
      </Typography>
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
          <Table size="small" aria-label="Atendimentos realizados sem sessão registrada">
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

export function TelaInicio() {
  const { usuario } = useAuth();
  if (!usuario) {
    return null;
  }
  return (
    <>
      <Typography variant="h4" component="h1" gutterBottom>
        Olá, {usuario.nome}.
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Você entrou como {ROTULO_PERFIL[usuario.perfil]}
        {usuario.acesso_administrativo ? ", com acesso administrativo" : ""}.
      </Typography>
      <Stack spacing={3} sx={{ maxWidth: 1000 }}>
        <AtendimentosDeHoje usuario={usuario} />
        {usuario.perfil === "psicologo" && <RealizadosSemSessao />}
      </Stack>
    </>
  );
}
