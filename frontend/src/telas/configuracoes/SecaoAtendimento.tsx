// Configuração de atendimento do psicólogo: duração da sessão, antecedência
// para cancelamento e o que cobrar. Salvar envia o atualizado_em lido; no 409,
// a tela relê e, se outra pessoa alterou, recarrega com o aviso (DF2-5).
// Sem configuração (psicólogo anterior à Etapa 4), o PUT a cria (D-E4-2).

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  Grid,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { obterConfiguracao, salvarConfiguracao } from "../../api/configuracao";
import type { ConfiguracaoAtendimento } from "../../api/tipos";
import { useMensagens } from "../../componentes/Mensagens";
import { RodapeDoCartao } from "../../componentes/RodapeDoCartao";

export const MENSAGEM_CONFIGURACAO_ALTERADA =
  "Outra pessoa alterou esta configuração. Os dados foram recarregados.";

interface Formulario {
  duracao: string;
  antecedencia: string;
  cobraFalta: boolean;
  cobraTardio: boolean;
}

// Os mesmos valores com que o backend cria a configuração (D-E4-2).
const PADRAO: Formulario = { duracao: "60", antecedencia: "3", cobraFalta: true, cobraTardio: true };

function paraFormulario(configuracao: ConfiguracaoAtendimento): Formulario {
  return {
    duracao: String(configuracao.duracao_sessao_minutos),
    antecedencia: String(configuracao.antecedencia_cancelamento_horas),
    cobraFalta: configuracao.cobra_falta,
    cobraTardio: configuracao.cobra_cancelamento_tardio,
  };
}

const ehInteiro = (valor: string) => /^\d+$/.test(valor.trim());

export function SecaoAtendimento({ psicologoId }: { psicologoId: string }) {
  const { sucesso } = useMensagens();
  const [carregando, setCarregando] = useState(true);
  const [atualizadoEm, setAtualizadoEm] = useState<string | null>(null);
  const [form, setForm] = useState<Formulario>(PADRAO);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [invalidos, setInvalidos] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    const controle = new AbortController();
    setCarregando(true);
    setErroCarga(null);
    setErro(null);
    setAviso(null);
    setInvalidos({});
    obterConfiguracao(psicologoId, controle.signal)
      .then((configuracao) => {
        setForm(configuracao ? paraFormulario(configuracao) : PADRAO);
        setAtualizadoEm(configuracao?.atualizado_em ?? null);
        setCarregando(false);
      })
      .catch((falha) => {
        if (!controle.signal.aborted) {
          setErroCarga(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
          setCarregando(false);
        }
      });
    return () => controle.abort();
  }, [psicologoId]);

  /** No 409, relê: se o atualizado_em mudou, foi outra pessoa (DF2-5). */
  async function recarregarSeAlterado(): Promise<boolean> {
    try {
      const atual = await obterConfiguracao(psicologoId);
      if (!atual || atual.atualizado_em === atualizadoEm) {
        return false;
      }
      setForm(paraFormulario(atual));
      setAtualizadoEm(atual.atualizado_em);
      setAviso(MENSAGEM_CONFIGURACAO_ALTERADA);
      return true;
    } catch {
      return false;
    }
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setAviso(null);
    const locais: Record<string, string> = {};
    if (!ehInteiro(form.duracao)) {
      locais.duracao_sessao_minutos = "Informe a duração em minutos, só com números.";
    }
    if (!ehInteiro(form.antecedencia)) {
      locais.antecedencia_cancelamento_horas = "Informe a antecedência em horas, só com números.";
    }
    setInvalidos(locais);
    if (Object.keys(locais).length > 0) {
      return;
    }
    setSalvando(true);
    try {
      const salva = await salvarConfiguracao(psicologoId, {
        duracao_sessao_minutos: Number(form.duracao),
        antecedencia_cancelamento_horas: Number(form.antecedencia),
        cobra_falta: form.cobraFalta,
        cobra_cancelamento_tardio: form.cobraTardio,
        ...(atualizadoEm ? { atualizado_em: atualizadoEm } : {}),
      });
      setForm(paraFormulario(salva));
      setAtualizadoEm(salva.atualizado_em);
      sucesso("Configuração salva.");
    } catch (falha) {
      const erroApi = falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA);
      if (!(erroApi.status === 409 && (await recarregarSeAlterado()))) {
        setErro(erroApi);
      }
    } finally {
      setSalvando(false);
    }
  }

  const erroDo = (campo: string) => invalidos[campo] ?? erro?.mensagemDoCampo(campo);

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} role="region" aria-label="Atendimento">
      <Typography variant="h6" component="h2" gutterBottom>
        Atendimento
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Usadas na sugestão de cobrança da falta e do cancelamento pelo paciente.
      </Typography>
      {carregando && <CircularProgress size={24} aria-label="Carregando a configuração" />}
      {erroCarga && <Alert severity="error">{erroCarga}</Alert>}
      {!carregando && !erroCarga && (
        <Box component="form" onSubmit={salvar} noValidate>
          <Stack spacing={2}>
            {aviso && <Alert severity="warning">{aviso}</Alert>}
            {erro && <Alert severity="error">{erro.detalhe}</Alert>}
            {atualizadoEm === null && (
              <Alert severity="info">
                Este psicólogo ainda não tem configuração salva. Os valores abaixo são os padrões; salve para
                gravá-los.
              </Alert>
            )}
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  id="duracao_sessao_minutos"
                  label="Duração da sessão (minutos)"
                  inputMode="numeric"
                  fullWidth
                  value={form.duracao}
                  onChange={(evento) => setForm({ ...form, duracao: evento.target.value })}
                  error={Boolean(erroDo("duracao_sessao_minutos"))}
                  helperText={erroDo("duracao_sessao_minutos")}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  id="antecedencia_cancelamento_horas"
                  label="Antecedência para cancelamento (horas)"
                  inputMode="numeric"
                  fullWidth
                  value={form.antecedencia}
                  onChange={(evento) => setForm({ ...form, antecedencia: evento.target.value })}
                  error={Boolean(erroDo("antecedencia_cancelamento_horas"))}
                  helperText={
                    erroDo("antecedencia_cancelamento_horas") ??
                    "Cancelamento com menos tempo que isso até o início é tardio."
                  }
                />
              </Grid>
            </Grid>
            <Box>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={form.cobraFalta}
                    onChange={(evento) => setForm({ ...form, cobraFalta: evento.target.checked })}
                  />
                }
                label="Cobrar falta"
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={form.cobraTardio}
                    onChange={(evento) => setForm({ ...form, cobraTardio: evento.target.checked })}
                  />
                }
                label="Cobrar cancelamento tardio"
              />
            </Box>
          </Stack>
          <RodapeDoCartao>
            <Button type="submit" variant="contained" disabled={salvando}>
              {salvando ? "Salvando..." : "Salvar atendimento"}
            </Button>
          </RodapeDoCartao>
        </Box>
      )}
    </Paper>
  );
}
