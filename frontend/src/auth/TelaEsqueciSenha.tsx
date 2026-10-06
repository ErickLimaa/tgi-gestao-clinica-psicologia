// Pedido do link de redefinição de senha (etapa RS). Depois de enviar, mostra
// sempre a mensagem da API, que é a mesma exista ou não o e-mail: a tela nunca
// indica se o e-mail tem conta no sistema.

import { useState } from "react";
import type { FormEvent } from "react";
import { Link as LinkDoRoteador } from "react-router";
import { Alert, Box, Button, InputAdornment, Link, Stack, TextField, Typography } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";

import { pedirRedefinicao } from "../api/auth";
import { ErroApi, MENSAGEM_GENERICA } from "../api/cliente";
import { MARCA } from "../marca";

export function TelaEsqueciSenha() {
  const [email, setEmail] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [faltando, setFaltando] = useState(false);
  const [mensagem, setMensagem] = useState<string | null>(null);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    if (!email.trim()) {
      setFaltando(true);
      return;
    }
    setFaltando(false);
    setEnviando(true);
    try {
      const resposta = await pedirRedefinicao(email);
      setMensagem(resposta.mensagem);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Box
      component="main"
      sx={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", px: 2, py: 6 }}
    >
      <Box sx={{ width: "100%", maxWidth: 400 }}>
        <Box
          component="img"
          src={MARCA.logo}
          alt={`${MARCA.nome}: ${MARCA.slogan}`}
          sx={{ width: "70%", maxWidth: 240, mx: "auto", mb: 4, display: "block" }}
        />
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700, mb: 1 }}>
          Esqueci minha senha
        </Typography>

        {mensagem ? (
          <Stack spacing={3}>
            <Alert severity="success">{mensagem}</Alert>
            <Button component={LinkDoRoteador} to="/login" variant="contained" startIcon={<ArrowBackIcon />}>
              Voltar ao login
            </Button>
          </Stack>
        ) : (
          <>
            <Typography color="text.secondary" sx={{ mb: 3 }}>
              Informe o e-mail do seu cadastro. Enviaremos um link para você criar uma nova senha.
            </Typography>
            <Box component="form" onSubmit={enviar} noValidate>
              <Stack spacing={2.5}>
                {faltando && <Alert severity="error">Informe o e-mail.</Alert>}
                {erro && <Alert severity="error">{erro.detalhe}</Alert>}
                <TextField
                  label="E-mail"
                  type="email"
                  id="email"
                  name="email"
                  autoComplete="username"
                  value={email}
                  onChange={(evento) => setEmail(evento.target.value)}
                  error={Boolean(erro?.mensagemDoCampo("email")) || (faltando && !email.trim())}
                  helperText={erro?.mensagemDoCampo("email")}
                  fullWidth
                  autoFocus
                  slotProps={{
                    input: {
                      startAdornment: (
                        <InputAdornment position="start">
                          <EmailOutlinedIcon color="action" />
                        </InputAdornment>
                      ),
                    },
                  }}
                />
                <Button type="submit" variant="contained" size="large" disabled={enviando}>
                  {enviando ? "Enviando..." : "Enviar link"}
                </Button>
                <Link component={LinkDoRoteador} to="/login" variant="body2" underline="hover" sx={{ textAlign: "center" }}>
                  Voltar ao login
                </Link>
              </Stack>
            </Box>
          </>
        )}
      </Box>
    </Box>
  );
}
