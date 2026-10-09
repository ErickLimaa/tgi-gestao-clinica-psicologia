// Transições com cobrança (Etapa 8). Os dois diálogos leem a sugestão do
// backend (D-E8-3): o realizado, para pré-preencher o valor acordado; a falta e
// o cancelamento pelo paciente, para pré-marcar a decisão. Quem decide é o
// psicólogo, e o campo cobrar vai sempre (V1).

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import type { Dayjs } from "dayjs";

import type { DadosCobranca } from "../../api/agenda";
import { cancelarPeloPaciente, marcarFalta, marcarRealizado, obterSugestaoCobranca } from "../../api/agenda";
import type { ErroApi } from "../../api/cliente";
import { errosPorCampo } from "../../api/errosDeCampo";
import type { Agendamento, SugestaoCobranca } from "../../api/tipos";
import { dataParaApi } from "../../utilitarios/datas";
import { valorParaApi, valorParaCampo } from "../../utilitarios/dinheiro";
import type { ResultadoOperacao } from "./resultado";
import { comoErroApi } from "./resultado";
import { motivoDaFalta, motivoDoCancelamento } from "./sugestao";

export const AVISO_DEFINITIVO = "Esta decisão não pode ser alterada depois.";
const MENSAGEM_VALOR_OBRIGATORIO = "Informe o valor da cobrança. Este paciente não tem valor de sessão acordado.";

/** Lê a sugestão ao abrir. */
function useSugestao(agendamentoId: string) {
  const [sugestao, setSugestao] = useState<SugestaoCobranca | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    const controle = new AbortController();
    obterSugestaoCobranca(agendamentoId, controle.signal)
      .then(setSugestao)
      .catch((falha) => {
        if (!controle.signal.aborted) {
          setErro(comoErroApi(falha).detalhe);
        }
      });
    return () => controle.abort();
  }, [agendamentoId]);
  return { sugestao, erro };
}

interface CamposProps {
  idBase: string;
  valor: string;
  aoMudarValor: (valor: string) => void;
  vencimento: Dayjs | null;
  aoMudarVencimento: (data: Dayjs | null) => void;
  erros: Record<string, string | undefined>;
  valorObrigatorio: boolean;
}

function CamposCobranca({ idBase, valor, aoMudarValor, vencimento, aoMudarVencimento, erros, valorObrigatorio }: CamposProps) {
  return (
    <Stack spacing={2}>
      <TextField
        id={`${idBase}-valor`}
        label="Valor da cobrança"
        required={valorObrigatorio}
        fullWidth
        value={valor}
        onChange={(evento) => aoMudarValor(evento.target.value)}
        error={Boolean(erros.valor)}
        helperText={erros.valor ?? "Em reais, como 150 ou 150,50."}
        slotProps={{
          input: { startAdornment: <Typography sx={{ mr: 1 }} color="text.secondary">R$</Typography> },
          htmlInput: { inputMode: "decimal" },
        }}
      />
      <DatePicker
        label="Vencimento"
        value={vencimento}
        onChange={aoMudarVencimento}
        slotProps={{
          textField: {
            id: `${idBase}-vencimento`,
            name: `${idBase}-vencimento`,
            fullWidth: true,
            error: Boolean(erros.data_vencimento),
            helperText: erros.data_vencimento ?? "Opcional.",
          },
        }}
      />
    </Stack>
  );
}

/** Confere o valor e o vencimento e monta o corpo, ou devolve os erros por campo. */
function montarCobranca(
  valor: string,
  vencimento: Dayjs | null,
  valorObrigatorio: boolean,
): { dados: DadosCobranca } | { erros: Record<string, string> } {
  const erros: Record<string, string> = {};
  const convertido = valorParaApi(valor);
  if (!convertido.ok) {
    erros.valor = convertido.mensagem;
  } else if (convertido.valor === null && valorObrigatorio) {
    erros.valor = MENSAGEM_VALOR_OBRIGATORIO;
  }
  if (vencimento && !vencimento.isValid()) {
    erros.data_vencimento = "Informe uma data válida.";
  }
  if (Object.keys(erros).length > 0) {
    return { erros };
  }
  const dados: DadosCobranca = {};
  if (convertido.ok && convertido.valor !== null) {
    dados.valor = convertido.valor;
  }
  if (vencimento) {
    dados.data_vencimento = dataParaApi(vencimento);
  }
  return { dados };
}

interface DialogoProps {
  agendamento: Agendamento;
  aoConcluir: (resultado: ResultadoOperacao) => void;
  aoFechar: () => void;
}

function Carregando() {
  return (
    <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
      <CircularProgress aria-label="Carregando" />
    </Box>
  );
}

// --------------------------------------------------------------------------
// Realizado
// --------------------------------------------------------------------------

export function DialogoRealizado({ agendamento, aoConcluir, aoFechar }: DialogoProps) {
  const { sugestao, erro: erroSugestao } = useSugestao(agendamento.id);
  const [valor, setValor] = useState<string | null>(null);
  const [vencimento, setVencimento] = useState<Dayjs | null>(null);
  const [errosLocais, setErrosLocais] = useState<Record<string, string>>({});
  const [erroApi, setErroApi] = useState<ErroApi | null>(null);
  const [enviando, setEnviando] = useState(false);
  const valorObrigatorio = sugestao?.valor_sugerido === null;
  const valorDoCampo = valor ?? valorParaCampo(sugestao?.valor_sugerido ?? null);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErroApi(null);
    const montado = montarCobranca(valorDoCampo, vencimento, valorObrigatorio);
    if ("erros" in montado) {
      setErrosLocais(montado.erros);
      return;
    }
    setErrosLocais({});
    setEnviando(true);
    try {
      await marcarRealizado(agendamento.id, montado.dados);
      aoConcluir({ mensagem: "Atendimento marcado como realizado. Cobrança criada." });
    } catch (falha) {
      setErroApi(comoErroApi(falha));
      setEnviando(false);
    }
  }

  const erros = { ...errosPorCampo(erroApi), ...errosLocais };
  return (
    <Dialog open onClose={enviando ? undefined : aoFechar} aria-labelledby="dialogo-realizado-titulo" maxWidth="xs" fullWidth>
      <Box component="form" onSubmit={enviar} noValidate>
        <DialogTitle id="dialogo-realizado-titulo">Marcar como realizado</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {erroSugestao && <Alert severity="error">{erroSugestao}</Alert>}
            {erroApi && <Alert severity="error">{erroApi.detalhe}</Alert>}
            {!sugestao && !erroSugestao ? (
              <Carregando />
            ) : (
              sugestao && (
                <>
                  <Typography>O atendimento gera uma cobrança com este valor.</Typography>
                  <CamposCobranca
                    idBase="realizado"
                    valor={valorDoCampo}
                    aoMudarValor={setValor}
                    vencimento={vencimento}
                    aoMudarVencimento={setVencimento}
                    erros={erros}
                    valorObrigatorio={valorObrigatorio}
                  />
                </>
              )
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={aoFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" disabled={enviando || !sugestao}>
            {enviando ? "Salvando..." : "Marcar como realizado"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

// --------------------------------------------------------------------------
// Falta e cancelamento pelo paciente
// --------------------------------------------------------------------------

export type TipoDecisao = "falta" | "cancelamento_paciente";

const TEXTOS: Record<TipoDecisao, { titulo: string; botao: string; feito: string }> = {
  falta: { titulo: "Marcar falta", botao: "Confirmar falta", feito: "Falta registrada." },
  cancelamento_paciente: {
    titulo: "Cancelar pelo paciente",
    botao: "Confirmar cancelamento",
    feito: "Agendamento cancelado pelo paciente.",
  },
};

interface DecisaoProps extends Omit<DialogoProps, "agendamento"> {
  agendamento: Pick<Agendamento, "id">;
  tipo: TipoDecisao;
  /**
   * Na aprovação de uma sugestão do assistente (F7): nada vem marcado, porque a
   * IA nunca decide cobrança (DF7-5). A sugestão de cobrança continua visível.
   */
  semPreSelecao?: boolean;
  /**
   * Troca a ação de envio. Na aprovação de uma sugestão do assistente, a
   * decisão vai pela rota da IA, e não pela da agenda. Sem ela, chama a agenda.
   */
  enviar?: (cobrar: boolean, dados: DadosCobranca) => Promise<ResultadoOperacao>;
}

export function DialogoDecisaoCobranca({ agendamento, tipo, aoConcluir, aoFechar, semPreSelecao, enviar: enviarDecisao }: DecisaoProps) {
  const { sugestao, erro: erroSugestao } = useSugestao(agendamento.id);
  const [cobrar, setCobrar] = useState<boolean | null>(null);
  const [valor, setValor] = useState<string | null>(null);
  const [vencimento, setVencimento] = useState<Dayjs | null>(null);
  const [errosLocais, setErrosLocais] = useState<Record<string, string>>({});
  const [erroApi, setErroApi] = useState<ErroApi | null>(null);
  const [enviando, setEnviando] = useState(false);
  const textos = TEXTOS[tipo];

  // A resposta vem pré-marcada pela sugestão, até a pessoa escolher (menos na
  // aprovação de sugestão do assistente, em que nada vem marcado).
  const sugerido = sugestao
    ? tipo === "falta"
      ? sugestao.falta.cobrar
      : sugestao.cancelamento_pelo_paciente.cobrar
    : null;
  const decisao = cobrar ?? (semPreSelecao ? null : sugerido);
  const motivo = sugestao ? (tipo === "falta" ? motivoDaFalta(sugestao) : motivoDoCancelamento(sugestao)) : null;
  const valorObrigatorio = sugestao?.valor_sugerido === null;
  const valorDoCampo = valor ?? valorParaCampo(sugestao?.valor_sugerido ?? null);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (decisao === null) {
      return;
    }
    setErroApi(null);
    let dados: DadosCobranca = {};
    if (decisao) {
      const montado = montarCobranca(valorDoCampo, vencimento, valorObrigatorio);
      if ("erros" in montado) {
        setErrosLocais(montado.erros);
        return;
      }
      dados = montado.dados;
    }
    setErrosLocais({});
    setEnviando(true);
    try {
      if (enviarDecisao) {
        aoConcluir(await enviarDecisao(decisao, dados));
        return;
      }
      // Com "Não", não vão valor nem vencimento (V1).
      const resposta =
        tipo === "falta"
          ? await marcarFalta(agendamento.id, decisao, dados)
          : await cancelarPeloPaciente(agendamento.id, decisao, dados);
      aoConcluir({
        mensagem: decisao ? `${textos.feito} Cobrança criada.` : textos.feito,
        google: [resposta.google],
      });
    } catch (falha) {
      setErroApi(comoErroApi(falha));
      setEnviando(false);
    }
  }

  const erros = { ...errosPorCampo(erroApi), ...errosLocais };
  return (
    <Dialog open onClose={enviando ? undefined : aoFechar} aria-labelledby="dialogo-decisao-titulo" maxWidth="xs" fullWidth>
      <Box component="form" onSubmit={enviar} noValidate>
        <DialogTitle id="dialogo-decisao-titulo">{textos.titulo}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {erroSugestao && <Alert severity="error">{erroSugestao}</Alert>}
            {erroApi && <Alert severity="error">{erroApi.detalhe}</Alert>}
            {!sugestao && !erroSugestao ? (
              <Carregando />
            ) : (
              sugestao && (
                <>
                  <FormControl>
                    <FormLabel id="decisao-cobrar">Cobrar este atendimento?</FormLabel>
                    <RadioGroup
                      row
                      aria-labelledby="decisao-cobrar"
                      value={decisao === null ? "" : String(decisao)}
                      onChange={(evento) => setCobrar(evento.target.value === "true")}
                    >
                      <FormControlLabel value="true" control={<Radio />} label="Sim" />
                      <FormControlLabel value="false" control={<Radio />} label="Não" />
                    </RadioGroup>
                    <Typography variant="body2" color="text.secondary">
                      Sugestão: {sugerido ? "cobrar" : "não cobrar"}. {motivo}
                    </Typography>
                  </FormControl>
                  {decisao && (
                    <CamposCobranca
                      idBase="decisao"
                      valor={valorDoCampo}
                      aoMudarValor={setValor}
                      vencimento={vencimento}
                      aoMudarVencimento={setVencimento}
                      erros={erros}
                      valorObrigatorio={valorObrigatorio}
                    />
                  )}
                  <Alert severity="warning">{AVISO_DEFINITIVO}</Alert>
                </>
              )
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={aoFechar} disabled={enviando}>
            Voltar
          </Button>
          <Button type="submit" variant="contained" color="error" disabled={enviando || decisao === null}>
            {enviando ? "Salvando..." : textos.botao}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
