// Escolha de data e depois de horário livre (DF3.1-3). À esquerda, o
// calendário do mês, com dias passados e sem grade desativados; à direita, os
// inícios em :00 e :30 em que a sessão inteira cabe num intervalo livre, por
// turno. "alterar" muda o fim (e a duração em uso); "Outro horário" aceita um
// início exato, fora dos botões. Tudo em hora de relógio da clínica (DF3-1).
// O backend continua conferindo grade e sobreposição.

import { useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress, Link, Stack, Typography } from "@mui/material";
import { DateCalendar } from "@mui/x-date-pickers/DateCalendar";
import { TimeField } from "@mui/x-date-pickers/TimeField";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";

import { listarHorariosLivres } from "../../api/agenda";
import type { HorarioAtendimento } from "../../api/tipos";
import { hojeNaClinica } from "../../utilitarios/datas";
import { somarMinutos } from "../../utilitarios/relogio";
import type { Intervalo } from "./horariosOferecidos";
import {
  blocosDoDia,
  comIntervaloProprio,
  diaDesativado,
  iniciosPossiveis,
  intervalosDoRelogio,
  PASSO_MINUTOS,
  porTurno,
} from "./horariosOferecidos";
import { comoErroApi } from "./resultado";

export const SEM_HORARIO_LIVRE = "Nenhum horário livre neste dia.";

interface Props {
  psicologoId: string;
  /** Grade do psicólogo; null enquanto carrega. */
  horarios: HorarioAtendimento[] | null;
  /** Data pura, como "2026-10-08". */
  data: string | null;
  aoMudarData: (data: string) => void;
  /** Hora de relógio do início. */
  inicio: string | null;
  aoMudarInicio: (inicio: string | null) => void;
  /** Duração em uso, em minutos; null sem configuração de atendimento. */
  duracao: number | null;
  aoMudarDuracao: (minutos: number) => void;
  /** Na edição, o intervalo atual do agendamento, que volta para os livres. */
  proprio?: Intervalo | null;
  erroData?: string;
  erroInicio?: string;
  erroFim?: string;
}

/** A hora de relógio é usada como UTC no TimeField, para os números não mudarem com o fuso do computador. */
function paraCampo(relogio: string | null): Dayjs | null {
  return relogio ? dayjs.utc(relogio) : null;
}

/** "14:30" vira 870. */
function minutosDoDia(hora: string): number {
  const [h, m] = hora.split(":").map(Number);
  return h * 60 + m;
}

function Rotulo({ children }: { children: string }) {
  return (
    <Typography variant="overline" component="h3" color="text.secondary" sx={{ display: "block", lineHeight: 2 }}>
      {children}
    </Typography>
  );
}

function BotoesDoTurno({ titulo, inicios, marcado, aoEscolher }: {
  titulo: string;
  inicios: string[];
  marcado: string | null;
  aoEscolher: (inicio: string) => void;
}) {
  if (inicios.length === 0) {
    return null;
  }
  return (
    <Box role="group" aria-label={titulo}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>
        {titulo}
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
        {inicios.map((inicio) => {
          const escolhido = inicio === marcado;
          return (
            <Button
              key={inicio}
              variant={escolhido ? "contained" : "outlined"}
              aria-pressed={escolhido}
              onClick={() => aoEscolher(inicio)}
              sx={{ borderRadius: 999, minWidth: 84, ...(escolhido ? {} : { borderColor: "#B7DDD8" }) }}
            >
              {inicio.slice(11, 16)}
            </Button>
          );
        })}
      </Box>
    </Box>
  );
}

export function EscolhaDeHorario({
  psicologoId,
  horarios,
  data,
  aoMudarData,
  inicio,
  aoMudarInicio,
  duracao,
  aoMudarDuracao,
  proprio,
  erroData,
  erroInicio,
  erroFim,
}: Props) {
  const [livres, setLivres] = useState<{ chave: string; intervalos: Intervalo[] } | null>(null);
  const [erroLivres, setErroLivres] = useState<string | null>(null);
  const [outroEscolhido, setOutroEscolhido] = useState(false);
  const [alterandoFim, setAlterandoFim] = useState(false);
  const hoje = hojeNaClinica();
  const grade = horarios ?? [];
  const chave = `${psicologoId}|${data}`;

  useEffect(() => {
    if (!psicologoId || !data) {
      return;
    }
    const controle = new AbortController();
    setErroLivres(null);
    listarHorariosLivres(psicologoId, data, controle.signal)
      .then((lista) => setLivres({ chave: `${psicologoId}|${data}`, intervalos: intervalosDoRelogio(lista) }))
      .catch((falha) => {
        if (!controle.signal.aborted) {
          setErroLivres(comoErroApi(falha).detalhe);
        }
      });
    return () => controle.abort();
  }, [psicologoId, data]);

  const carregados = livres?.chave === chave ? livres.intervalos : null;
  const intervalos =
    carregados && proprio && data ? comIntervaloProprio(carregados, proprio, blocosDoDia(grade, data)) : carregados;
  const duracaoDaLista = duracao ?? PASSO_MINUTOS;
  const inicios = intervalos ? iniciosPossiveis(intervalos, duracaoDaLista) : [];
  const turnos = porTurno(inicios);
  // Um início fora da lista (clique no calendário, duração alterada ou edição)
  // aparece em "Outro horário", para a pessoa ver que saiu dos botões.
  const emOutro = outroEscolhido || (inicio !== null && intervalos !== null && !inicios.includes(inicio));
  const fim = inicio && duracao ? somarMinutos(inicio, duracao) : null;

  function escolherBotao(novo: string) {
    setOutroEscolhido(false);
    aoMudarInicio(novo);
  }

  function mudarOutroInicio(valor: Dayjs | null) {
    if (data && valor && valor.isValid()) {
      aoMudarInicio(`${data}T${valor.format("HH:mm")}:00`);
    }
  }

  // O fim digitado define a duração em uso, e a lista é recalculada com ela.
  function mudarFim(valor: Dayjs | null) {
    if (inicio && valor && valor.isValid()) {
      const minutos = minutosDoDia(valor.format("HH:mm")) - minutosDoDia(inicio.slice(11, 16));
      if (minutos > 0) {
        aoMudarDuracao(minutos);
      }
    }
  }

  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(300px, 340px) 1fr" }, gap: 3 }}>
      <Box>
        <Rotulo>Data</Rotulo>
        <Box sx={{ border: 1, borderColor: erroData ? "error.main" : "divider", borderRadius: 2 }}>
          <DateCalendar
            value={data ? dayjs(data) : null}
            onChange={(novo: Dayjs | null) => {
              if (novo && novo.isValid()) {
                setOutroEscolhido(false);
                aoMudarData(novo.format("YYYY-MM-DD"));
              }
            }}
            shouldDisableDate={(dia) => diaDesativado(dia.format("YYYY-MM-DD"), hoje, grade)}
            slotProps={{
              // Dias sem grade aparecem riscados, além de desativados.
              day: (estado) => {
                const semGrade = !grade.some((h) => h.dia_semana === (estado.day.day() || 7));
                return { sx: semGrade ? { textDecoration: "line-through" } : {} };
              },
            }}
            sx={{ width: "100%", maxWidth: 340 }}
          />
        </Box>
        {erroData && (
          <Typography variant="caption" color="error" sx={{ display: "block", mt: 0.5 }}>
            {erroData}
          </Typography>
        )}
        {horarios !== null && horarios.length === 0 && (
          <Alert severity="info" sx={{ mt: 1 }}>
            Este psicólogo não tem horários de atendimento cadastrados.
          </Alert>
        )}
      </Box>

      <Box>
        <Rotulo>Horário</Rotulo>
        {!data ? (
          <Typography color="text.secondary">Escolha uma data no calendário.</Typography>
        ) : (
          <Stack spacing={1.5}>
            <Typography variant="subtitle1" component="p" sx={{ fontWeight: 500 }}>
              Horários livres em {dayjs.utc(data).locale("pt-br").format("dddd, D [de] MMMM")}
            </Typography>
            {erroLivres && <Alert severity="error">{erroLivres}</Alert>}
            {intervalos === null && !erroLivres && <CircularProgress size={24} aria-label="Carregando horários livres" />}
            {intervalos !== null && inicios.length === 0 && <Typography color="text.secondary">{SEM_HORARIO_LIVRE}</Typography>}
            <BotoesDoTurno titulo="Manhã" inicios={turnos.manha} marcado={emOutro ? null : inicio} aoEscolher={escolherBotao} />
            <BotoesDoTurno titulo="Tarde" inicios={turnos.tarde} marcado={emOutro ? null : inicio} aoEscolher={escolherBotao} />
            <BotoesDoTurno titulo="Noite" inicios={turnos.noite} marcado={emOutro ? null : inicio} aoEscolher={escolherBotao} />

            {erroInicio && (
              <Typography variant="body2" color="error" role="alert">
                {erroInicio}
              </Typography>
            )}

            <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 2 }}>
              {fim ? (
                <Typography>
                  Termina às <strong>{fim.slice(11, 16)}</strong> ({duracao} min)
                </Typography>
              ) : (
                duracao === null && <Typography>Sem duração configurada: informe o fim.</Typography>
              )}
              {inicio && (
                <Link component="button" type="button" onClick={() => setAlterandoFim((atual) => !atual)}>
                  Alterar
                </Link>
              )}
              <Link component="button" type="button" onClick={() => setOutroEscolhido(true)}>
                Outro horário
              </Link>
            </Box>

            {emOutro && (
              <TimeField
                label="Início"
                value={paraCampo(inicio)}
                onChange={mudarOutroInicio}
                timezone="UTC"
                ampm={false}
                slotProps={{
                  textField: {
                    id: "agendamento-outro-inicio",
                    name: "agendamento-outro-inicio",
                    size: "small",
                    sx: { maxWidth: 180 },
                  },
                }}
              />
            )}
            {inicio && (alterandoFim || duracao === null) && (
              <TimeField
                label="Fim"
                value={paraCampo(fim)}
                onChange={mudarFim}
                timezone="UTC"
                ampm={false}
                slotProps={{
                  textField: {
                    id: "agendamento-fim",
                    name: "agendamento-fim",
                    size: "small",
                    error: Boolean(erroFim),
                    helperText: erroFim,
                    sx: { maxWidth: 180 },
                  },
                }}
              />
            )}
            {erroFim && !alterandoFim && (
              <Typography variant="body2" color="error">
                {erroFim}
              </Typography>
            )}

            <Typography variant="body2" color="text.secondary">
              Mostra só os horários dentro da grade, ainda não passados e em que a sessão inteira cabe sem conflito.
            </Typography>
          </Stack>
        )}
      </Box>
    </Box>
  );
}
