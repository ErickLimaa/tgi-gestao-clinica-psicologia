// Redefinir a senha de outra pessoa (F6). A senha nova é provisória (DF6-3):
// a pessoa cria a própria no próximo acesso. O sistema não envia a senha por
// e-mail; o administrador a entrega como a clínica preferir.

import { useState } from "react";
import type { FormEvent } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import type { Usuario } from "../../api/tipos";
import { redefinirSenhaDoUsuario } from "../../api/usuarios";
import { CampoSenha } from "../../auth/CampoSenha";
import { MENSAGEM_SENHAS_DIFERENTES, RegrasSenha } from "../../auth/RegrasSenha";

export const AVISO_REDEFINICAO = "A pessoa vai criar a própria senha no próximo acesso.";

interface Props {
  usuario: Usuario;
  aoConcluir: () => void;
  aoFechar: () => void;
}

export function DialogoRedefinirSenha({ usuario, aoConcluir, aoFechar }: Props) {
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [faltando, setFaltando] = useState(false);
  const [diferentes, setDiferentes] = useState(false);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setFaltando(!senha || !confirmacao);
    setDiferentes(Boolean(senha && confirmacao && senha !== confirmacao));
    if (!senha || !confirmacao || senha !== confirmacao) {
      return;
    }
    setEnviando(true);
    try {
      await redefinirSenhaDoUsuario(usuario.id, senha);
      aoConcluir();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA));
      setEnviando(false);
    }
  }

  const erroDaSenha = erro?.mensagemDoCampo("senha_nova");

  return (
    <Dialog open onClose={enviando ? undefined : aoFechar} aria-labelledby="dialogo-senha-titulo" maxWidth="xs" fullWidth>
      <Box component="form" onSubmit={salvar} noValidate>
        <DialogTitle id="dialogo-senha-titulo">Redefinir senha</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography>
              Nova senha provisória para <strong>{usuario.nome}</strong>.
            </Typography>
            {faltando && <Alert severity="error">Informe e confirme a senha provisória.</Alert>}
            {erro && <Alert severity="error">{erro.detalhe}</Alert>}
            <CampoSenha
              id="senha_nova"
              label="Senha provisória"
              autoComplete="new-password"
              value={senha}
              onChange={setSenha}
              error={Boolean(erroDaSenha) || (faltando && !senha)}
              helperText={erroDaSenha}
            />
            <CampoSenha
              id="confirmacao"
              label="Confirmar senha provisória"
              autoComplete="new-password"
              value={confirmacao}
              onChange={setConfirmacao}
              error={diferentes || (faltando && !confirmacao)}
              helperText={diferentes ? MENSAGEM_SENHAS_DIFERENTES : undefined}
            />
            <RegrasSenha />
            <Alert severity="info">{AVISO_REDEFINICAO}</Alert>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={aoFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" disabled={enviando}>
            {enviando ? "Salvando..." : "Redefinir senha"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
