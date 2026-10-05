import { Typography } from "@mui/material";

import { useAuth } from "../../auth/ContextoAuth";
import { ROTULO_PERFIL } from "../../auth/permissoes";

export function TelaInicio() {
  const { usuario } = useAuth();
  if (!usuario) {
    return null;
  }
  return (
    <>
      <Typography variant="h4" component="h1" gutterBottom>
        Olá, {usuario.nome}.
      </Typography>
      <Typography color="text.secondary">
        Você entrou como {ROTULO_PERFIL[usuario.perfil]}
        {usuario.acesso_administrativo ? ", com acesso administrativo" : ""}.
      </Typography>
    </>
  );
}
