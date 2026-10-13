// Minha conta (DF6-1): os dados do usuário logado, só leitura, e a troca da
// própria senha. Os dados vêm do ContextoAuth (login ou renovação), sem
// requisição a mais.

import { useState } from "react";
import type { FormEvent } from "react";
import { Alert, Box, Button, Grid, Paper, Stack, Typography } from "@mui/material";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { trocarPropriaSenha } from "../../api/usuarios";
import { CampoSenha } from "../../auth/CampoSenha";
import { useAuth } from "../../auth/ContextoAuth";
import { ROTULO_PERFIL } from "../../auth/permissoes";
import { MENSAGEM_SENHAS_DIFERENTES, RegrasSenha } from "../../auth/RegrasSenha";
import { useMensagens } from "../../componentes/Mensagens";
import { RodapeDoCartao } from "../../componentes/RodapeDoCartao";

export const MENSAGEM_SENHA_TROCADA = "Senha alterada.";

function Dado({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        {rotulo}
      </Typography>
      <Typography>{valor}</Typography>
    </Box>
  );
}

function TrocaDeSenha() {
  const { sucesso } = useMensagens();
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [faltando, setFaltando] = useState(false);
  const [diferentes, setDiferentes] = useState(false);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    const incompleto = !atual || !nova || !confirmacao;
    setFaltando(incompleto);
    setDiferentes(Boolean(nova && confirmacao && nova !== confirmacao));
    if (incompleto || nova !== confirmacao) {
      return;
    }
    setEnviando(true);
    try {
      await trocarPropriaSenha(atual, nova);
      sucesso(MENSAGEM_SENHA_TROCADA);
      setAtual("");
      setNova("");
      setConfirmacao("");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA));
    } finally {
      setEnviando(false);
    }
  }

  const erroDaNova = erro?.mensagemDoCampo("senha_nova");

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Trocar senha
      </Typography>
      <Box component="form" onSubmit={enviar} noValidate>
        <Stack spacing={2.5}>
          {faltando && <Alert severity="error">Preencha os três campos.</Alert>}
          {erro && <Alert severity="error">{erro.detalhe}</Alert>}
          <CampoSenha
            id="senha_atual"
            label="Senha atual"
            autoComplete="current-password"
            value={atual}
            onChange={setAtual}
            error={erro?.status === 401 || (faltando && !atual)}
          />
          <CampoSenha
            id="senha_nova"
            label="Nova senha"
            autoComplete="new-password"
            value={nova}
            onChange={setNova}
            error={Boolean(erroDaNova) || (faltando && !nova)}
            helperText={erroDaNova}
          />
          <CampoSenha
            id="confirmacao"
            label="Confirmar nova senha"
            autoComplete="new-password"
            value={confirmacao}
            onChange={setConfirmacao}
            error={diferentes || (faltando && !confirmacao)}
            helperText={diferentes ? MENSAGEM_SENHAS_DIFERENTES : undefined}
          />
          <RegrasSenha />
        </Stack>
        <RodapeDoCartao>
          <Button type="submit" variant="contained" disabled={enviando}>
            {enviando ? "Salvando..." : "Trocar senha"}
          </Button>
        </RodapeDoCartao>
      </Box>
    </Paper>
  );
}

export function TelaMinhaConta() {
  const { usuario } = useAuth();
  if (!usuario) {
    return null;
  }
  return (
    <Box>
      <Typography variant="h4" component="h1" sx={{ mb: 3 }}>
        Minha conta
      </Typography>
      {/* DF8-1: dados à esquerda e troca de senha à direita, a partir de telas médias. */}
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 5 }}>
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Stack spacing={2}>
              <Dado rotulo="Nome" valor={usuario.nome} />
              <Dado rotulo="E-mail" valor={usuario.email} />
              <Dado
                rotulo="Perfil"
                valor={`${ROTULO_PERFIL[usuario.perfil]}${usuario.acesso_administrativo ? ", com acesso administrativo" : ""}`}
              />
              {usuario.crp && <Dado rotulo="CRP" valor={usuario.crp} />}
            </Stack>
          </Paper>
        </Grid>
        <Grid size={{ xs: 12, md: 7 }}>
          <TrocaDeSenha />
        </Grid>
      </Grid>
    </Box>
  );
}
