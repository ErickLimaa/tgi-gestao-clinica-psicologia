// Google Calendar pela tela (DF6-4). Só aparece na configuração do próprio
// psicólogo: a integração é sempre do psicólogo logado (Etapa 10). O token do
// Google nunca chega ao frontend.

import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress, Paper, Stack, Typography } from "@mui/material";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import {
  desconectarGoogle,
  obterEstadoGoogle,
  pedirAutorizacaoGoogle,
  reenviarPendentesGoogle,
} from "../../api/integracoes";
import type { EstadoGoogle } from "../../api/tipos";
import { DialogoConfirmacao } from "../../componentes/DialogoConfirmacao";
import { useMensagens } from "../../componentes/Mensagens";
import { formatarDataHora } from "../../utilitarios/datas";
import { avisoDeFalhas, navegacaoExterna } from "./retornoGoogle";

function comoErro(falha: unknown): string {
  return falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA;
}

function textoPendentes(quantidade: number): string {
  if (quantidade === 0) {
    return "Nenhum agendamento pendente de envio.";
  }
  return quantidade === 1
    ? "1 agendamento pendente de envio."
    : `${quantidade} agendamentos pendentes de envio.`;
}

export function SecaoGoogle() {
  const { sucesso } = useMensagens();
  const [estado, setEstado] = useState<EstadoGoogle | null>(null);
  const [erroEstado, setErroEstado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [erroDesconectar, setErroDesconectar] = useState<string | null>(null);

  const carregar = useCallback((sinal?: AbortSignal) => {
    setErroEstado(null);
    obterEstadoGoogle(sinal)
      .then(setEstado)
      .catch((falha) => {
        if (!sinal?.aborted) {
          setEstado(null);
          setErroEstado(comoErro(falha));
        }
      });
  }, []);

  useEffect(() => {
    const controle = new AbortController();
    carregar(controle.signal);
    return () => controle.abort();
  }, [carregar]);

  async function conectar() {
    setErro(null);
    setAviso(null);
    setOcupado(true);
    try {
      const { url } = await pedirAutorizacaoGoogle();
      // Mesma aba: o Google volta para /configuracoes com o resultado.
      navegacaoExterna.abrir(url);
    } catch (falha) {
      setErro(comoErro(falha));
      setOcupado(false);
    }
  }

  async function reenviar() {
    setErro(null);
    setAviso(null);
    setOcupado(true);
    try {
      const resultado = await reenviarPendentesGoogle();
      sucesso(
        resultado.enviados === 1
          ? "1 agendamento enviado ao Google."
          : `${resultado.enviados} agendamentos enviados ao Google.`,
      );
      if (resultado.falhas > 0) {
        setAviso(avisoDeFalhas(resultado.falhas));
      }
      carregar();
    } catch (falha) {
      setErro(comoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  async function desconectar() {
    setErroDesconectar(null);
    setOcupado(true);
    try {
      const resultado = await desconectarGoogle();
      setConfirmando(false);
      sucesso("Google Calendar desconectado.");
      if (!resultado.revogado_no_google && resultado.motivo) {
        setAviso(resultado.motivo);
      }
      carregar();
    } catch (falha) {
      setErroDesconectar(comoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} role="region" aria-label="Google Calendar">
      <Typography variant="h6" component="h2" gutterBottom>
        Google Calendar
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Os atendimentos vão para a agenda "Clínica - Atendimentos" da sua conta Google, só com título genérico e
        horário, sem dados do paciente.
      </Typography>
      <Stack spacing={2}>
        {erroEstado && <Alert severity="info">{erroEstado}</Alert>}
        {erro && <Alert severity="error">{erro}</Alert>}
        {aviso && <Alert severity="warning">{aviso}</Alert>}
        {estado === null && !erroEstado && <CircularProgress size={24} aria-label="Carregando o estado do Google" />}
        {estado && (
          <>
            <Box>
              {estado.conectada ? (
                <Typography>
                  <strong>Conectado</strong>
                  {estado.conectada_em ? ` desde ${formatarDataHora(estado.conectada_em)}` : ""}.{" "}
                  {textoPendentes(estado.pendentes)}
                </Typography>
              ) : (
                <Typography>
                  <strong>Não conectado.</strong> Os agendamentos não são enviados ao Google.
                </Typography>
              )}
            </Box>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
              {!estado.conectada && (
                <Button variant="contained" onClick={conectar} disabled={ocupado}>
                  Conectar ao Google Calendar
                </Button>
              )}
              {estado.conectada && (
                <>
                  <Button variant="outlined" onClick={reenviar} disabled={ocupado}>
                    Reenviar pendentes
                  </Button>
                  <Button
                    color="error"
                    onClick={() => {
                      setErroDesconectar(null);
                      setConfirmando(true);
                    }}
                    disabled={ocupado}
                  >
                    Desconectar
                  </Button>
                </>
              )}
            </Box>
          </>
        )}
      </Stack>
      <DialogoConfirmacao
        aberto={confirmando}
        titulo="Desconectar o Google Calendar"
        mensagem="O sistema deixa de enviar os agendamentos ao Google. Os eventos já criados continuam na sua agenda do Google."
        rotuloConfirmar="Desconectar"
        perigoso
        ocupado={ocupado}
        erro={erroDesconectar}
        aoConfirmar={desconectar}
        aoCancelar={() => setConfirmando(false)}
      />
    </Paper>
  );
}
