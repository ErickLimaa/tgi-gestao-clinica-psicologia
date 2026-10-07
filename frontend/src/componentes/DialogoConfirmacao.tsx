// Diálogo de confirmação genérico, para ações como desativar e excluir. Quem
// chama faz a requisição em aoConfirmar; enquanto ela corre, os botões ficam
// desligados. O erro do backend aparece dentro do próprio diálogo.

import type { ReactNode } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Stack,
} from "@mui/material";

interface Props {
  aberto: boolean;
  titulo: string;
  mensagem: ReactNode;
  rotuloConfirmar: string;
  /** Ação destrutiva, como excluir, usa a cor de erro no botão. */
  perigoso?: boolean;
  ocupado?: boolean;
  /** Detalhe do erro do backend, mostrado no diálogo. */
  erro?: string | null;
  /** Só o botão "Fechar", como depois de um erro que encerra a ação. */
  somenteFechar?: boolean;
  aoConfirmar: () => void;
  aoCancelar: () => void;
}

export function DialogoConfirmacao({
  aberto,
  titulo,
  mensagem,
  rotuloConfirmar,
  perigoso = false,
  ocupado = false,
  erro,
  somenteFechar = false,
  aoConfirmar,
  aoCancelar,
}: Props) {
  return (
    <Dialog
      open={aberto}
      onClose={ocupado ? undefined : aoCancelar}
      aria-labelledby="dialogo-confirmacao-titulo"
      maxWidth="xs"
      fullWidth
    >
      <DialogTitle id="dialogo-confirmacao-titulo">{titulo}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <DialogContentText component="div">{mensagem}</DialogContentText>
          {erro && <Alert severity="error">{erro}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        {somenteFechar ? (
          <Button onClick={aoCancelar}>Fechar</Button>
        ) : (
          <>
            <Button onClick={aoCancelar} disabled={ocupado}>
              Cancelar
            </Button>
            <Button
              variant="contained"
              color={perigoso ? "error" : "primary"}
              onClick={aoConfirmar}
              disabled={ocupado}
            >
              {rotuloConfirmar}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
