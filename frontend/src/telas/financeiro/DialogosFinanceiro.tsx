// Diálogos das ações da cobrança (F5): registrar e corrigir pagamento, alterar
// valor ou vencimento e cancelar. A tela só ajuda: saldo, data futura, valor
// abaixo do pago e quem pode o quê são do backend, que dá o detalhe.

import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { errosPorCampo } from "../../api/errosDeCampo";
import {
  alterarCobranca,
  cancelarCobranca,
  corrigirPagamento,
  obterCobranca,
  registrarPagamento,
} from "../../api/financeiro";
import type { CobrancaDetalhe, FormaPagamento, MotivoCancelamentoCobranca, PagamentoDetalhado } from "../../api/tipos";
import { dataParaApi, hojeNaClinica } from "../../utilitarios/datas";
import { formatarDinheiro, valorParaApi, valorParaCampo } from "../../utilitarios/dinheiro";
import { FORMAS_PAGAMENTO, MOTIVOS_CANCELAMENTO_COBRANCA } from "./situacao";

export const AVISO_CANCELAMENTO_DEFINITIVO = "O cancelamento é definitivo. Valor errado se corrige com Alterar valor.";
export const EXPLICA_CORRECAO =
  "Só a data e a forma podem ser corrigidas. Se o valor estiver errado, exclua o pagamento e registre de novo.";
export const COBRANCA_ALTERADA = "Outra pessoa alterou esta cobrança. Os dados foram recarregados.";

function comoErroApi(falha: unknown): ErroApi {
  return falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA);
}

interface Concluir {
  aoConcluir: (mensagem: string) => void;
  aoFechar: () => void;
}

function Moldura({
  titulo,
  id,
  enviando,
  rotuloEnviar,
  rotuloFechar = "Cancelar",
  perigoso,
  aoEnviar,
  aoFechar,
  children,
}: {
  titulo: string;
  id: string;
  enviando: boolean;
  rotuloEnviar: string;
  rotuloFechar?: string;
  perigoso?: boolean;
  aoEnviar: (evento: FormEvent) => void;
  aoFechar: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onClose={enviando ? undefined : aoFechar} aria-labelledby={id} maxWidth="xs" fullWidth>
      <Box component="form" onSubmit={aoEnviar} noValidate>
        <DialogTitle id={id}>{titulo}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {children}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={aoFechar} disabled={enviando}>
            {rotuloFechar}
          </Button>
          <Button type="submit" variant="contained" color={perigoso ? "error" : "primary"} disabled={enviando}>
            {enviando ? "Salvando..." : rotuloEnviar}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function CampoData({
  id,
  rotulo,
  valor,
  aoMudar,
  erro,
  semFuturo,
  required,
}: {
  id: string;
  rotulo: string;
  valor: Dayjs | null;
  aoMudar: (data: Dayjs | null) => void;
  erro?: string;
  semFuturo?: boolean;
  required?: boolean;
}) {
  return (
    <DatePicker
      label={rotulo}
      value={valor}
      onChange={aoMudar}
      maxDate={semFuturo ? dayjs(hojeNaClinica()) : undefined}
      slotProps={{ textField: { id, name: id, required, error: Boolean(erro), helperText: erro, fullWidth: true } }}
    />
  );
}

function CampoForma({ valor, aoMudar, erro }: { valor: FormaPagamento | ""; aoMudar: (forma: FormaPagamento) => void; erro?: string }) {
  return (
    <TextField
      id="pagamento-forma"
      label="Forma de pagamento"
      select
      required
      value={valor}
      onChange={(evento) => aoMudar(evento.target.value as FormaPagamento)}
      error={Boolean(erro)}
      helperText={erro}
    >
      {FORMAS_PAGAMENTO.map(({ valor: forma, rotulo }) => (
        <MenuItem key={forma} value={forma}>
          {rotulo}
        </MenuItem>
      ))}
    </TextField>
  );
}

/** Confere a data do pagamento: obrigatória, válida e sem data futura (D-E8-4). */
function erroDaData(data: Dayjs | null): string | undefined {
  if (!data) {
    return "Informe a data do pagamento.";
  }
  if (!data.isValid()) {
    return "Informe uma data válida.";
  }
  return dataParaApi(data) > hojeNaClinica() ? "A data do pagamento não pode estar no futuro." : undefined;
}

// --------------------------------------------------------------------------
// Registrar pagamento
// --------------------------------------------------------------------------

export function DialogoRegistrarPagamento({ cobranca, aoConcluir, aoFechar }: Concluir & { cobranca: CobrancaDetalhe }) {
  // Valor preenchido com o saldo, editável.
  const [valor, setValor] = useState(valorParaCampo(cobranca.saldo));
  const [data, setData] = useState<Dayjs | null>(() => dayjs(hojeNaClinica()));
  const [forma, setForma] = useState<FormaPagamento | "">("");
  const [errosLocais, setErrosLocais] = useState<Record<string, string>>({});
  const [erroApi, setErroApi] = useState<ErroApi | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const erros: Record<string, string> = {};
    const convertido = valorParaApi(valor);
    if (!convertido.ok) {
      erros.valor = convertido.mensagem;
    } else if (convertido.valor === null || convertido.valor === "0.00") {
      erros.valor = "Informe o valor do pagamento.";
    }
    const erroData = erroDaData(data);
    if (erroData) {
      erros.data_pagamento = erroData;
    }
    if (!forma) {
      erros.forma_pagamento = "Escolha a forma de pagamento.";
    }
    setErrosLocais(erros);
    setErroApi(null);
    if (Object.keys(erros).length > 0 || !convertido.ok || convertido.valor === null) {
      return;
    }
    setEnviando(true);
    try {
      await registrarPagamento(cobranca.id, {
        valor: convertido.valor,
        data_pagamento: dataParaApi(data as Dayjs),
        forma_pagamento: forma as FormaPagamento,
      });
      aoConcluir("Pagamento registrado.");
    } catch (falha) {
      setErroApi(comoErroApi(falha));
      setEnviando(false);
    }
  }

  const erros = { ...errosPorCampo(erroApi), ...errosLocais };
  return (
    <Moldura titulo="Registrar pagamento" id="dialogo-registrar-pagamento" enviando={enviando} rotuloEnviar="Registrar" aoEnviar={enviar} aoFechar={aoFechar}>
      {erroApi && <Alert severity="error">{erroApi.detalhe}</Alert>}
      <Typography variant="body2" color="text.secondary">
        Saldo da cobrança: {formatarDinheiro(cobranca.saldo)}
      </Typography>
      <TextField
        id="pagamento-valor"
        label="Valor"
        required
        value={valor}
        onChange={(evento) => setValor(evento.target.value)}
        error={Boolean(erros.valor)}
        helperText={erros.valor ?? "Em reais, como 150 ou 150,50."}
        slotProps={{ htmlInput: { inputMode: "decimal" } }}
      />
      <CampoData id="pagamento-data" rotulo="Data do pagamento" valor={data} aoMudar={setData} erro={erros.data_pagamento} semFuturo required />
      <CampoForma valor={forma} aoMudar={setForma} erro={erros.forma_pagamento} />
    </Moldura>
  );
}

// --------------------------------------------------------------------------
// Corrigir pagamento
// --------------------------------------------------------------------------

export function DialogoCorrigirPagamento({ pagamento, aoConcluir, aoFechar }: Concluir & { pagamento: PagamentoDetalhado }) {
  const [data, setData] = useState<Dayjs | null>(() => dayjs(pagamento.data_pagamento));
  const [forma, setForma] = useState<FormaPagamento | "">(pagamento.forma_pagamento);
  const [errosLocais, setErrosLocais] = useState<Record<string, string>>({});
  const [erroApi, setErroApi] = useState<ErroApi | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const erros: Record<string, string> = {};
    const erroData = erroDaData(data);
    if (erroData) {
      erros.data_pagamento = erroData;
    }
    if (!forma) {
      erros.forma_pagamento = "Escolha a forma de pagamento.";
    }
    setErrosLocais(erros);
    setErroApi(null);
    if (Object.keys(erros).length > 0) {
      return;
    }
    setEnviando(true);
    try {
      // O valor nunca vai: só data e forma (V3).
      await corrigirPagamento(pagamento.id, {
        data_pagamento: dataParaApi(data as Dayjs),
        forma_pagamento: forma as FormaPagamento,
        atualizado_em: pagamento.atualizado_em,
      });
      aoConcluir("Pagamento corrigido.");
    } catch (falha) {
      setErroApi(comoErroApi(falha));
      setEnviando(false);
    }
  }

  const erros = { ...errosPorCampo(erroApi), ...errosLocais };
  return (
    <Moldura titulo="Corrigir pagamento" id="dialogo-corrigir-pagamento" enviando={enviando} rotuloEnviar="Salvar" aoEnviar={enviar} aoFechar={aoFechar}>
      {erroApi && <Alert severity="error">{erroApi.detalhe}</Alert>}
      <Alert severity="info">{EXPLICA_CORRECAO}</Alert>
      <Typography>Valor: {formatarDinheiro(pagamento.valor)}</Typography>
      <CampoData id="pagamento-data" rotulo="Data do pagamento" valor={data} aoMudar={setData} erro={erros.data_pagamento} semFuturo required />
      <CampoForma valor={forma} aoMudar={setForma} erro={erros.forma_pagamento} />
    </Moldura>
  );
}

// --------------------------------------------------------------------------
// Alterar valor ou vencimento
// --------------------------------------------------------------------------

export function DialogoAlterarCobranca({
  cobranca,
  modo,
  aoConcluir,
  aoFechar,
}: Concluir & { cobranca: CobrancaDetalhe; modo: "valor" | "vencimento" }) {
  const [atual, setAtual] = useState(cobranca);
  const [valor, setValor] = useState(valorParaCampo(cobranca.valor));
  const [vencimento, setVencimento] = useState<Dayjs | null>(() =>
    cobranca.data_vencimento ? dayjs(cobranca.data_vencimento) : null,
  );
  const [errosLocais, setErrosLocais] = useState<Record<string, string>>({});
  const [erroApi, setErroApi] = useState<ErroApi | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const erros: Record<string, string> = {};
    let corpo: { valor?: string; data_vencimento?: string | null } = {};
    if (modo === "valor") {
      const convertido = valorParaApi(valor);
      if (!convertido.ok) {
        erros.valor = convertido.mensagem;
      } else if (convertido.valor === null) {
        erros.valor = "Informe o valor da cobrança.";
      } else {
        corpo = { valor: convertido.valor };
      }
    } else if (vencimento && !vencimento.isValid()) {
      erros.data_vencimento = "Informe uma data válida.";
    } else {
      // Sem data, o vencimento é retirado.
      corpo = { data_vencimento: vencimento ? dataParaApi(vencimento) : null };
    }
    setErrosLocais(erros);
    setErroApi(null);
    setAviso(null);
    if (Object.keys(erros).length > 0) {
      return;
    }
    setEnviando(true);
    try {
      await alterarCobranca(atual.id, { ...corpo, atualizado_em: atual.atualizado_em });
      aoConcluir(modo === "valor" ? "Valor alterado." : "Vencimento alterado.");
    } catch (falha) {
      const erro = comoErroApi(falha);
      if (erro.status === 409 && (await recarregarSeAlterada())) {
        setEnviando(false);
        return;
      }
      setErroApi(erro);
      setEnviando(false);
    }
  }

  /** DF2-5: no 409, relê; se o atualizado_em mudou, recarrega com o aviso. */
  async function recarregarSeAlterada(): Promise<boolean> {
    try {
      const lida = await obterCobranca(atual.id);
      if (lida.atualizado_em === atual.atualizado_em) {
        return false;
      }
      setAtual(lida);
      setValor(valorParaCampo(lida.valor));
      setVencimento(lida.data_vencimento ? dayjs(lida.data_vencimento) : null);
      setAviso(COBRANCA_ALTERADA);
      return true;
    } catch {
      return false;
    }
  }

  const erros = { ...errosPorCampo(erroApi), ...errosLocais };
  return (
    <Moldura
      titulo={modo === "valor" ? "Alterar valor" : "Alterar vencimento"}
      id="dialogo-alterar-cobranca"
      enviando={enviando}
      rotuloEnviar="Salvar"
      aoEnviar={enviar}
      aoFechar={aoFechar}
    >
      {aviso && <Alert severity="warning">{aviso}</Alert>}
      {erroApi && <Alert severity="error">{erroApi.detalhe}</Alert>}
      {modo === "valor" ? (
        <>
          <Typography variant="body2" color="text.secondary">
            Já pago: {formatarDinheiro(atual.total_pago)}
          </Typography>
          <TextField
            id="cobranca-valor"
            label="Valor da cobrança"
            required
            value={valor}
            onChange={(evento) => setValor(evento.target.value)}
            error={Boolean(erros.valor)}
            helperText={erros.valor ?? "Em reais, como 150 ou 150,50."}
            slotProps={{ htmlInput: { inputMode: "decimal" } }}
          />
        </>
      ) : (
        <CampoData
          id="cobranca-vencimento"
          rotulo="Vencimento"
          valor={vencimento}
          aoMudar={setVencimento}
          erro={erros.data_vencimento}
        />
      )}
    </Moldura>
  );
}

// --------------------------------------------------------------------------
// Cancelar cobrança
// --------------------------------------------------------------------------

export function DialogoCancelarCobranca({ cobranca, aoConcluir, aoFechar }: Concluir & { cobranca: CobrancaDetalhe }) {
  const [motivo, setMotivo] = useState<MotivoCancelamentoCobranca | "">("");
  const [erroMotivo, setErroMotivo] = useState<string | undefined>();
  const [erroApi, setErroApi] = useState<ErroApi | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErroApi(null);
    if (!motivo) {
      setErroMotivo("Escolha o motivo.");
      return;
    }
    setErroMotivo(undefined);
    setEnviando(true);
    try {
      await cancelarCobranca(cobranca.id, motivo);
      aoConcluir("Cobrança cancelada.");
    } catch (falha) {
      setErroApi(comoErroApi(falha));
      setEnviando(false);
    }
  }

  return (
    <Moldura
      titulo="Cancelar cobrança"
      id="dialogo-cancelar-cobranca"
      enviando={enviando}
      rotuloEnviar="Cancelar cobrança"
      rotuloFechar="Voltar"
      perigoso
      aoEnviar={enviar}
      aoFechar={aoFechar}
    >
      {erroApi && <Alert severity="error">{erroApi.detalhe}</Alert>}
      <TextField
        id="cobranca-motivo"
        label="Motivo"
        select
        required
        value={motivo}
        onChange={(evento) => setMotivo(evento.target.value as MotivoCancelamentoCobranca)}
        error={Boolean(erroMotivo)}
        helperText={erroMotivo}
      >
        {MOTIVOS_CANCELAMENTO_COBRANCA.map(({ valor, rotulo }) => (
          <MenuItem key={valor} value={valor}>
            {rotulo}
          </MenuItem>
        ))}
      </TextField>
      <Alert severity="warning">{AVISO_CANCELAMENTO_DEFINITIVO}</Alert>
    </Moldura>
  );
}
