// Gestão de usuários (F6), só com acesso administrativo. Os filtros ficam só
// no estado da tela, nunca no endereço. O backend impede desativar a si mesmo,
// tirar o próprio acesso administrativo e redefinir a própria senha por aqui
// (409): a tela mostra o detalhe que ele devolver. Só o perfil administrador
// mexe em usuários desse perfil (403 no backend); para os demais, a tela
// esconde as ações nessas linhas e a opção desse perfil.

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Grid,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import BlockIcon from "@mui/icons-material/Block";
import EditIcon from "@mui/icons-material/Edit";
import KeyIcon from "@mui/icons-material/Key";
import RestoreIcon from "@mui/icons-material/Restore";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import type { Perfil, Usuario } from "../../api/tipos";
import { desativarUsuario, listarUsuarios, reativarUsuario } from "../../api/usuarios";
import { useAuth } from "../../auth/ContextoAuth";
import { ROTULO_PERFIL } from "../../auth/permissoes";
import { DialogoConfirmacao } from "../../componentes/DialogoConfirmacao";
import { MenuDeAcoes } from "../../componentes/MenuDeAcoes";
import { useMensagens } from "../../componentes/Mensagens";
import { DialogoRedefinirSenha } from "./DialogoRedefinirSenha";
import { DialogoUsuario } from "./DialogoUsuario";

type FiltroSituacao = "ativos" | "inativos" | "todos";
type FiltroPerfil = Perfil | "todos";

type Dialogo =
  | { tipo: "novo" }
  | { tipo: "editar"; usuario: Usuario }
  | { tipo: "senha"; usuario: Usuario }
  | { tipo: "ativo"; usuario: Usuario };

function comoErro(falha: unknown): string {
  return falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA;
}

export function TelaUsuarios() {
  const { usuario: logado } = useAuth();
  const { sucesso } = useMensagens();
  const [situacao, setSituacao] = useState<FiltroSituacao>("ativos");
  const [perfil, setPerfil] = useState<FiltroPerfil>("todos");
  const [usuarios, setUsuarios] = useState<Usuario[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erroDialogo, setErroDialogo] = useState<string | null>(null);

  const carregar = useCallback(
    (sinal?: AbortSignal) => {
      setErro(null);
      return listarUsuarios(
        {
          ativo: situacao === "todos" ? undefined : situacao === "ativos",
          perfil: perfil === "todos" ? undefined : perfil,
        },
        sinal,
      )
        .then(setUsuarios)
        .catch((falha) => {
          if (!sinal?.aborted) {
            setErro(comoErro(falha));
            setUsuarios([]);
          }
        });
    },
    [situacao, perfil],
  );

  useEffect(() => {
    const controle = new AbortController();
    setUsuarios(null);
    void carregar(controle.signal);
    return () => controle.abort();
  }, [carregar]);

  function concluir(mensagem: string) {
    setDialogo(null);
    sucesso(mensagem);
    void carregar();
  }

  async function mudarSituacao(usuario: Usuario) {
    setErroDialogo(null);
    setOcupado(true);
    try {
      if (usuario.ativo) {
        await desativarUsuario(usuario.id);
        concluir("Usuário desativado.");
      } else {
        await reativarUsuario(usuario.id);
        concluir("Usuário reativado.");
      }
    } catch (falha) {
      setErroDialogo(comoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  const lista = usuarios ?? [];
  const ehAdministrador = logado?.perfil === "administrador";

  return (
    <Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2, mb: 3 }}>
        <Typography variant="h4" component="h1" sx={{ flexGrow: 1 }}>
          Usuários
        </Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialogo({ tipo: "novo" })}>
          Novo usuário
        </Button>
      </Box>

      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <TextField
              id="usuarios-situacao"
              label="Situação"
              select
              fullWidth
              value={situacao}
              onChange={(evento) => setSituacao(evento.target.value as FiltroSituacao)}
            >
              <MenuItem value="ativos">Ativos</MenuItem>
              <MenuItem value="inativos">Inativos</MenuItem>
              <MenuItem value="todos">Todos</MenuItem>
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <TextField
              id="usuarios-perfil"
              label="Perfil"
              select
              fullWidth
              value={perfil}
              onChange={(evento) => setPerfil(evento.target.value as FiltroPerfil)}
            >
              <MenuItem value="todos">Todos</MenuItem>
              <MenuItem value="psicologo">{ROTULO_PERFIL.psicologo}</MenuItem>
              <MenuItem value="secretaria">{ROTULO_PERFIL.secretaria}</MenuItem>
              <MenuItem value="administrador">{ROTULO_PERFIL.administrador}</MenuItem>
            </TextField>
          </Grid>
        </Grid>
      </Paper>

      {erro && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {erro}
        </Alert>
      )}
      {usuarios === null && !erro && <CircularProgress aria-label="Carregando os usuários" />}
      {usuarios !== null && lista.length === 0 && !erro && (
        <Typography color="text.secondary">Nenhum usuário com esses filtros.</Typography>
      )}
      {lista.length > 0 && (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small" aria-label="Usuários">
            <TableHead>
              <TableRow>
                <TableCell>Nome</TableCell>
                <TableCell>E-mail</TableCell>
                <TableCell>Perfil</TableCell>
                <TableCell>Situação</TableCell>
                <TableCell align="right">Ações</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {lista.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                      <span>
                        {item.nome}
                        {item.id === logado?.id ? " (você)" : ""}
                      </span>
                      {item.senha_provisoria && <Chip size="small" color="warning" label="Senha provisória" />}
                    </Stack>
                  </TableCell>
                  <TableCell>{item.email}</TableCell>
                  <TableCell>
                    {/* DF8-7: psicólogo e administrador sempre têm o acesso (migração 003);
                        só a secretária com acesso administrativo ganha a etiqueta. */}
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                      <span>{ROTULO_PERFIL[item.perfil]}</span>
                      {item.perfil === "secretaria" && item.acesso_administrativo && (
                        <Chip size="small" variant="outlined" label="Acesso administrativo" />
                      )}
                    </Stack>
                  </TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={item.ativo ? "Ativo" : "Inativo"}
                      color={item.ativo ? "success" : "default"}
                      variant="outlined"
                    />
                  </TableCell>
                  <TableCell align="right">
                    {/* DF8-7: as ações da linha num menu, com ícone. */}
                    {(ehAdministrador || item.perfil !== "administrador") && (
                      <MenuDeAcoes
                        forma="icone"
                        rotulo={`Ações de ${item.nome}`}
                        acoes={[
                          {
                            rotulo: "Editar",
                            icone: <EditIcon fontSize="small" />,
                            aoEscolher: () => setDialogo({ tipo: "editar", usuario: item }),
                          },
                          {
                            rotulo: "Redefinir senha",
                            icone: <KeyIcon fontSize="small" />,
                            aoEscolher: () => setDialogo({ tipo: "senha", usuario: item }),
                          },
                          {
                            rotulo: item.ativo ? "Desativar" : "Reativar",
                            icone: item.ativo ? <BlockIcon fontSize="small" /> : <RestoreIcon fontSize="small" />,
                            perigosa: item.ativo,
                            aoEscolher: () => {
                              setErroDialogo(null);
                              setDialogo({ tipo: "ativo", usuario: item });
                            },
                          },
                        ]}
                      />
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {(dialogo?.tipo === "novo" || dialogo?.tipo === "editar") && (
        <DialogoUsuario
          usuario={dialogo.tipo === "editar" ? dialogo.usuario : null}
          podeDarPerfilAdministrador={ehAdministrador}
          aoConcluir={(_, mensagem) => concluir(mensagem)}
          aoFechar={() => setDialogo(null)}
        />
      )}
      {dialogo?.tipo === "senha" && (
        <DialogoRedefinirSenha
          usuario={dialogo.usuario}
          aoConcluir={() => concluir("Senha redefinida. A pessoa vai criar a própria senha no próximo acesso.")}
          aoFechar={() => setDialogo(null)}
        />
      )}
      {dialogo?.tipo === "ativo" && (
        <DialogoConfirmacao
          aberto
          titulo={dialogo.usuario.ativo ? "Desativar usuário" : "Reativar usuário"}
          mensagem={
            dialogo.usuario.ativo
              ? `Desativar ${dialogo.usuario.nome}? A pessoa deixa de entrar no sistema. Nada é apagado.`
              : `Reativar ${dialogo.usuario.nome}? A pessoa volta a entrar no sistema.`
          }
          rotuloConfirmar={dialogo.usuario.ativo ? "Desativar" : "Reativar"}
          perigoso={dialogo.usuario.ativo}
          ocupado={ocupado}
          erro={erroDialogo}
          aoConfirmar={() => mudarSituacao(dialogo.usuario)}
          aoCancelar={() => setDialogo(null)}
        />
      )}
    </Box>
  );
}
