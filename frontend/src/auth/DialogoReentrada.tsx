// Diálogo de reentrada (DF4-3 e DF4-6): quando a sessão expira numa tela
// clínica, a pessoa entra de novo sem sair da tela, e o salvamento é repetido.
// O e-mail vem preenchido e travado, para outra pessoa não salvar o texto com a
// própria conta. Fechar sem entrar avisa que o texto não salvo será perdido.

import { useState } from "react";
import type { FormEvent } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField } from "@mui/material";

import { ErroApi, MENSAGEM_GENERICA } from "../api/cliente";
import { CampoSenha } from "./CampoSenha";

export const AVISO_TEXTO_PERDIDO = "O texto não salvo será perdido. Deseja sair mesmo assim?";

interface Props {
  email: string;
  mensagem: string;
  /**
   * Telas clínicas: "Entrar e salvar" e a confirmação antes de sair, porque o texto
   * se perde. Nas outras: "Entrar e continuar" e "Sair" direto (F8, DF8-8).
   */
  clinico?: boolean;
  /** Faz o login; se falhar, o erro aparece no diálogo. */
  aoEntrar: (senha: string) => Promise<void>;
  aoDesistir: () => void;
}

export function DialogoReentrada({ email, mensagem, clinico = true, aoEntrar, aoDesistir }: Props) {
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [confirmandoSaida, setConfirmandoSaida] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (!senha) {
      setErro("Informe a senha.");
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      await aoEntrar(senha);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
      setEnviando(false);
    }
  }

  return (
    // Sem onClose: o diálogo só fecha pelos botões, nunca pelo Esc nem pelo fundo.
    <Dialog open aria-labelledby="dialogo-reentrada-titulo" maxWidth="xs" fullWidth>
      <Box component="form" onSubmit={enviar} noValidate>
        <DialogTitle id="dialogo-reentrada-titulo">Entrar novamente</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {confirmandoSaida ? (
              <Alert severity="warning">{AVISO_TEXTO_PERDIDO}</Alert>
            ) : (
              <>
                <Alert severity="info">{mensagem}</Alert>
                {erro && <Alert severity="error">{erro}</Alert>}
                <TextField
                  id="reentrada-email"
                  label="E-mail"
                  value={email}
                  disabled
                  fullWidth
                  slotProps={{ htmlInput: { autoComplete: "username" } }}
                />
                <CampoSenha
                  id="reentrada-senha"
                  label="Senha"
                  autoComplete="current-password"
                  value={senha}
                  onChange={setSenha}
                  autoFocus
                />
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          {confirmandoSaida ? (
            <>
              <Button onClick={() => setConfirmandoSaida(false)}>Voltar</Button>
              <Button color="error" variant="contained" onClick={aoDesistir}>
                Sair e perder o texto
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => (clinico ? setConfirmandoSaida(true) : aoDesistir())} disabled={enviando}>
                {clinico ? "Sair sem salvar" : "Sair"}
              </Button>
              <Button type="submit" variant="contained" disabled={enviando}>
                {enviando ? "Entrando..." : clinico ? "Entrar e salvar" : "Entrar e continuar"}
              </Button>
            </>
          )}
        </DialogActions>
      </Box>
    </Dialog>
  );
}
