// Criar e editar agendamento, em diálogo. Os horários ficam no fuso da clínica
// (o seletor recebe o timezone) e vão para a API com o deslocamento (DF3-1).
// A tela só ajuda: grade, sobreposição, passado e permissões são do backend.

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
  FormControlLabel,
  Grid,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { DateTimePicker } from "@mui/x-date-pickers/DateTimePicker";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";

import { alterarAgendamento, criarAgendamento, criarSerie, obterAgendamento } from "../../api/agenda";
import type { ErroApi } from "../../api/cliente";
import { obterConfiguracao } from "../../api/configuracao";
import { errosPorCampo } from "../../api/errosDeCampo";
import type { ErrosPorCampo } from "../../api/errosDeCampo";
import { obterPaciente } from "../../api/pacientes";
import type { Agendamento, AgendamentoListado, Frequencia, Modalidade, OcorrenciaRecusada, Psicologo, Usuario } from "../../api/tipos";
import { CampoBuscaPaciente } from "../../componentes/CampoBuscaPaciente";
import type { PacienteEscolhido } from "../../componentes/CampoBuscaPaciente";
import { dataParaApi, FUSO_CLINICA, formatarDataHora } from "../../utilitarios/datas";
import { gereQualquerAgenda } from "./permissoesAgenda";
import { contarOcorrencias } from "./recorrencia";
import type { ResultadoOperacao } from "./resultado";
import { comoErroApi, MENSAGEM_ALTERADO_POR_OUTRO } from "./resultado";

const FORMATO_RELOGIO = "YYYY-MM-DDTHH:mm:ss";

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
  inicio: Dayjs | null;
  fim: Dayjs | null;
  modalidade: Modalidade | "";
  repetir: boolean;
  frequencia: Frequencia;
  dataFinal: Dayjs | null;
}

function noFuso(instante: string): Dayjs {
  return dayjs(instante).tz(FUSO_CLINICA);
}

function formDoAgendamento(agendamento: Agendamento, paciente: PacienteEscolhido): Form {
  return {
    paciente,
    psicologoId: agendamento.psicologo_id,
    inicio: noFuso(agendamento.inicio),
    fim: noFuso(agendamento.fim),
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
    inicio: modo.inicio ? dayjs.tz(modo.inicio, FUSO_CLINICA) : null,
    fim: null,
    modalidade: "",
    repetir: false,
    frequencia: "semanal",
    dataFinal: null,
  };
}

function valido(data: Dayjs | null): data is Dayjs {
  return data !== null && data.isValid();
}

function conferir(form: Form): ErrosPorCampo {
  const erros: ErrosPorCampo = {};
  if (!form.paciente) {
    erros.paciente_id = "Escolha o paciente.";
  }
  if (!form.psicologoId) {
    erros.psicologo_id = "Escolha o psicólogo.";
  }
  if (!form.inicio) {
    erros.inicio = "Informe o início.";
  } else if (!form.inicio.isValid()) {
    erros.inicio = "Informe uma data e hora válidas.";
  }
  if (form.fim && !form.fim.isValid()) {
    erros.fim = "Informe uma data e hora válidas.";
  } else if (valido(form.inicio) && valido(form.fim) && !form.fim.isAfter(form.inicio)) {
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
  const [atualizadoEm, setAtualizadoEm] = useState(editando ? modo.agendamento.atualizado_em : null);
  const [duracao, setDuracao] = useState<number | null>(null);
  const [errosLocais, setErrosLocais] = useState<ErrosPorCampo>({});
  const [erroApi, setErroApi] = useState<ErroApi | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const trocaPsicologo = gereQualquerAgenda(usuario);

  // Na criação, o fim vem da duração da configuração do psicólogo escolhido.
  useEffect(() => {
    if (editando || !form.psicologoId) {
      return;
    }
    const controle = new AbortController();
    obterConfiguracao(form.psicologoId, controle.signal)
      .then((configuracao) => setDuracao(configuracao?.duracao_sessao_minutos ?? null))
      .catch(() => {
        if (!controle.signal.aborted) {
          setDuracao(null);
        }
      });
    return () => controle.abort();
  }, [editando, form.psicologoId]);

  // Com a duração lida, preenche o fim de um início que veio do calendário.
  useEffect(() => {
    if (duracao !== null) {
      setForm((atual) =>
        valido(atual.inicio) && atual.fim === null ? { ...atual, fim: atual.inicio.add(duracao, "minute") } : atual,
      );
    }
  }, [duracao]);

  const mudar = <K extends keyof Form>(campo: K, valor: Form[K]) => setForm((atual) => ({ ...atual, [campo]: valor }));

  function mudarInicio(inicio: Dayjs | null) {
    setForm((atual) => {
      if (!valido(inicio)) {
        return { ...atual, inicio };
      }
      // Editar mantém a duração atual; criar usa a da configuração.
      const minutos =
        valido(atual.inicio) && valido(atual.fim) ? atual.fim.diff(atual.inicio, "minute") : duracao;
      return { ...atual, inicio, fim: minutos !== null ? inicio.add(minutos, "minute") : atual.fim };
    });
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErroApi(null);
    setAviso(null);
    const erros = conferir(form);
    setErrosLocais(erros);
    if (Object.keys(erros).length > 0) {
      return;
    }

    const dados = {
      paciente_id: (form.paciente as PacienteEscolhido).id,
      psicologo_id: form.psicologoId,
      inicio: (form.inicio as Dayjs).format(),
      ...(valido(form.fim) ? { fim: form.fim.format() } : {}),
      modalidade: form.modalidade as Modalidade,
    };
    setEnviando(true);
    try {
      if (modo.tipo === "editar") {
        const alterado = await alterarAgendamento(modo.agendamento.id, { ...dados, atualizado_em: atualizadoEm as string });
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
      if (atual.atualizado_em === atualizadoEm) {
        return false;
      }
      let paciente = form.paciente as PacienteEscolhido;
      if (atual.paciente_id !== paciente.id) {
        const lido = await obterPaciente(atual.paciente_id);
        paciente = { id: lido.id, nome_completo: lido.nome_completo, nome_social: lido.nome_social };
      }
      setForm(formDoAgendamento(atual, paciente));
      setAtualizadoEm(atual.atualizado_em);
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
    form.repetir && valido(form.inicio) && valido(form.dataFinal)
      ? contarOcorrencias(form.inicio.format(FORMATO_RELOGIO), form.frequencia, dataParaApi(form.dataFinal))
      : 0;
  const nomeDoPsicologo = psicologos.find((p) => p.id === form.psicologoId)?.nome ?? usuario.nome;

  return (
    <Dialog open onClose={enviando ? undefined : aoFechar} aria-labelledby="dialogo-agendamento-titulo" maxWidth="sm" fullWidth>
      <Box component="form" onSubmit={enviar} noValidate>
        <DialogTitle id="dialogo-agendamento-titulo">{editando ? "Editar agendamento" : "Novo agendamento"}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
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

            <CampoBuscaPaciente
              id="agendamento-paciente"
              valor={form.paciente}
              aoMudar={(paciente) => mudar("paciente", paciente)}
              required
              erro={erroDo("paciente_id")}
            />

            {trocaPsicologo ? (
              <TextField
                id="agendamento-psicologo"
                label="Psicólogo"
                select
                required
                fullWidth
                value={form.psicologoId}
                onChange={(evento) => mudar("psicologoId", evento.target.value)}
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

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <DateTimePicker
                  label="Início"
                  value={form.inicio}
                  onChange={mudarInicio}
                  timezone={FUSO_CLINICA}
                  ampm={false}
                  slotProps={{
                    textField: {
                      id: "agendamento-inicio",
                      name: "agendamento-inicio",
                      required: true,
                      fullWidth: true,
                      error: Boolean(erroDo("inicio")),
                      helperText: erroDo("inicio"),
                    },
                  }}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <DateTimePicker
                  label="Fim"
                  value={form.fim}
                  onChange={(fim) => mudar("fim", fim)}
                  timezone={FUSO_CLINICA}
                  ampm={false}
                  slotProps={{
                    textField: {
                      id: "agendamento-fim",
                      name: "agendamento-fim",
                      fullWidth: true,
                      error: Boolean(erroDo("fim")),
                      helperText: erroDo("fim"),
                    },
                  }}
                />
              </Grid>
            </Grid>

            <TextField
              id="agendamento-modalidade"
              label="Modalidade"
              select
              required
              fullWidth
              value={form.modalidade}
              onChange={(evento) => mudar("modalidade", evento.target.value as Modalidade)}
              error={Boolean(erroDo("modalidade"))}
              helperText={erroDo("modalidade")}
            >
              <MenuItem value="presencial">Presencial</MenuItem>
              <MenuItem value="online">Online</MenuItem>
            </TextField>

            {!editando && (
              <>
                <FormControlLabel
                  control={<Checkbox checked={form.repetir} onChange={(evento) => mudar("repetir", evento.target.checked)} />}
                  label="Repetir"
                />
                {form.repetir && (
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
                            helperText: erroDo("data_final") ?? "A data final entra na série.",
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
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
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
