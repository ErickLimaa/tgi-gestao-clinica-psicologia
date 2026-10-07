// O FullCalendar da agenda, sem regra de negócio: recebe os eventos prontos e
// devolve à tela o período, a seleção, o clique e o arraste.
//
// Roda com timeZone "UTC" e recebe a hora de relógio da clínica (DF3-1). Por
// isso o "agora" também vem em hora de relógio, para o indicador e o passado
// ficarem no horário da clínica em qualquer computador.
//
// O visual segue a DF3.1-1: cabeçalho próprio, linhas de 44 px por meia hora,
// cartão claro com a faixa na cor do status e o dia de hoje em verde-claro.

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import FullCalendar from "@fullcalendar/react";
import type { DayHeaderContentArg, EventContentArg } from "@fullcalendar/core";
import ptBrLocale from "@fullcalendar/core/locales/pt-br";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import timeGridPlugin from "@fullcalendar/timegrid";
import { Box, Tooltip, Typography } from "@mui/material";
import PersonIcon from "@mui/icons-material/Person";
import VideocamIcon from "@mui/icons-material/Videocam";

import { dataDoRelogio, formatarRelogio, paraRelogio, relogioDaData } from "../../utilitarios/relogio";
import { CabecalhoAgenda } from "./CabecalhoAgenda";
import type { BlocoDeExpediente, DadosDoEvento, EventoDoCalendario, FaixaDeHoras, SoltarEvento } from "./eventos";
import { nomePrincipal, selecaoPermitida } from "./eventos";
import { CORES_SITUACAO, FUNDO_HOJE, ROTULO_MODALIDADE, ROTULO_SITUACAO, situacaoDe, TEXTO_CARTAO } from "./status";
import type { TipoDeVisao } from "./titulo";
import { cabecalhoDaColuna, tituloDoPeriodo } from "./titulo";

export type Visao = TipoDeVisao;

interface Props {
  eventos: EventoDoCalendario[];
  expediente: BlocoDeExpediente[];
  faixa: FaixaDeHoras;
  /** Dias da semana escondidos, 0 = domingo (DF3.1-2). */
  ocultos: number[];
  visaoInicial: Visao;
  /** Data pura em que a agenda abre, como "2026-10-06" (DF5-4). Sem ela, hoje. */
  dataInicial?: string;
  /** Hora de relógio da clínica. */
  agora: string;
  /** Entre o cabeçalho e a grade, como a legenda. */
  legenda?: ReactNode;
  aoMudarPeriodo: (de: string, ate: string) => void;
  aoSelecionar: (inicio: string) => void;
  aoClicarEvento: (dados: DadosDoEvento) => void;
  aoSoltarEvento: (info: SoltarEvento) => void;
}

interface Periodo {
  tipo: Visao;
  /** Datas puras do período da visão, [inicio, fim). */
  inicio: string;
  fim: string;
}

const HORA_24 = { hour: "2-digit", minute: "2-digit", hour12: false } as const;
const MINUTOS_PARA_TERCEIRA_LINHA = 60;

function hora(relogio: string): string {
  return relogio.slice(11, 16);
}

function minutosEntre(inicio: string, fim: string): number {
  return (Date.parse(`${fim}Z`) - Date.parse(`${inicio}Z`)) / 60_000;
}

/** Balão do evento (DF4-5, item 3): nome completo, horário, modalidade e status. */
function TextoDoBalao({ dados }: { dados: DadosDoEvento }) {
  const { agendamento } = dados;
  const inicio = paraRelogio(agendamento.inicio);
  const fim = paraRelogio(agendamento.fim);
  return (
    <Box sx={{ py: 0.5 }}>
      <Typography component="div" sx={{ fontSize: "0.875rem", fontWeight: 700 }}>
        {nomePrincipal(agendamento)}
      </Typography>
      {agendamento.paciente_nome_social && (
        <Typography component="div" sx={{ fontSize: "0.8125rem" }}>
          {agendamento.paciente_nome_completo}
        </Typography>
      )}
      <Typography component="div" sx={{ fontSize: "0.8125rem" }}>
        {formatarRelogio(inicio)} às {hora(fim)}
      </Typography>
      <Typography component="div" sx={{ fontSize: "0.8125rem" }}>
        {ROTULO_MODALIDADE[agendamento.modalidade]} · {ROTULO_SITUACAO[situacaoDe(agendamento)]}
      </Typography>
    </Box>
  );
}

function ConteudoEvento({ arg }: { arg: EventContentArg }) {
  const dados = arg.event.extendedProps as DadosDoEvento;
  const { agendamento } = dados;
  const situacao = situacaoDe(agendamento);
  const cores = CORES_SITUACAO[situacao];
  const noMes = arg.view.type === "dayGridMonth";
  const inicio = paraRelogio(agendamento.inicio);
  const fim = paraRelogio(agendamento.fim);
  const comStatus = !noMes && minutosEntre(inicio, fim) >= MINUTOS_PARA_TERCEIRA_LINHA;
  const Icone = agendamento.modalidade === "online" ? VideocamIcon : PersonIcon;
  const conteudo = useRef<HTMLDivElement>(null);
  const [balaoAberto, setBalaoAberto] = useState(false);

  // O balão abre pelo mouse e pelo foco do teclado no evento inteiro, que é o
  // elemento focável do FullCalendar (o <a> em volta deste conteúdo).
  useEffect(() => {
    const evento = conteudo.current?.closest<HTMLElement>(".fc-event");
    if (!evento) {
      return;
    }
    const abrir = () => setBalaoAberto(true);
    const fechar = () => setBalaoAberto(false);
    const fecharNoEsc = (tecla: KeyboardEvent) => tecla.key === "Escape" && fechar();
    evento.addEventListener("mouseenter", abrir);
    evento.addEventListener("mouseleave", fechar);
    evento.addEventListener("focus", abrir);
    evento.addEventListener("blur", fechar);
    evento.addEventListener("keydown", fecharNoEsc);
    return () => {
      evento.removeEventListener("mouseenter", abrir);
      evento.removeEventListener("mouseleave", fechar);
      evento.removeEventListener("focus", abrir);
      evento.removeEventListener("blur", fechar);
      evento.removeEventListener("keydown", fecharNoEsc);
    };
  }, []);

  return (
    <Tooltip open={balaoAberto} title={<TextoDoBalao dados={dados} />} placement="top" arrow disableInteractive>
      <Box
        ref={conteudo}
        sx={{ position: "relative", height: "100%", overflow: "hidden", pl: "10px", pr: 0.5, py: 0.25, color: TEXTO_CARTAO }}
      >
        {!cores.tracejado && (
          <Box aria-hidden sx={{ position: "absolute", left: 0, top: 0, bottom: 0, width: "4px", bgcolor: cores.fundo }} />
        )}
        {/* Texto maior que na F3.1 (DF4-5, item 2), sem perder o atendimento de 30 minutos. */}
        <Typography component="div" noWrap sx={{ fontSize: "0.875rem", fontWeight: 700, lineHeight: 1.25 }}>
          {nomePrincipal(agendamento)}
        </Typography>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, fontSize: "0.8125rem", lineHeight: 1.25 }}>
          <Icone aria-hidden sx={{ fontSize: "0.95rem" }} />
          <span>
            {hora(inicio)} – {hora(fim)}
          </span>
        </Box>
        {comStatus && (
          <Typography component="div" noWrap sx={{ fontSize: "0.75rem", lineHeight: 1.25, mt: 0.25 }}>
            {ROTULO_SITUACAO[situacao]}
          </Typography>
        )}
      </Box>
    </Tooltip>
  );
}

/** "seg" em cima e o número embaixo; o de hoje num círculo da cor primary. */
function CabecalhoDaColuna({ arg }: { arg: DayHeaderContentArg }) {
  const { semana, numero } = cabecalhoDaColuna(arg.date);
  if (arg.view.type === "dayGridMonth") {
    return <Typography variant="body2" color="text.secondary">{semana}</Typography>;
  }
  return (
    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", py: 0.5 }}>
      <Typography variant="body2" color="text.secondary">
        {semana}
      </Typography>
      <Box
        sx={{
          width: 36,
          height: 36,
          borderRadius: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: "1.25rem",
          bgcolor: arg.isToday ? "primary.main" : "transparent",
          color: arg.isToday ? "primary.contrastText" : "text.primary",
        }}
      >
        {numero}
      </Box>
    </Box>
  );
}

export function CalendarioAgenda({
  eventos,
  expediente,
  faixa,
  ocultos,
  visaoInicial,
  dataInicial,
  agora,
  legenda,
  aoMudarPeriodo,
  aoSelecionar,
  aoClicarEvento,
  aoSoltarEvento,
}: Props) {
  const calendario = useRef<FullCalendar>(null);
  const [periodo, setPeriodo] = useState<Periodo | null>(null);
  const temGrade = expediente.length > 0;
  const api = () => calendario.current?.getApi();

  return (
    <Box>
      <CabecalhoAgenda
        titulo={periodo ? tituloDoPeriodo(periodo.tipo, periodo.inicio, periodo.fim, ocultos) : ""}
        tipo={periodo?.tipo ?? visaoInicial}
        aoAnterior={() => api()?.prev()}
        aoProximo={() => api()?.next()}
        aoHoje={() => api()?.today()}
        aoMudarVisao={(tipo) => api()?.changeView(tipo)}
      />
      {legenda}
      <Box
        sx={{
          border: 1,
          borderColor: "divider",
          borderRadius: 2,
          overflow: "hidden",
          "& .fc": { "--fc-border-color": "#E3E7EA", "--fc-today-bg-color": FUNDO_HOJE },
          "& .fc-scrollgrid": { border: "none" },
          "& .fc-col-header-cell": { bgcolor: "#F6F8F9", fontWeight: 400 },
          "& .fc-col-header-cell-cushion": { color: "text.primary", textDecoration: "none" },
          // Linhas mais altas: 44 px por meia hora, para 30 minutos caberem em duas linhas.
          "& .fc-timegrid-slot": { height: "44px" },
          "& .fc-timegrid-slot-minor": { borderTopStyle: "dashed" },
          "& .fc-timegrid-slot-label-cushion": { fontSize: "0.75rem", color: "text.secondary" },
          "& .fc-day-today": { backgroundColor: `${FUNDO_HOJE} !important` },
          "& .fc-event": { cursor: "pointer", borderRadius: "6px", boxShadow: "none" },
          "& .fc-event-main": { padding: 0 },
          // Cancelados: sem fundo e com borda tracejada (DF3-10)
          "& .evento-cancelado": { borderStyle: "dashed !important", borderWidth: "1px !important" },
        }}
      >
        <FullCalendar
          ref={calendario}
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          locale={ptBrLocale}
          timeZone="UTC"
          now={() => dataDoRelogio(agora)}
          initialView={visaoInicial}
          initialDate={dataInicial}
          headerToolbar={false}
          firstDay={1}
          hiddenDays={ocultos}
          allDaySlot={false}
          slotDuration="00:30:00"
          slotMinTime={faixa.slotMinTime}
          slotMaxTime={faixa.slotMaxTime}
          slotLabelFormat={HORA_24}
          eventTimeFormat={HORA_24}
          eventDisplay="block"
          nowIndicator
          height="auto"
          events={eventos}
          businessHours={temGrade ? expediente : false}
          // Ajuda, e não regra: fora da grade e no passado o calendário não deixa
          // selecionar nem soltar. Quem recusa de fato é o backend.
          selectable
          selectConstraint={temGrade ? "businessHours" : undefined}
          eventConstraint={temGrade ? "businessHours" : undefined}
          selectAllow={(info) => selecaoPermitida(relogioDaData(info.start), info.allDay, agora)}
          eventAllow={(info) => relogioDaData(info.start) > agora}
          select={(info) => {
            info.view.calendar.unselect();
            if (info.view.type === "dayGridMonth") {
              // No mês, o clique num dia abre o dia, para escolher o horário.
              info.view.calendar.changeView("timeGridDay", info.start);
              return;
            }
            aoSelecionar(relogioDaData(info.start));
          }}
          eventClick={(info) => aoClicarEvento(info.event.extendedProps as DadosDoEvento)}
          eventDrop={(info) => aoSoltarEvento(info)}
          datesSet={(info) => {
            const { view } = info;
            const inicioDaVisao = relogioDaData(view.currentStart);
            const fimDaVisao = relogioDaData(view.currentEnd);
            setPeriodo({ tipo: view.type as Visao, inicio: inicioDaVisao.slice(0, 10), fim: fimDaVisao.slice(0, 10) });
            // Busca o período inteiro, e não só os dias visíveis: com dias
            // ocultos nas pontas, o FullCalendar encurta o período ativo, e um
            // agendamento num dia oculto precisa ser achado para o dia aparecer
            // (DF3.1-2). No mês, entram também os dias dos meses vizinhos.
            const ativoInicio = relogioDaData(view.activeStart);
            const ativoFim = relogioDaData(view.activeEnd);
            aoMudarPeriodo(
              ativoInicio < inicioDaVisao ? ativoInicio : inicioDaVisao,
              ativoFim > fimDaVisao ? ativoFim : fimDaVisao,
            );
          }}
          dayHeaderContent={(arg) => <CabecalhoDaColuna arg={arg} />}
          eventContent={(arg) => <ConteudoEvento arg={arg} />}
          eventDidMount={(arg) => {
            const { rotuloAcessivel } = arg.event.extendedProps as DadosDoEvento;
            arg.el.setAttribute("aria-label", rotuloAcessivel);
            arg.el.setAttribute("role", "button");
          }}
        />
      </Box>
    </Box>
  );
}
