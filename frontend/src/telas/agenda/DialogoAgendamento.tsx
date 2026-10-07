// Criar e editar agendamento, em diálogo. A data e o horário são escolhidos
// em duas etapas (DF3.1-3): o dia no calendário do mês e o início entre os
// horários livres. Tudo em hora de relógio da clínica, enviado à API com o
// deslocamento (DF3-1). A tela só ajuda: grade, sobreposição, passado e
// permissões são do backend.

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Grid,
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import type { Dayjs } from "dayjs";

import { alterarAgendamento, criarAgendamento, criarSerie, obterAgendamento } from "../../api/agenda";
import type { ErroApi } from "../../api/cliente";
import { listarHorarios, obterConfiguracao } from "../../api/configuracao";
import { errosPorCampo } from "../../api/errosDeCampo";
import type { ErrosPorCampo } from "../../api/errosDeCampo";
import { obterPaciente } from "../../api/pacientes";
import type {
  Agendamento,
  AgendamentoListado,
  Frequencia,
  HorarioAtendimento,
  Modalidade,
  OcorrenciaRecusada,
  Psicologo,
  Usuario,
} from "../../api/tipos";
import { CampoBuscaPaciente } from "../../componentes/CampoBuscaPaciente";
import type { PacienteEscolhido } from "../../componentes/CampoBuscaPaciente";
import { dataParaApi, formatarDataHora } from "../../utilitarios/datas";
import { doRelogio, paraRelogio, somarMinutos } from "../../utilitarios/relogio";
import { EscolhaDeHorario } from "./EscolhaDeHorario";
import type { Intervalo } from "./horariosOferecidos";
import { gereQualquerAgenda } from "./permissoesAgenda";
import { contarOcorrencias } from "./recorrencia";
import type { ResultadoOperacao } from "./resultado";
import { comoErroApi, MENSAGEM_ALTERADO_POR_OUTRO } from "./resultado";

export type ModoFormulario =
  | { tipo: "criar"; psicologoId: string; inicio?: string }
  | { tipo: "editar"; agendamento: AgendamentoListado };

interface Props {
  modo: ModoFormulario;
  usuario: Usuario;
  psicologos: Psicologo[];
  aoConcluir: (resultado: ResultadoOperacao) => void;
  aoFechar: () => void;
}

interface Form {
  paciente: PacienteEscolhido | null;
  psicologoId: string;
  /** Data pura, como "2026-10-08". */
  data: string | null;
  /** Hora de relógio da clínica, como "2026-10-08T14:00:00". */
  inicio: string | null;
  /** Duração em uso, em minutos; null sem configuração (DF3.1-3). */
  duracao: number | null;
  modalidade: Modalidade | "";
  repetir: boolean;
  frequencia: Frequencia;
  dataFinal: Dayjs | null;
}

function minutosEntre(inicio: string, fim: string): number {
  return (Date.parse(`${fim}Z`) - Date.parse(`${inicio}Z`)) / 60_000;
}

/** O intervalo atual do agendamento, em hora de relógio. */
function intervaloDe(agendamento: Agendamento): Intervalo {
  return { inicio: paraRelogio(agendamento.inicio), fim: paraRelogio(agendamento.fim) };
}

function formDoAgendamento(agendamento: Agendamento, paciente: PacienteEscolhido): Form {
  const { inicio, fim } = intervaloDe(agendamento);
  return {
    paciente,
    psicologoId: agendamento.psicologo_id,
    data: inicio.slice(0, 10),
    inicio,
    duracao: minutosEntre(inicio, fim),
    modalidade: agendamento.modalidade,
    repetir: false,
    frequencia: "semanal",
    dataFinal: null,
  };
}

function formInicial(modo: ModoFormulario): Form {
  if (modo.tipo === "editar") {
    const { agendamento } = modo;
    return formDoAgendamento(agendamento, {
      id: agendamento.paciente_id,
      nome_completo: agendamento.paciente_nome_completo,
      nome_social: agendamento.paciente_nome_social,
    });
  }
  return {
    paciente: null,
    psicologoId: modo.psicologoId,
    // Clique num horário do calendário: a data e o início já vêm escolhidos.
    data: modo.inicio ? modo.inicio.slice(0, 10) : null,
    inicio: modo.inicio ?? null,
    duracao: null,
    modalidade: "",
    repetir: false,
    frequencia: "semanal",
    dataFinal: null,
  };
}

function conferir(form: Form): ErrosPorCampo {
  const erros: ErrosPorCampo = {};
  if (!form.paciente) {
    erros.paciente_id = "Escolha o paciente.";
  }
  if (!form.psicologoId) {
    erros.psicologo_id = "Escolha o psicólogo.";
  }
  if (!form.data) {
    erros.data = "Escolha a data.";
  } else if (!form.inicio) {
    erros.inicio = "Escolha o horário.";
  }
  if (form.duracao !== null && form.duracao <= 0) {
    erros.fim = "O fim do atendimento deve ser depois do início.";
  }
  if (!form.modalidade) {
    erros.modalidade = "Escolha a modalidade.";
  }
  if (form.repetir) {
    if (!form.dataFinal) {
      erros.data_final = "Informe a data final.";
    } else if (!form.dataFinal.isValid()) {
      erros.data_final = "Informe uma data válida.";
    }
  }
  return erros;
}

export function DialogoAgendamento({ modo, usuario, psicologos, aoConcluir, aoFechar }: Props) {
  const editando = modo.tipo === "editar";
  const [form, setForm] = useState<Form>(() => formInicial(modo));
  const [original, setOriginal] = useState<Agendamento | null>(editando ? modo.agendamento : null);
  const [horarios, setHorarios] = useState<HorarioAtendimento[] | null>(null);
  const [errosLocais, setErrosLocais] = useState<ErrosPorCampo>({});
  const [erroApi, setErroApi] = useState<ErroApi | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const trocaPsicologo = gereQualquerAgenda(usuario);

  // Grade do psicólogo escolhido: dias desativados no calendário do mês.
  useEffect(() => {
    if (!form.psicologoId) {
      return;
    }
    const controle = new AbortController();
    setHorarios(null);
    listarHorarios(form.psicologoId, controle.signal)
      .then(setHorarios)
      .catch(() => {
        if (!controle.signal.aborted) {
          setHorarios([]);
        }
      });
    return () => controle.abort();
  }, [form.psicologoId]);

  // Na criação, a duração vem da configuração do psicólogo escolhido.
  useEffect(() => {
    if (editando || !form.psicologoId) {
      return;
    }
    const controle = new AbortController();
    obterConfiguracao(form.psicologoId, controle.signal)
      .then((configuracao) => setForm((atual) => ({ ...atual, duracao: configuracao?.duracao_sessao_minutos ?? null })))
      .catch(() => undefined);
    return () => controle.abort();
  }, [editando, form.psicologoId]);

  const mudar = <K extends keyof Form>(campo: K, valor: Form[K]) => setForm((atual) => ({ ...atual, [campo]: valor }));

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErroApi(null);
    setAviso(null);
    const erros = conferir(form);
    setErrosLocais(erros);
    if (Object.keys(erros).length > 0) {
      return;
    }

    const inicio = form.inicio as string;
    const dados = {
      paciente_id: (form.paciente as PacienteEscolhido).id,
      psicologo_id: form.psicologoId,
      inicio: doRelogio(inicio),
      // Sem duração (psicólogo sem configuração), o backend decide o fim.
      ...(form.duracao !== null ? { fim: doRelogio(somarMinutos(inicio, form.duracao)) } : {}),
      modalidade: form.modalidade as Modalidade,
    };
    setEnviando(true);
    try {
      if (modo.tipo === "editar") {
        const alterado = await alterarAgendamento(modo.agendamento.id, {
          ...dados,
          atualizado_em: (original as Agendamento).atualizado_em,
        });
        aoConcluir({ mensagem: "Agendamento atualizado.", google: [alterado.google] });
      } else if (form.repetir) {
        const criados = await criarSerie({
          ...dados,
          frequencia: form.frequencia,
          data_final: dataParaApi(form.dataFinal as Dayjs),
        });
        aoConcluir({
          mensagem: criados.length === 1 ? "1 agendamento criado." : `${criados.length} agendamentos criados.`,
          google: criados.map((criado) => criado.google),
        });
      } else {
        const criado = await criarAgendamento(dados);
        aoConcluir({ mensagem: "Agendamento criado.", google: [criado.google] });
      }
    } catch (falha) {
      const erro = comoErroApi(falha);
      if (modo.tipo === "editar" && erro.status === 409 && (await recarregarSeAlterado(modo.agendamento.id))) {
        setEnviando(false);
        return;
      }
      setErroApi(erro);
      setEnviando(false);
    }
  }

  /** DF2-5: no 409, relê; se o atualizado_em mudou, recarrega com o aviso. */
  async function recarregarSeAlterado(id: string): Promise<boolean> {
    try {
      const atual = await obterAgendamento(id);
      if (atual.atualizado_em === original?.atualizado_em) {
        return false;
      }
      let paciente = form.paciente as PacienteEscolhido;
      if (atual.paciente_id !== paciente.id) {
        const lido = await obterPaciente(atual.paciente_id);
        paciente = { id: lido.id, nome_completo: lido.nome_completo, nome_social: lido.nome_social };
      }
      setForm(formDoAgendamento(atual, paciente));
      setOriginal(atual);
      setErrosLocais({});
      setAviso(MENSAGEM_ALTERADO_POR_OUTRO);
      return true;
    } catch {
      return false;
    }
  }

  const errosApi = errosPorCampo(erroApi);
  const erroDo = (campo: string): string | undefined => errosLocais[campo] ?? errosApi[campo];
  const ocorrencias = (erroApi?.extras.ocorrencias as OcorrenciaRecusada[] | undefined) ?? [];
  const quantidade =
    form.repetir && form.inicio && form.dataFinal?.isValid()
      ? contarOcorrencias(form.inicio, form.frequencia, dataParaApi(form.dataFinal))
      : 0;
  const nomeDoPsicologo = psicologos.find((p) => p.id === form.psicologoId)?.nome ?? usuario.nome;
  // Na edição, o próprio agendamento não bloqueia a si mesmo, no dia e na agenda dele.
  const proprio =
    original && form.psicologoId === original.psicologo_id && form.data === intervaloDe(original).inicio.slice(0, 10)
      ? intervaloDe(original)
      : null;

  return (
    <Dialog open onClose={enviando ? undefined : aoFechar} aria-labelledby="dialogo-agendamento-titulo" maxWidth="md" fullWidth>
      <Box component="form" onSubmit={enviar} noValidate>
        <DialogTitle id="dialogo-agendamento-titulo">{editando ? "Editar agendamento" : "Novo agendamento"}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {aviso && <Alert severity="warning">{aviso}</Alert>}
            {erroApi && (
              <Alert severity="error">
                {erroApi.detalhe}
                {ocorrencias.length > 0 && (
                  <Box component="ul" sx={{ m: 0, mt: 1, pl: 2 }} aria-label="Datas recusadas">
                    {ocorrencias.map((ocorrencia) => (
                      <li key={ocorrencia.inicio}>
                        {formatarDataHora(ocorrencia.inicio)}: {ocorrencia.motivo}
                      </li>
                    ))}
                  </Box>
                )}
              </Alert>
            )}

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <CampoBuscaPaciente
                  id="agendamento-paciente"
                  valor={form.paciente}
                  aoMudar={(paciente) => mudar("paciente", paciente)}
                  required
                  erro={erroDo("paciente_id")}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                {trocaPsicologo ? (
                  <TextField
                    id="agendamento-psicologo"
                    label="Psicólogo"
                    select
                    required
                    fullWidth
                    value={form.psicologoId}
                    onChange={(evento) =>
                      setForm((atual) => ({ ...atual, psicologoId: evento.target.value, inicio: null }))
                    }
                    error={Boolean(erroDo("psicologo_id"))}
                    helperText={erroDo("psicologo_id")}
                  >
                    {psicologos.map((psicologo) => (
                      <MenuItem key={psicologo.id} value={psicologo.id}>
                        {psicologo.nome}
                      </MenuItem>
                    ))}
                  </TextField>
                ) : (
                  <TextField id="agendamento-psicologo" label="Psicólogo" fullWidth value={nomeDoPsicologo} disabled />
                )}
              </Grid>
            </Grid>

            <EscolhaDeHorario
              psicologoId={form.psicologoId}
              horarios={horarios}
              data={form.data}
              // Outro dia: o horário é escolhido de novo.
              aoMudarData={(data) => setForm((atual) => ({ ...atual, data, inicio: null }))}
              inicio={form.inicio}
              aoMudarInicio={(inicio) => mudar("inicio", inicio)}
              duracao={form.duracao}
              aoMudarDuracao={(duracao) => mudar("duracao", duracao)}
              proprio={proprio}
              erroData={erroDo("data")}
              erroInicio={erroDo("inicio")}
              erroFim={erroDo("fim")}
            />

            <Box>
              <Typography variant="overline" component="h3" color="text.secondary" sx={{ display: "block", lineHeight: 2 }}>
                Modalidade
              </Typography>
              <ToggleButtonGroup
                exclusive
                color="primary"
                value={form.modalidade || null}
                onChange={(_, valor: Modalidade | null) => valor && mudar("modalidade", valor)}
                aria-label="Modalidade"
                sx={{ "& .MuiToggleButton-root": { px: 3, textTransform: "none" } }}
              >
                <ToggleButton value="presencial">Presencial</ToggleButton>
                <ToggleButton value="online">Online</ToggleButton>
              </ToggleButtonGroup>
              {erroDo("modalidade") && (
                <Typography variant="caption" color="error" sx={{ display: "block", mt: 0.5 }}>
                  {erroDo("modalidade")}
                </Typography>
              )}
            </Box>

            {!editando && form.repetir && (
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    id="agendamento-frequencia"
                    label="Frequência"
                    select
                    fullWidth
                    value={form.frequencia}
                    onChange={(evento) => mudar("frequencia", evento.target.value as Frequencia)}
                    error={Boolean(erroDo("frequencia"))}
                    helperText={erroDo("frequencia")}
                  >
                    <MenuItem value="semanal">Semanal</MenuItem>
                    <MenuItem value="quinzenal">Quinzenal</MenuItem>
                  </TextField>
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <DatePicker
                    label="Data final"
                    value={form.dataFinal}
                    onChange={(data) => mudar("dataFinal", data)}
                    slotProps={{
                      textField: {
                        id: "agendamento-data-final",
                        name: "agendamento-data-final",
                        required: true,
                        fullWidth: true,
                        error: Boolean(erroDo("data_final")),
                        helperText:
                          erroDo("data_final") ?? "A data e o horário escolhidos são a primeira ocorrência; a data final entra na série.",
                      },
                    }}
                  />
                </Grid>
                {quantidade > 0 && (
                  <Grid size={12}>
                    <Typography role="status">
                      {quantidade === 1 ? "Será criado 1 agendamento." : `Serão criados ${quantidade} agendamentos.`}
                    </Typography>
                  </Grid>
                )}
              </Grid>
            )}
          </Stack>
        </DialogContent>
        <Divider />
        <DialogActions sx={{ px: 3, py: 2 }}>
          {!editando && (
            <FormControlLabel
              control={<Checkbox checked={form.repetir} onChange={(evento) => mudar("repetir", evento.target.checked)} />}
              label="Repetir"
              sx={{ mr: "auto" }}
            />
          )}
          <Button onClick={aoFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" disabled={enviando}>
            {enviando ? "Salvando..." : "Salvar"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
