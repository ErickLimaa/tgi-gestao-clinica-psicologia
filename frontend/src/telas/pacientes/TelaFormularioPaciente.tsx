// Cadastro e edição do paciente, em página própria (DF2-1). Sem :id no
// endereço é cadastro, com os responsáveis; com :id é edição dos dados
// cadastrais, e os responsáveis ficam no detalhe, que tem rotas próprias.
//
// A tela só ajuda: confere obrigatórios e formato, avisa quando o paciente é
// menor de idade e mostra o que o backend devolver (regra 1).

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link as LinkDoRoteador, useNavigate, useParams } from "react-router";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Divider,
  Grid,
  IconButton,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { errosPorCampo } from "../../api/errosDeCampo";
import type { ErrosPorCampo } from "../../api/errosDeCampo";
import { alterarPaciente, criarPaciente, obterPaciente } from "../../api/pacientes";
import type { DadosPaciente, Paciente } from "../../api/tipos";
import { useMensagens } from "../../componentes/Mensagens";
import { RodapeDoCartao } from "../../componentes/RodapeDoCartao";
import { cpfIncompleto, cpfParaApi, formatarCpf, mascararCpf, MENSAGEM_CPF_INCOMPLETO } from "../../utilitarios/cpf";
import { dataParaApi, hojeNaClinica, idadeHoje } from "../../utilitarios/datas";
import { valorParaApi, valorParaCampo } from "../../utilitarios/dinheiro";
import { semPreenchimento, VALOR_SEM_PREENCHIMENTO } from "../../utilitarios/semPreenchimento";
import {
  CamposResponsavel,
  conferirResponsavel,
  RESPONSAVEL_VAZIO,
  responsavelParaApi,
} from "./CamposResponsavel";
import type { FormResponsavel } from "./CamposResponsavel";

export const MENSAGEM_MENOR = "Paciente menor de idade: informe ao menos um responsável legal.";
export const MENSAGEM_ALTERADO_POR_OUTRO = "Outra pessoa alterou este cadastro. Os dados foram recarregados.";
const MENSAGEM_CONFIRA = "Confira os campos destacados.";
const MAIORIDADE = 18;

interface FormPaciente {
  nome_completo: string;
  nome_social: string;
  data_nascimento: Dayjs | null;
  cpf: string;
  telefone: string;
  email: string;
  contato_emergencia_nome: string;
  contato_emergencia_telefone: string;
  valor_sessao_acordado: string;
}

const PACIENTE_VAZIO: FormPaciente = {
  nome_completo: "",
  nome_social: "",
  data_nascimento: null,
  cpf: "",
  telefone: "",
  email: "",
  contato_emergencia_nome: "",
  contato_emergencia_telefone: "",
  valor_sessao_acordado: "",
};

interface ItemResponsavel {
  /** Chave local da lista, para o React. Não vai para a API. */
  chave: number;
  dados: FormResponsavel;
}

function pacienteParaForm(paciente: Paciente): FormPaciente {
  return {
    nome_completo: paciente.nome_completo,
    nome_social: paciente.nome_social ?? "",
    data_nascimento: dayjs(paciente.data_nascimento),
    cpf: paciente.cpf ? formatarCpf(paciente.cpf) : "",
    telefone: paciente.telefone,
    email: paciente.email ?? "",
    contato_emergencia_nome: paciente.contato_emergencia_nome ?? "",
    contato_emergencia_telefone: paciente.contato_emergencia_telefone ?? "",
    valor_sessao_acordado: valorParaCampo(paciente.valor_sessao_acordado),
  };
}

/** Texto opcional vazio vai como null (regra 7 do backend). */
function textoOuNull(valor: string): string | null {
  return valor.trim() || null;
}

/** Data válida escolhida, como "2010-05-03", ou null. */
function dataEscolhida(data: Dayjs | null): string | null {
  return data && data.isValid() ? dataParaApi(data) : null;
}

function conferirPaciente(form: FormPaciente): ErrosPorCampo {
  const erros: ErrosPorCampo = {};
  if (!form.nome_completo.trim()) {
    erros.nome_completo = "Informe o nome completo.";
  }
  if (!form.data_nascimento) {
    erros.data_nascimento = "Informe a data de nascimento.";
  } else if (!form.data_nascimento.isValid()) {
    erros.data_nascimento = "Informe uma data válida.";
  } else if (dataParaApi(form.data_nascimento) > hojeNaClinica()) {
    erros.data_nascimento = "A data de nascimento não pode estar no futuro.";
  }
  if (!form.telefone.trim()) {
    erros.telefone = "Informe o telefone.";
  }
  if (cpfIncompleto(form.cpf)) {
    erros.cpf = MENSAGEM_CPF_INCOMPLETO;
  }
  const valor = valorParaApi(form.valor_sessao_acordado);
  if (!valor.ok) {
    erros.valor_sessao_acordado = valor.mensagem;
  }
  return erros;
}

/** Só chamar depois de conferirPaciente sem erros. */
function pacienteParaApi(form: FormPaciente): DadosPaciente {
  const valor = valorParaApi(form.valor_sessao_acordado);
  return {
    nome_completo: form.nome_completo.trim(),
    nome_social: textoOuNull(form.nome_social),
    data_nascimento: dataParaApi(form.data_nascimento as Dayjs),
    cpf: cpfParaApi(form.cpf),
    telefone: form.telefone.trim(),
    email: textoOuNull(form.email),
    contato_emergencia_nome: textoOuNull(form.contato_emergencia_nome),
    contato_emergencia_telefone: textoOuNull(form.contato_emergencia_telefone),
    valor_sessao_acordado: valor.ok ? valor.valor : null,
  };
}

function comoErroApi(falha: unknown): ErroApi {
  return falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA);
}

export function TelaFormularioPaciente() {
  const { id } = useParams();
  const editando = id !== undefined;
  const navegar = useNavigate();
  const { sucesso } = useMensagens();

  const [form, setForm] = useState<FormPaciente>(PACIENTE_VAZIO);
  const [responsaveis, setResponsaveis] = useState<ItemResponsavel[]>([]);
  const proximaChave = useRef(0);
  const [atualizadoEm, setAtualizadoEm] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(editando);
  const [erroAoCarregar, setErroAoCarregar] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erroApi, setErroApi] = useState<ErroApi | null>(null);
  const [errosLocais, setErrosLocais] = useState<ErrosPorCampo>({});
  const [errosLocaisResponsaveis, setErrosLocaisResponsaveis] = useState<ErrosPorCampo[]>([]);
  const [faltaResponsavel, setFaltaResponsavel] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [mensagemTopo, setMensagemTopo] = useState<string | null>(null);

  useEffect(() => {
    if (!editando) {
      return;
    }
    const controle = new AbortController();
    obterPaciente(id, controle.signal)
      .then((paciente) => {
        setForm(pacienteParaForm(paciente));
        setAtualizadoEm(paciente.atualizado_em);
        setCarregando(false);
      })
      .catch((falha) => {
        if (controle.signal.aborted) {
          return;
        }
        setErroAoCarregar(comoErroApi(falha).detalhe);
        setCarregando(false);
      });
    return () => controle.abort();
  }, [editando, id]);

  const dataNascimento = dataEscolhida(form.data_nascimento);
  const menor = dataNascimento !== null && dataNascimento <= hojeNaClinica() && idadeHoje(dataNascimento) < MAIORIDADE;

  const mudar = <K extends keyof FormPaciente>(campo: K, valor: FormPaciente[K]) =>
    setForm((atual) => ({ ...atual, [campo]: valor }));

  function acrescentarResponsavel() {
    proximaChave.current += 1;
    setResponsaveis((atual) => [...atual, { chave: proximaChave.current, dados: RESPONSAVEL_VAZIO }]);
    setFaltaResponsavel(false);
  }

  function mudarResponsavel(chave: number, dados: FormResponsavel) {
    setResponsaveis((atual) => atual.map((item) => (item.chave === chave ? { ...item, dados } : item)));
  }

  function removerResponsavel(indice: number) {
    setResponsaveis((atual) => atual.filter((_, i) => i !== indice));
    setErrosLocaisResponsaveis((atual) => atual.filter((_, i) => i !== indice));
    // Os erros do backend apontam pela posição na lista, que acabou de mudar.
    setErroApi(null);
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErroApi(null);
    setAviso(null);
    setMensagemTopo(null);

    const errosPaciente = conferirPaciente(form);
    const errosResponsaveis = editando ? [] : responsaveis.map((item) => conferirResponsavel(item.dados));
    const semResponsavel = !editando && menor && responsaveis.length === 0;
    setErrosLocais(errosPaciente);
    setErrosLocaisResponsaveis(errosResponsaveis);
    setFaltaResponsavel(semResponsavel);

    const temErro =
      Object.keys(errosPaciente).length > 0 || errosResponsaveis.some((erros) => Object.keys(erros).length > 0);
    if (temErro || semResponsavel) {
      setMensagemTopo(semResponsavel && !temErro ? MENSAGEM_MENOR : MENSAGEM_CONFIRA);
      return;
    }

    setEnviando(true);
    try {
      const dados = pacienteParaApi(form);
      if (editando) {
        await alterarPaciente(id, { ...dados, atualizado_em: atualizadoEm as string });
        sucesso("Cadastro atualizado.");
        navegar(`/pacientes/${id}`);
      } else {
        const criado = await criarPaciente({
          ...dados,
          responsaveis: responsaveis.map((item) => responsavelParaApi(item.dados)),
        });
        sucesso("Paciente cadastrado.");
        navegar(`/pacientes/${criado.id}`);
      }
    } catch (falha) {
      const erro = comoErroApi(falha);
      if (editando && erro.status === 409 && (await recarregarSeAlterado())) {
        setEnviando(false);
        return;
      }
      setErroApi(erro);
      setEnviando(false);
    }
  }

  /**
   * No 409 da edição, relê o paciente (DF2-5). Se o atualizado_em mudou, foi o
   * controle otimista: recarrega o formulário com o aviso. Senão, é outro
   * conflito, como o CPF repetido, e o que a pessoa digitou fica.
   */
  async function recarregarSeAlterado(): Promise<boolean> {
    try {
      const atual = await obterPaciente(id as string);
      if (atual.atualizado_em === atualizadoEm) {
        return false;
      }
      setForm(pacienteParaForm(atual));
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
  const voltarPara = editando ? `/pacientes/${id}` : "/pacientes";
  const titulo = editando ? "Editar paciente" : "Novo paciente";

  if (carregando) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
        <CircularProgress aria-label="Carregando" />
      </Box>
    );
  }

  if (erroAoCarregar) {
    return (
      <Stack spacing={2} sx={{ maxWidth: 600 }}>
        <Alert severity="error">{erroAoCarregar}</Alert>
        <Button component={LinkDoRoteador} to="/pacientes" sx={{ alignSelf: "flex-start" }}>
          Voltar para a lista
        </Button>
      </Stack>
    );
  }

  const campoTexto = (campo: keyof FormPaciente, rotulo: string, extra: { required?: boolean; type?: string } = {}) => (
    <TextField
      id={campo}
      label={rotulo}
      fullWidth
      required={extra.required}
      type={extra.type}
      value={form[campo] as string}
      onChange={(evento) => mudar(campo, evento.target.value)}
      error={Boolean(erroDo(campo))}
      helperText={erroDo(campo)}
      slotProps={{ htmlInput: semPreenchimento(campo) }}
    />
  );

  return (
    // DF8-4: sem o preenchimento automático do navegador em nenhum campo do paciente.
    <Box component="form" onSubmit={enviar} noValidate autoComplete="off">
      <Typography variant="h4" component="h1" gutterBottom>
        {titulo}
      </Typography>

      <Stack spacing={2} sx={{ mb: 2 }}>
        {aviso && <Alert severity="warning">{aviso}</Alert>}
        {mensagemTopo && <Alert severity="error">{mensagemTopo}</Alert>}
        {erroApi && <Alert severity="error">{erroApi.detalhe}</Alert>}
        {/* DF8-5: o aviso de menor aparece uma vez só: em vermelho no topo depois de
            tentar salvar, ou em azul antes disso. */}
        {!editando && menor && !faltaResponsavel && mensagemTopo !== MENSAGEM_MENOR && (
          <Alert severity="info">{MENSAGEM_MENOR}</Alert>
        )}
      </Stack>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, md: 7 }}>{campoTexto("nome_completo", "Nome completo", { required: true })}</Grid>
          <Grid size={{ xs: 12, md: 5 }}>{campoTexto("nome_social", "Nome social")}</Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }}>
            <DatePicker
              label="Data de nascimento"
              value={form.data_nascimento}
              onChange={(data) => mudar("data_nascimento", data)}
              maxDate={dayjs(hojeNaClinica())}
              slotProps={{
                textField: {
                  id: "data_nascimento",
                  name: "data_nascimento",
                  slotProps: { htmlInput: { autoComplete: VALOR_SEM_PREENCHIMENTO } },
                  required: true,
                  fullWidth: true,
                  error: Boolean(erroDo("data_nascimento")),
                  helperText: erroDo("data_nascimento"),
                },
              }}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }}>
            <TextField
              id="cpf"
              label="CPF"
              fullWidth
              value={form.cpf}
              onChange={(evento) => mudar("cpf", mascararCpf(evento.target.value))}
              error={Boolean(erroDo("cpf"))}
              helperText={erroDo("cpf")}
              slotProps={{ htmlInput: { inputMode: "numeric", ...semPreenchimento("cpf") } }}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }}>{campoTexto("telefone", "Telefone", { required: true })}</Grid>
          <Grid size={{ xs: 12, sm: 6, md: 6 }}>{campoTexto("email", "E-mail", { type: "email" })}</Grid>
          <Grid size={{ xs: 12, sm: 6, md: 6 }}>
            <TextField
              id="valor_sessao_acordado"
              label="Valor da sessão acordado"
              fullWidth
              value={form.valor_sessao_acordado}
              onChange={(evento) => mudar("valor_sessao_acordado", evento.target.value)}
              error={Boolean(erroDo("valor_sessao_acordado"))}
              helperText={erroDo("valor_sessao_acordado") ?? "Em reais, como 150 ou 150,50."}
              slotProps={{
                input: { startAdornment: <Typography sx={{ mr: 1 }} color="text.secondary">R$</Typography> },
                htmlInput: { inputMode: "decimal", ...semPreenchimento("valor_sessao_acordado") },
              }}
            />
          </Grid>
        </Grid>

        <Divider sx={{ my: 3 }} />
        <Typography variant="h6" component="h2" gutterBottom>
          Contato de emergência
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Preencha o nome e o telefone, ou deixe os dois em branco.
        </Typography>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, sm: 7 }}>{campoTexto("contato_emergencia_nome", "Nome do contato")}</Grid>
          <Grid size={{ xs: 12, sm: 5 }}>{campoTexto("contato_emergencia_telefone", "Telefone do contato")}</Grid>
        </Grid>

        {!editando && (
          <>
            <Divider sx={{ my: 3 }} />
            <Typography variant="h6" component="h2" gutterBottom>
              Responsáveis legais
            </Typography>
            {faltaResponsavel && mensagemTopo !== MENSAGEM_MENOR && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {MENSAGEM_MENOR}
              </Alert>
            )}
            <Stack spacing={2}>
              {responsaveis.map((item, indice) => (
                <Paper
                  key={item.chave}
                  variant="outlined"
                  role="group"
                  aria-label={`Responsável ${indice + 1}`}
                  sx={{ p: 2 }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", mb: 2 }}>
                    <Typography variant="subtitle1" sx={{ flexGrow: 1 }}>
                      Responsável {indice + 1}
                    </Typography>
                    <IconButton aria-label={`Remover responsável ${indice + 1}`} onClick={() => removerResponsavel(indice)}>
                      <DeleteIcon />
                    </IconButton>
                  </Box>
                  <CamposResponsavel
                    idBase={`responsavel-${item.chave}`}
                    valor={item.dados}
                    aoMudar={(dados) => mudarResponsavel(item.chave, dados)}
                    erros={{ ...errosPorCampo(erroApi, `responsaveis.${indice}.`), ...errosLocaisResponsaveis[indice] }}
                  />
                </Paper>
              ))}
              <Button startIcon={<AddIcon />} onClick={acrescentarResponsavel} sx={{ alignSelf: "flex-start" }}>
                Acrescentar responsável
              </Button>
            </Stack>
          </>
        )}

        {/* F8.1: Cancelar e Salvar no rodapé do cartão, à direita. */}
        <RodapeDoCartao>
          <Button component={LinkDoRoteador} to={voltarPara} variant="outlined" size="large" disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" size="large" disabled={enviando}>
            {enviando ? "Salvando..." : "Salvar"}
          </Button>
        </RodapeDoCartao>
      </Paper>
    </Box>
  );
}
