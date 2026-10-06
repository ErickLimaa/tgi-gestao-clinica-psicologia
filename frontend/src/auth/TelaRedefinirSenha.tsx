// Criação da nova senha pelo link do e-mail (etapa RS).
//
// O token vem no fragmento do endereço (/redefinir-senha#token=...), que o
// navegador nunca envia ao servidor. A tela lê o token uma vez, guarda só na
// memória e logo tira o fragmento da barra de endereço, sem recarregar a
// página: assim ele não aparece para quem olhar a tela nem volta pelo botão
// "voltar". O histórico global do navegador ainda registra a visita ao link
// (limitação conhecida, no CLAUDE.md); o uso único e os 30 minutos limitam o risco.

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link as LinkDoRoteador, useLocation, useNavigate } from "react-router";
import { Alert, Box, Button, Link, Stack, Typography } from "@mui/material";

import { redefinirSenha } from "../api/auth";
import { ErroApi, MENSAGEM_GENERICA } from "../api/cliente";
import { MARCA } from "../marca";
import { CampoSenha } from "./CampoSenha";
import type { EstadoLogin } from "./ContextoAuth";
import { RegrasSenha } from "./RegrasSenha";

export const MENSAGEM_SENHA_ALTERADA = "Senha alterada. Entre com a nova senha.";
const MENSAGEM_SEM_TOKEN = "O link de redefinição é inválido ou expirou. Peça um novo.";
const MENSAGEM_SENHAS_DIFERENTES = "As senhas não são iguais.";

function tokenDoFragmento(fragmento: string): string | null {
  const token = new URLSearchParams(fragmento.replace(/^#/, "")).get("token");
  return token?.trim() || null;
}

export function TelaRedefinirSenha() {
  const local = useLocation();
  const navegar = useNavigate();
  const [token] = useState(() => tokenDoFragmento(local.hash));
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [faltando, setFaltando] = useState(false);
  const [diferentes, setDiferentes] = useState(false);

  useEffect(() => {
    if (local.hash) {
      navegar(local.pathname, { replace: true });
    }
  }, [local.hash, local.pathname, navegar]);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setFaltando(!senha || !confirmacao);
    setDiferentes(Boolean(senha && confirmacao && senha !== confirmacao));
    if (!token || !senha || !confirmacao || senha !== confirmacao) {
      return;
    }
    setEnviando(true);
    try {
      await redefinirSenha(token, senha);
      const estado: EstadoLogin = { mensagem: MENSAGEM_SENHA_ALTERADA };
      navegar("/login", { replace: true, state: estado });
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA));
      setEnviando(false);
    }
  }

  // 422 sem campo destacado é o link recusado: só um link novo resolve.
  const erroDaSenha = erro?.mensagemDoCampo("senha_nova");
  const linkRecusado = !token || (erro?.status === 422 && !erroDaSenha);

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
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700, mb: 3 }}>
          Criar nova senha
        </Typography>

        {!token ? (
          <Stack spacing={2.5}>
            <Alert severity="error">{MENSAGEM_SEM_TOKEN}</Alert>
            <LinkPedirNovo />
          </Stack>
        ) : (
          <Box component="form" onSubmit={enviar} noValidate>
            <Stack spacing={2.5}>
              {faltando && <Alert severity="error">Informe e confirme a nova senha.</Alert>}
              {erro && <Alert severity="error">{erro.detalhe}</Alert>}
              {linkRecusado && <LinkPedirNovo />}
              <CampoSenha
                id="senha_nova"
                label="Nova senha"
                autoComplete="new-password"
                value={senha}
                onChange={setSenha}
                error={Boolean(erroDaSenha) || (faltando && !senha)}
                helperText={erroDaSenha}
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
                {enviando ? "Salvando..." : "Salvar nova senha"}
              </Button>
              <Link component={LinkDoRoteador} to="/login" variant="body2" underline="hover" sx={{ textAlign: "center" }}>
                Voltar ao login
              </Link>
            </Stack>
          </Box>
        )}
      </Box>
    </Box>
  );
}

function LinkPedirNovo() {
  return (
    <Link component={LinkDoRoteador} to="/esqueci-senha" underline="hover">
      Pedir um novo link
    </Link>
  );
}
