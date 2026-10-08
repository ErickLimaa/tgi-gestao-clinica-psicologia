// Primeiro acesso com senha provisória (DF6-3). Aparece no lugar de todo o
// sistema, sem menu, logo depois do login ou quando o backend responde 403 de
// senha provisória. Só a nova senha e a confirmação: o login recém-feito já
// comprovou a senha provisória, e o backend não a pede de novo. "Sair"
// continua disponível.

import { useState } from "react";
import type { FormEvent } from "react";
import { Alert, Box, Button, Stack, Typography } from "@mui/material";

import { ErroApi, MENSAGEM_GENERICA } from "../api/cliente";
import { trocarPropriaSenha } from "../api/usuarios";
import { useMensagens } from "../componentes/Mensagens";
import { MARCA } from "../marca";
import { CampoSenha } from "./CampoSenha";
import { useAuth } from "./ContextoAuth";
import { MENSAGEM_SENHAS_DIFERENTES, RegrasSenha } from "./RegrasSenha";

export const MENSAGEM_SENHA_CRIADA = "Senha criada.";

export function TelaCrieSuaSenha() {
  const { usuario, sair, concluirTrocaDeSenha } = useAuth();
  const { sucesso } = useMensagens();
  const [nova, setNova] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [faltando, setFaltando] = useState(false);
  const [diferentes, setDiferentes] = useState(false);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    const incompleto = !nova || !confirmacao;
    setFaltando(incompleto);
    setDiferentes(Boolean(nova && confirmacao && nova !== confirmacao));
    if (incompleto || nova !== confirmacao) {
      return;
    }
    setEnviando(true);
    try {
      await trocarPropriaSenha(null, nova);
      sucesso(MENSAGEM_SENHA_CRIADA);
      concluirTrocaDeSenha();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA));
      setEnviando(false);
    }
  }

  const erroDaNova = erro?.mensagemDoCampo("senha_nova");

  return (
    <Box
      component="main"
      sx={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", px: 2, py: 6 }}
    >
      <Box sx={{ width: "100%", maxWidth: 420 }}>
        <Box
          component="img"
          src={MARCA.logo}
          alt={`${MARCA.nome}: ${MARCA.slogan}`}
          sx={{ width: "70%", maxWidth: 240, mx: "auto", mb: 4, display: "block" }}
        />
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700, mb: 1 }}>
          Crie sua senha
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          {usuario?.nome ? `${usuario.nome}, você` : "Você"} entrou com uma senha provisória. Para usar o sistema, crie a
          sua própria senha.
        </Typography>
        <Box component="form" onSubmit={enviar} noValidate>
          <Stack spacing={2.5}>
            {faltando && <Alert severity="error">Informe e confirme a nova senha.</Alert>}
            {erro && <Alert severity="error">{erro.detalhe}</Alert>}
            <CampoSenha
              id="senha_nova"
              label="Nova senha"
              autoComplete="new-password"
              value={nova}
              onChange={setNova}
              error={Boolean(erroDaNova) || (faltando && !nova)}
              helperText={erroDaNova}
              autoFocus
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
            <Button type="submit" variant="contained" size="large" disabled={enviando}>
              {enviando ? "Salvando..." : "Criar senha"}
            </Button>
            <Button onClick={sair} disabled={enviando}>
              Sair
            </Button>
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}
