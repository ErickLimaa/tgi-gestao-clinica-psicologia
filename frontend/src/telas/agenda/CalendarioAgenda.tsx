// O FullCalendar da agenda, sem regra de negócio: recebe os eventos prontos e
// devolve à tela o período visível, a seleção, o clique e o arraste.
//
// Roda com timeZone "UTC" e recebe a hora de relógio da clínica (DF3-1). Por
// isso o "agora" também vem em hora de relógio, para o indicador e o passado
// ficarem no horário da clínica em qualquer computador.

import FullCalendar from "@fullcalendar/react";
import type { EventContentArg } from "@fullcalendar/core";
import ptBrLocale from "@fullcalendar/core/locales/pt-br";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import timeGridPlugin from "@fullcalendar/timegrid";
import { Box, Typography } from "@mui/material";
import PlaceIcon from "@mui/icons-material/Place";
import VideocamIcon from "@mui/icons-material/Videocam";

import { dataDoRelogio, relogioDaData } from "../../utilitarios/relogio";
import type { BlocoDeExpediente, DadosDoEvento, EventoDoCalendario, FaixaDeHoras, SoltarEvento } from "./eventos";
import { nomePrincipal, selecaoPermitida } from "./eventos";

export type Visao = "timeGridDay" | "timeGridWeek" | "dayGridMonth";

interface Props {
  eventos: EventoDoCalendario[];
  expediente: BlocoDeExpediente[];
  faixa: FaixaDeHoras;
  visaoInicial: Visao;
  /** Hora de relógio da clínica. */
  agora: string;
  aoMudarPeriodo: (de: string, ate: string) => void;
  aoSelecionar: (inicio: string) => void;
  aoClicarEvento: (dados: DadosDoEvento) => void;
  aoSoltarEvento: (info: SoltarEvento) => void;
}

const HORA_24 = { hour: "2-digit", minute: "2-digit", hour12: false } as const;

function ConteudoEvento({ arg }: { arg: EventContentArg }) {
  const { agendamento } = arg.event.extendedProps as DadosDoEvento;
  const noMes = arg.view.type === "dayGridMonth";
  const Icone = agendamento.modalidade === "online" ? VideocamIcon : PlaceIcon;
  return (
    <Box sx={{ overflow: "hidden", px: 0.5, lineHeight: 1.25, width: "100%" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, fontSize: "0.75rem" }}>
        <Icone aria-hidden sx={{ fontSize: "0.9rem" }} />
        <span>{arg.timeText}</span>
      </Box>
      <Typography component="div" sx={{ fontSize: "0.8rem", fontWeight: 600 }} noWrap>
        {nomePrincipal(agendamento)}
      </Typography>
      {!noMes && agendamento.paciente_nome_social && (
        <Typography component="div" sx={{ fontSize: "0.7rem", opacity: 0.9 }} noWrap>
          {agendamento.paciente_nome_completo}
        </Typography>
      )}
    </Box>
  );
}

export function CalendarioAgenda({
  eventos,
  expediente,
  faixa,
  visaoInicial,
  agora,
  aoMudarPeriodo,
  aoSelecionar,
  aoClicarEvento,
  aoSoltarEvento,
}: Props) {
  const temGrade = expediente.length > 0;

  return (
    <Box
      sx={{
        // Cancelados: borda tracejada, sem preenchimento (DF3-10)
        "& .evento-cancelado": { borderStyle: "dashed !important", borderWidth: "2px !important" },
        "& .fc-event": { cursor: "pointer" },
        "& .fc-toolbar-title": { fontSize: { xs: "1.1rem", sm: "1.5rem" }, textTransform: "capitalize" },
        "& .fc-toolbar": { flexWrap: "wrap", gap: 1 },
      }}
    >
      <FullCalendar
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
        locale={ptBrLocale}
        timeZone="UTC"
        now={() => dataDoRelogio(agora)}
        initialView={visaoInicial}
        headerToolbar={{ left: "prev,next today", center: "title", right: "timeGridDay,timeGridWeek,dayGridMonth" }}
        firstDay={1}
        allDaySlot={false}
        slotMinTime={faixa.slotMinTime}
        slotMaxTime={faixa.slotMaxTime}
        slotLabelFormat={HORA_24}
        eventTimeFormat={HORA_24}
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
        datesSet={(info) => aoMudarPeriodo(relogioDaData(info.start), relogioDaData(info.end))}
        eventContent={(arg) => <ConteudoEvento arg={arg} />}
        eventDidMount={(arg) => {
          const { rotuloAcessivel } = arg.event.extendedProps as DadosDoEvento;
          arg.el.setAttribute("aria-label", rotuloAcessivel);
          arg.el.setAttribute("role", "button");
        }}
      />
    </Box>
  );
}
