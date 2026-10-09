// Configurações do psicólogo (DF6-1): atendimento, grade de horários e Google.
// O psicólogo vê a própria. Quem tem acesso administrativo escolhe qualquer
// psicólogo no seletor (V6). O Google só aparece na própria configuração,
// porque a integração é do psicólogo logado.
//
// Na volta do Google, o resultado chega no fragmento do endereço (DF6-4). A
// tela o lê uma vez, mostra a mensagem e limpa o fragmento, sem recarregar.

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Alert, Box, Grid, MenuItem, Stack, TextField, Typography } from "@mui/material";

import type { Psicologo } from "../../api/tipos";
import { listarPsicologos } from "../../api/usuarios";
import { useAuth } from "../../auth/ContextoAuth";
import { useMensagens } from "../../componentes/Mensagens";
import { GradeHorarios } from "./GradeHorarios";
import { avisoDeFalhas, lerRetornoGoogle, mensagemDeConexao } from "./retornoGoogle";
import { SecaoAtendimento } from "./SecaoAtendimento";
import { SecaoGoogle } from "./SecaoGoogle";

export function TelaConfiguracoes() {
  const { usuario } = useAuth();
  const { sucesso } = useMensagens();
  const local = useLocation();
  const navegar = useNavigate();
  const ehPsicologo = usuario?.perfil === "psicologo";
  const administrativo = Boolean(usuario?.acesso_administrativo);

  const [retorno] = useState(() => lerRetornoGoogle(local.hash));
  const [avisoGoogle, setAvisoGoogle] = useState<{ severidade: "error" | "warning"; texto: string } | null>(() => {
    if (retorno?.resultado === "erro") {
      return { severidade: "error", texto: retorno.mensagem };
    }
    if (retorno?.resultado === "conectado" && retorno.falhas > 0) {
      return { severidade: "warning", texto: avisoDeFalhas(retorno.falhas) };
    }
    return null;
  });
  const [psicologoId, setPsicologoId] = useState(ehPsicologo && usuario ? usuario.id : "");
  const [psicologos, setPsicologos] = useState<Psicologo[]>([]);
  const [erroPsicologos, setErroPsicologos] = useState<string | null>(null);

  // A volta do Google: mensagem uma vez e o fragmento sai da barra.
  useEffect(() => {
    if (retorno?.resultado === "conectado") {
      sucesso(mensagemDeConexao(retorno.enviados));
    }
  }, [retorno, sucesso]);

  useEffect(() => {
    if (local.hash) {
      navegar(`${local.pathname}${local.search}`, { replace: true });
    }
  }, [local.hash, local.pathname, local.search, navegar]);

  useEffect(() => {
    if (!administrativo) {
      return;
    }
    const controle = new AbortController();
    listarPsicologos(controle.signal)
      .then(setPsicologos)
      .catch(() => !controle.signal.aborted && setErroPsicologos("Não foi possível carregar a lista de psicólogos."));
    return () => controle.abort();
  }, [administrativo]);

  if (!usuario) {
    return null;
  }

  const propria = ehPsicologo && psicologoId === usuario.id;
  // O próprio psicólogo aparece no seletor mesmo antes da lista chegar.
  const opcoes = ehPsicologo && !psicologos.some((item) => item.id === usuario.id)
    ? [{ id: usuario.id, nome: usuario.nome }, ...psicologos]
    : psicologos;

  return (
    <Box>
      <Typography variant="h4" component="h1" sx={{ mb: 3 }}>
        Configurações
      </Typography>
      <Stack spacing={3}>
        {avisoGoogle && (
          <Alert severity={avisoGoogle.severidade} onClose={() => setAvisoGoogle(null)}>
            {avisoGoogle.texto}
          </Alert>
        )}
        {administrativo && (
          <Box sx={{ maxWidth: 420 }}>
            {erroPsicologos && <Alert severity="error">{erroPsicologos}</Alert>}
            <TextField
              id="configuracoes-psicologo"
              label="Psicólogo"
              select
              fullWidth
              value={psicologoId}
              onChange={(evento) => setPsicologoId(evento.target.value)}
            >
              {opcoes.map((psicologo) => (
                <MenuItem key={psicologo.id} value={psicologo.id}>
                  {psicologo.id === usuario.id ? `${psicologo.nome} (você)` : psicologo.nome}
                </MenuItem>
              ))}
            </TextField>
          </Box>
        )}
        {!psicologoId && (
          <Typography color="text.secondary">Escolha o psicólogo para ver a configuração e os horários.</Typography>
        )}
        {psicologoId && (
          <>
            {/* DF8-1: Atendimento e Google lado a lado; a grade ocupa a largura toda. */}
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, md: propria ? 6 : 12 }}>
                <SecaoAtendimento key={`atendimento-${psicologoId}`} psicologoId={psicologoId} />
              </Grid>
              {propria && (
                <Grid size={{ xs: 12, md: 6 }}>
                  <SecaoGoogle />
                </Grid>
              )}
            </Grid>
            <GradeHorarios key={`grade-${psicologoId}`} psicologoId={psicologoId} />
          </>
        )}
      </Stack>
    </Box>
  );
}
