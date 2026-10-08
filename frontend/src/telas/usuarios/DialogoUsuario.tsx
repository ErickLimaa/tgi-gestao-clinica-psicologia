// Criar e editar usuário (F6). O CRP aparece só para o perfil psicólogo; o
// acesso administrativo fica marcado e travado para os perfis psicólogo e
// administrador, que sempre o têm. O perfil administrador só aparece como
// opção para quem é desse perfil (o backend recusa os demais com 403).
// Na criação, a senha é provisória (DF6-3): a pessoa cria a própria no
// primeiro acesso. Na edição, o 409 relê o usuário e, se outra pessoa o
// alterou, recarrega com o aviso (DF2-5).

import { useState } from "react";
import type { FormEvent } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
} from "@mui/material";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import type { Perfil, Usuario } from "../../api/tipos";
import { alterarUsuario, criarUsuario, obterUsuario } from "../../api/usuarios";
import { CampoSenha } from "../../auth/CampoSenha";
import { ROTULO_PERFIL } from "../../auth/permissoes";
import { RegrasSenha } from "../../auth/RegrasSenha";

export const AVISO_SENHA_PROVISORIA = "A pessoa vai criar a própria senha no primeiro acesso.";
export const MENSAGEM_USUARIO_ALTERADO = "Outra pessoa alterou este usuário. Os dados foram recarregados.";

const PERFIS: Perfil[] = ["psicologo", "secretaria", "administrador"];

/** Perfis que sempre têm acesso administrativo (o do psicólogo desde a migração 003). */
const SEMPRE_ADMINISTRATIVO: Perfil[] = ["psicologo", "administrador"];

interface Formulario {
  nome: string;
  email: string;
  perfil: Perfil;
  crp: string;
  acessoAdministrativo: boolean;
  senha: string;
}

function paraFormulario(usuario: Usuario | null): Formulario {
  return {
    nome: usuario?.nome ?? "",
    email: usuario?.email ?? "",
    perfil: usuario?.perfil ?? "secretaria",
    crp: usuario?.crp ?? "",
    acessoAdministrativo: usuario?.acesso_administrativo ?? false,
    senha: "",
  };
}

interface Props {
  /** null: criação. */
  usuario: Usuario | null;
  /** Quem está logado é do perfil administrador: pode dar esse perfil a alguém. */
  podeDarPerfilAdministrador: boolean;
  aoConcluir: (usuario: Usuario, mensagem: string) => void;
  aoFechar: () => void;
}

export function DialogoUsuario({ usuario, podeDarPerfilAdministrador, aoConcluir, aoFechar }: Props) {
  const editando = usuario !== null;
  const [form, setForm] = useState<Formulario>(() => paraFormulario(usuario));
  const [atualizadoEm, setAtualizadoEm] = useState(usuario?.atualizado_em ?? "");
  const [locais, setLocais] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const ehPsicologo = form.perfil === "psicologo";
  const acessoTravado = SEMPRE_ADMINISTRATIVO.includes(form.perfil);
  const perfisPossiveis = PERFIS.filter(
    (perfil) => perfil !== "administrador" || podeDarPerfilAdministrador || form.perfil === "administrador",
  );

  function mudarPerfil(perfil: Perfil) {
    setForm((atual) => ({
      ...atual,
      perfil,
      // Psicólogo e administrador sempre têm o acesso administrativo.
      acessoAdministrativo: SEMPRE_ADMINISTRATIVO.includes(perfil) ? true : atual.acessoAdministrativo,
    }));
  }

  async function recarregarSeAlterado(): Promise<boolean> {
    if (!usuario) {
      return false;
    }
    try {
      const atual = await obterUsuario(usuario.id);
      if (atual.atualizado_em === atualizadoEm) {
        return false;
      }
      setForm(paraFormulario(atual));
      setAtualizadoEm(atual.atualizado_em);
      setLocais({});
      setAviso(MENSAGEM_USUARIO_ALTERADO);
      return true;
    } catch {
      return false;
    }
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setAviso(null);
    const faltas: Record<string, string> = {};
    if (!form.nome.trim()) {
      faltas.nome = "Informe o nome.";
    }
    if (!form.email.trim()) {
      faltas.email = "Informe o e-mail.";
    }
    if (ehPsicologo && !form.crp.trim()) {
      faltas.crp = "Informe o CRP.";
    }
    if (!editando && !form.senha) {
      faltas.senha = "Informe a senha provisória.";
    }
    setLocais(faltas);
    if (Object.keys(faltas).length > 0) {
      return;
    }
    const dados = {
      nome: form.nome,
      email: form.email,
      perfil: form.perfil,
      // CRP só para psicólogo; texto vazio vira null (regra 7 do backend).
      crp: ehPsicologo ? form.crp.trim() || null : null,
      acesso_administrativo: acessoTravado ? true : form.acessoAdministrativo,
    };
    setEnviando(true);
    try {
      if (usuario) {
        const alterado = await alterarUsuario(usuario.id, { ...dados, atualizado_em: atualizadoEm });
        aoConcluir(alterado, "Usuário alterado.");
      } else {
        const criado = await criarUsuario({ ...dados, senha: form.senha });
        aoConcluir(criado, "Usuário criado, com senha provisória.");
      }
    } catch (falha) {
      const erroApi = falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA);
      if (!(editando && erroApi.status === 409 && (await recarregarSeAlterado()))) {
        setErro(erroApi);
      }
      setEnviando(false);
    }
  }

  const erroDo = (campo: string) => locais[campo] ?? erro?.mensagemDoCampo(campo);

  return (
    <Dialog open onClose={enviando ? undefined : aoFechar} aria-labelledby="dialogo-usuario-titulo" maxWidth="sm" fullWidth>
      <Box component="form" onSubmit={salvar} noValidate>
        <DialogTitle id="dialogo-usuario-titulo">{editando ? "Editar usuário" : "Novo usuário"}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {aviso && <Alert severity="warning">{aviso}</Alert>}
            {erro && <Alert severity="error">{erro.detalhe}</Alert>}
            <TextField
              id="nome"
              label="Nome"
              required
              fullWidth
              value={form.nome}
              onChange={(evento) => setForm({ ...form, nome: evento.target.value })}
              error={Boolean(erroDo("nome"))}
              helperText={erroDo("nome")}
            />
            <TextField
              id="email"
              label="E-mail"
              type="email"
              required
              fullWidth
              autoComplete="off"
              value={form.email}
              onChange={(evento) => setForm({ ...form, email: evento.target.value })}
              error={Boolean(erroDo("email"))}
              helperText={erroDo("email")}
            />
            <TextField
              id="perfil"
              label="Perfil"
              select
              fullWidth
              value={form.perfil}
              onChange={(evento) => mudarPerfil(evento.target.value as Perfil)}
              error={Boolean(erroDo("perfil"))}
              helperText={erroDo("perfil")}
            >
              {perfisPossiveis.map((perfil) => (
                <MenuItem key={perfil} value={perfil}>
                  {ROTULO_PERFIL[perfil]}
                </MenuItem>
              ))}
            </TextField>
            {ehPsicologo && (
              <TextField
                id="crp"
                label="CRP"
                required
                fullWidth
                value={form.crp}
                onChange={(evento) => setForm({ ...form, crp: evento.target.value })}
                error={Boolean(erroDo("crp"))}
                helperText={erroDo("crp")}
              />
            )}
            <FormControlLabel
              control={
                <Checkbox
                  checked={acessoTravado || form.acessoAdministrativo}
                  disabled={acessoTravado}
                  onChange={(evento) => setForm({ ...form, acessoAdministrativo: evento.target.checked })}
                />
              }
              label="Acesso administrativo"
            />
            {!editando && (
              <>
                <CampoSenha
                  id="senha"
                  label="Senha provisória"
                  autoComplete="new-password"
                  value={form.senha}
                  onChange={(senha) => setForm({ ...form, senha })}
                  error={Boolean(erroDo("senha"))}
                  helperText={erroDo("senha")}
                />
                <RegrasSenha />
                <Alert severity="info">{AVISO_SENHA_PROVISORIA}</Alert>
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={aoFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" disabled={enviando}>
            {enviando ? "Salvando..." : "Salvar"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
