// Tela da agenda: uma agenda por vez (DF3-2). O psicólogo vê a própria; a
// secretária, o administrador e quem tem acesso administrativo escolhem o
// psicólogo num seletor (DF3-9). A escolha, o período e a caixa de cancelados
// ficam só no estado da tela, nunca no endereço.

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import AddIcon from "@mui/icons-material/Add";

import { listarAgendamentos } from "../../api/agenda";
import { listarHorarios } from "../../api/configuracao";
import type { AgendamentoListado, HorarioAtendimento, Psicologo, Usuario } from "../../api/tipos";
import { listarPsicologos } from "../../api/usuarios";
import { useAuth } from "../../auth/ContextoAuth";
import { useMensagens } from "../../componentes/Mensagens";
import { agoraNoRelogio, doRelogio } from "../../utilitarios/relogio";
import type { Visao } from "./CalendarioAgenda";
import { CalendarioAgenda } from "./CalendarioAgenda";
import type { ModoFormulario } from "./DialogoAgendamento";
import { DialogoAgendamento } from "./DialogoAgendamento";
import { DialogoDetalheAgendamento } from "./DialogoDetalheAgendamento";
import { DialogoRemarcar } from "./DialogoRemarcar";
import { diasOcultos } from "./diasOcultos";
import type { Remarcacao, SoltarEvento } from "./eventos";
import { eventosVisiveis, faixaDeHoras, paraExpediente, remarcacaoDoArraste } from "./eventos";
import { LegendaStatus } from "./LegendaStatus";
import { gereQualquerAgenda, podeEscreverNaAgenda } from "./permissoesAgenda";
import type { ResultadoOperacao } from "./resultado";
import { AVISO_GOOGLE, comoErroApi, falhouNoGoogle } from "./resultado";

/**
 * Estado da navegação para abrir a agenda num dia, como pelo link do
 * atendimento no detalhe da cobrança (DF5-4). Lido uma vez e retirado do
 * histórico; nunca vai para o endereço.
 */
export interface EstadoAgenda {
  /** Data pura, como "2026-10-06". */
  data: string;
  psicologoId: string;
  /** Hora de relógio da clínica: abre o Novo agendamento nela (DF8-11). */
  novoInicio?: string;
}

export const AVISO_SEM_GRADE = "Este psicólogo não tem horários de atendimento cadastrados.";

interface Periodo {
  /** Hora de relógio da clínica. */
  de: string;
  ate: string;
}

export function TelaAgenda() {
  const { usuario } = useAuth();
  return usuario ? <Agenda usuario={usuario} /> : null;
}

function Agenda({ usuario }: { usuario: Usuario }) {
  const tema = useTheme();
  const estreita = useMediaQuery(tema.breakpoints.down("sm"));
  // Decidida ao abrir a tela: em tela estreita, começa no dia.
  const local = useLocation();
  const navegar = useNavigate();
  const [pedido] = useState(() => (local.state as EstadoAgenda | null) ?? null);
  // Pedida uma data, abre naquele dia; senão, em tela estreita, no dia.
  const [visaoInicial] = useState<Visao>(() => (pedido || estreita ? "timeGridDay" : "timeGridWeek"));
  const gere = gereQualquerAgenda(usuario);

  const [psicologos, setPsicologos] = useState<Psicologo[]>([]);
  const [psicologoId, setPsicologoId] = useState(() => {
    if (pedido && (gere || pedido.psicologoId === usuario.id)) {
      return pedido.psicologoId;
    }
    return usuario.perfil === "psicologo" ? usuario.id : "";
  });

  // O pedido sai do histórico assim que é lido.
  useEffect(() => {
    if (local.state) {
      navegar(local.pathname, { replace: true, state: null });
    }
  }, [local.state, local.pathname, navegar]);
  const [horarios, setHorarios] = useState<HorarioAtendimento[] | null>(null);
  const [periodo, setPeriodo] = useState<Periodo | null>(null);
  const [agendamentos, setAgendamentos] = useState<AgendamentoListado[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const [mostrarCancelados, setMostrarCancelados] = useState(false);
  // Sucesso vai para o Snackbar (DF4-5); o aviso, como o 409 do arraste, fica fixo.
  const [avisoFixo, setAvisoFixo] = useState<string | null>(null);
  const { sucesso } = useMensagens();
  const [avisoGoogle, setAvisoGoogle] = useState(false);
  // Vindo dos horários livres do assistente, o Novo agendamento já abre (DF8-11).
  const [formulario, setFormulario] = useState<ModoFormulario | null>(() =>
    pedido?.novoInicio && pedido.psicologoId === psicologoId
      ? { tipo: "criar", psicologoId, inicio: pedido.novoInicio }
      : null,
  );
  const [detalhe, setDetalhe] = useState<AgendamentoListado | null>(null);
  const [remarcacao, setRemarcacao] = useState<Remarcacao | null>(null);
  const agora = agoraNoRelogio();

  // Lista de psicólogos, só para quem escolhe a agenda (DF3-2 e DF3-9).
  useEffect(() => {
    if (!gere) {
      return;
    }
    const controle = new AbortController();
    listarPsicologos(controle.signal)
      .then((lista) => {
        setPsicologos(lista);
        setPsicologoId((atual) => atual || lista[0]?.id || "");
      })
      .catch((falha) => {
        if (!controle.signal.aborted) {
          setErro(comoErroApi(falha).detalhe);
        }
      });
    return () => controle.abort();
  }, [gere]);

  // Grade do psicólogo: expediente e faixa de horas do calendário.
  useEffect(() => {
    if (!psicologoId) {
      return;
    }
    const controle = new AbortController();
    setHorarios(null);
    listarHorarios(psicologoId, controle.signal)
      .then(setHorarios)
      .catch((falha) => {
        if (!controle.signal.aborted) {
          setHorarios([]);
          setErro(comoErroApi(falha).detalhe);
        }
      });
    return () => controle.abort();
  }, [psicologoId]);

  // Agendamentos do período visível. Cancela a busca anterior ao mudar de
  // período ou de psicólogo.
  useEffect(() => {
    if (!psicologoId || !periodo) {
      return;
    }
    const controle = new AbortController();
    setCarregando(true);
    listarAgendamentos({ psicologo_id: psicologoId, de: doRelogio(periodo.de), ate: doRelogio(periodo.ate) }, controle.signal)
      .then((lista) => {
        setAgendamentos(lista);
        setErro(null);
        setCarregando(false);
      })
      .catch((falha) => {
        if (controle.signal.aborted) {
          return;
        }
        setAgendamentos([]);
        setErro(comoErroApi(falha).detalhe);
        setCarregando(false);
      });
    return () => controle.abort();
  }, [psicologoId, periodo, versao]);

  const eventos = eventosVisiveis(agendamentos, mostrarCancelados, usuario, agora);
  // Dias sem grade ficam ocultos, a não ser que tenham agendamento à vista (DF3.1-2).
  const ocultos = diasOcultos(horarios ?? [], eventos.map((evento) => evento.extendedProps.agendamento));
  const grade = horarios ?? [];
  const escreve = Boolean(psicologoId) && podeEscreverNaAgenda(usuario, psicologoId);

  function nomeDoPsicologo(id: string): string {
    return psicologos.find((psicologo) => psicologo.id === id)?.nome ?? (id === usuario.id ? usuario.nome : "");
  }

  function concluir(resultado: ResultadoOperacao) {
    setFormulario(null);
    setDetalhe(null);
    setRemarcacao(null);
    if (resultado.severidade === "warning") {
      setAvisoFixo(resultado.mensagem);
    } else {
      setAvisoFixo(null);
      sucesso(resultado.mensagem);
    }
    setAvisoGoogle(falhouNoGoogle(resultado.google));
    // Depois de qualquer operação, o período é lido de novo.
    setVersao((atual) => atual + 1);
  }

  function mudarPeriodo(de: string, ate: string) {
    setPeriodo((atual) => (atual?.de === de && atual.ate === ate ? atual : { de, ate }));
  }

  function soltar(info: SoltarEvento) {
    const nova = remarcacaoDoArraste(info);
    if (nova) {
      setRemarcacao(nova);
    } else {
      info.revert();
    }
  }

  return (
    <Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2, mb: 2 }}>
        <Typography variant="h4" component="h1" sx={{ flexGrow: 1 }}>
          Agenda
        </Typography>
        {escreve && (
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setFormulario({ tipo: "criar", psicologoId })}
          >
            Novo agendamento
          </Button>
        )}
      </Box>

      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 2, alignItems: { sm: "center" } }}>
        {gere && (
          <TextField
            id="agenda-psicologo"
            label="Psicólogo"
            select
            value={psicologos.some((p) => p.id === psicologoId) ? psicologoId : ""}
            onChange={(evento) => setPsicologoId(evento.target.value)}
            sx={{ minWidth: 260 }}
          >
            {psicologos.map((psicologo) => (
              <MenuItem key={psicologo.id} value={psicologo.id}>
                {psicologo.nome}
              </MenuItem>
            ))}
          </TextField>
        )}
        <FormControlLabel
          control={<Checkbox checked={mostrarCancelados} onChange={(evento) => setMostrarCancelados(evento.target.checked)} />}
          label="Mostrar cancelados"
        />
        {carregando && <CircularProgress size={24} aria-label="Carregando agendamentos" />}
      </Stack>

      <Stack spacing={2} sx={{ mb: 2 }}>
        {avisoFixo && (
          <Alert severity="warning" onClose={() => setAvisoFixo(null)}>
            {avisoFixo}
          </Alert>
        )}
        {avisoGoogle && (
          <Alert severity="warning" onClose={() => setAvisoGoogle(false)}>
            {AVISO_GOOGLE}
          </Alert>
        )}
        {erro && <Alert severity="error">{erro}</Alert>}
        {gere && psicologos.length === 0 && !erro && !carregando && psicologoId === "" && (
          <Alert severity="info">Nenhum psicólogo ativo cadastrado.</Alert>
        )}
        {horarios !== null && horarios.length === 0 && <Alert severity="info">{AVISO_SEM_GRADE}</Alert>}
      </Stack>

      {psicologoId && (
        <CalendarioAgenda
          eventos={eventos}
          expediente={paraExpediente(grade)}
          faixa={faixaDeHoras(grade)}
          ocultos={ocultos}
          legenda={<LegendaStatus mostrarCancelados={mostrarCancelados} />}
          visaoInicial={visaoInicial}
          dataInicial={pedido?.data}
          agora={agora}
          aoMudarPeriodo={mudarPeriodo}
          aoSelecionar={(inicio) => {
            if (escreve) {
              setFormulario({ tipo: "criar", psicologoId, inicio });
            }
          }}
          aoClicarEvento={({ agendamento }) => setDetalhe(agendamento)}
          aoSoltarEvento={soltar}
        />
      )}

      {formulario && (
        <DialogoAgendamento
          modo={formulario}
          usuario={usuario}
          psicologos={psicologos}
          aoConcluir={concluir}
          aoFechar={() => setFormulario(null)}
        />
      )}
      {detalhe && !formulario && (
        <DialogoDetalheAgendamento
          agendamento={detalhe}
          usuario={usuario}
          nomeDoPsicologo={nomeDoPsicologo(detalhe.psicologo_id)}
          agora={agora}
          aoEditar={() => {
            setFormulario({ tipo: "editar", agendamento: detalhe });
            setDetalhe(null);
          }}
          aoConcluir={concluir}
          aoFechar={() => setDetalhe(null)}
        />
      )}
      {remarcacao && (
        <DialogoRemarcar remarcacao={remarcacao} aoConcluir={concluir} aoFechar={() => setRemarcacao(null)} />
      )}
    </Box>
  );
}
