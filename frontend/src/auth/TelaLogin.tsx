// Tela de login em duas colunas, como o protótipo do banner (docs/PLANO_FRONTEND.md,
// seção 8). "Lembrar meu e-mail" guarda só o e-mail; a senha fica a cargo do
// gerenciador de senhas do navegador, que reconhece os campos pelo autocomplete.

import { useState } from "react";
import type { FormEvent } from "react";
import { Link as LinkDoRoteador, Navigate, useLocation } from "react-router";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  IconButton,
  InputAdornment,
  Link,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import type { SvgIconComponent } from "@mui/icons-material";
import AutoAwesomeOutlinedIcon from "@mui/icons-material/AutoAwesomeOutlined";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import PaidOutlinedIcon from "@mui/icons-material/PaidOutlined";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";

import { ErroApi, MENSAGEM_GENERICA } from "../api/cliente";
import { MARCA } from "../marca";
import { useAuth } from "./ContextoAuth";
import type { EstadoLogin } from "./ContextoAuth";
import { esquecerEmail, lembrarEmail, lerEmailLembrado } from "./emailLembrado";

const APRESENTACAO =
  "Uma plataforma completa para organizar sua clínica, otimizar atendimentos e oferecer o melhor cuidado aos seus pacientes.";

const DESTAQUES: { icone: SvgIconComponent; titulo: string; texto: string }[] = [
  {
    icone: CalendarMonthOutlinedIcon,
    titulo: "Agenda integrada",
    texto: "Visualize e gerencie seus atendimentos com facilidade.",
  },
  {
    icone: DescriptionOutlinedIcon,
    titulo: "Prontuário eletrônico",
    texto: "Registre sessões e acompanhe a evolução dos seus pacientes.",
  },
  {
    icone: PaidOutlinedIcon,
    titulo: "Controle financeiro",
    texto: "Tenha controle das finanças da sua clínica em um só lugar.",
  },
  {
    icone: AutoAwesomeOutlinedIcon,
    titulo: "Assistente IA",
    texto: "Conte com o apoio da inteligência artificial para otimizar seu tempo.",
  },
];

// O logo já traz o nome e o slogan desenhados; o texto alternativo repete os dois.
const TEXTO_DO_LOGO = `${MARCA.nome}: ${MARCA.slogan}`;

function Apresentacao() {
  return (
    <Box
      component="section"
      aria-label="Apresentação"
      sx={{
        display: { xs: "none", md: "flex" },
        flex: 1,
        flexDirection: "column",
        justifyContent: "center",
        px: { md: 6, lg: 10 },
        py: 6,
        // Fundo claro na cor principal; o logo é transparente.
        bgcolor: `${MARCA.cores.principal}14`,
      }}
    >
      <Box sx={{ maxWidth: 520, mx: "auto" }}>
        <Box component="img" src={MARCA.logo} alt={TEXTO_DO_LOGO} sx={{ width: "100%", maxWidth: 380, mb: 4 }} />
        <Typography variant="h6" component="p" sx={{ fontWeight: 400, mb: 4 }}>
          {APRESENTACAO}
        </Typography>
        <Stack spacing={3} component="ul" sx={{ listStyle: "none", p: 0, m: 0 }}>
          {DESTAQUES.map(({ icone: Icone, titulo, texto }) => (
            <Stack key={titulo} direction="row" spacing={2} component="li" sx={{ alignItems: "flex-start" }}>
              <Box
                sx={{
                  flexShrink: 0,
                  width: 48,
                  height: 48,
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  bgcolor: `${MARCA.cores.principal}24`,
                  color: MARCA.cores.principal,
                }}
              >
                <Icone />
              </Box>
              <Box>
                <Typography sx={{ fontWeight: 600 }}>{titulo}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {texto}
                </Typography>
              </Box>
            </Stack>
          ))}
        </Stack>
      </Box>
    </Box>
  );
}

export function TelaLogin() {
  const { usuario, carregando, aviso: avisoDaSessao, telaDepoisDoLogin, entrar } = useAuth();
  const local = useLocation();
  const estado = (local.state ?? {}) as EstadoLogin;

  const [emailLembrado] = useState(lerEmailLembrado);
  const [email, setEmail] = useState(emailLembrado ?? "");
  const [lembrar, setLembrar] = useState(emailLembrado !== null);
  const [senha, setSenha] = useState("");
  const [senhaVisivel, setSenhaVisivel] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [faltando, setFaltando] = useState(false);

  if (carregando) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
        <CircularProgress aria-label="Carregando" />
      </Box>
    );
  }

  // Logado, segue para a tela inicial ou, depois de sessão expirada ou
  // inatividade, para a tela anterior do mesmo usuário (ContextoAuth).
  if (usuario) {
    return <Navigate to={telaDepoisDoLogin} replace />;
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    if (!email.trim() || !senha) {
      setFaltando(true);
      return;
    }
    setFaltando(false);
    setEnviando(true);
    try {
      await entrar(email, senha);
      if (lembrar) {
        lembrarEmail(email.trim());
      } else {
        esquecerEmail();
      }
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA));
      setEnviando(false);
    }
  }

  function alternarLembrar(marcada: boolean) {
    setLembrar(marcada);
    // Desmarcar apaga na hora; marcar só guarda depois de um login bem-sucedido.
    if (!marcada) {
      esquecerEmail();
    }
  }

  // A mensagem de sessão expirada some quando a pessoa tenta entrar de novo.
  const aviso = !erro && !faltando ? avisoDaSessao : null;
  // O mesmo vale para a mensagem de sucesso de outra tela, como a da senha redefinida.
  const mensagem = !erro && !faltando && !aviso ? estado.mensagem : undefined;

  return (
    <Box sx={{ minHeight: "100vh", display: "flex", bgcolor: "background.paper" }}>
      <Apresentacao />

      <Box
        component="main"
        sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", px: 2, py: 6 }}
      >
        <Box sx={{ width: "100%", maxWidth: 400 }}>
          {/* Em tela estreita, a apresentação some e o logo vai para o topo. */}
          <Box
            component="img"
            src={MARCA.logo}
            alt={TEXTO_DO_LOGO}
            sx={{ display: { xs: "block", md: "none" }, width: "70%", maxWidth: 240, mx: "auto", mb: 4 }}
          />
          <Typography variant="h4" component="h1" sx={{ fontWeight: 700, mb: 1 }}>
            Bem-vindo(a)!
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 4 }}>
            Faça login para acessar sua clínica.
          </Typography>

          <Box component="form" onSubmit={enviar} noValidate>
            <Stack spacing={2.5}>
              {aviso && <Alert severity="warning">{aviso}</Alert>}
              {mensagem && <Alert severity="success">{mensagem}</Alert>}
              {faltando && <Alert severity="error">Informe o e-mail e a senha.</Alert>}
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
                autoFocus={emailLembrado === null}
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
              <TextField
                label="Senha"
                type={senhaVisivel ? "text" : "password"}
                id="senha"
                name="senha"
                autoComplete="current-password"
                value={senha}
                onChange={(evento) => setSenha(evento.target.value)}
                error={Boolean(erro?.mensagemDoCampo("senha")) || (faltando && !senha)}
                helperText={erro?.mensagemDoCampo("senha")}
                fullWidth
                autoFocus={emailLembrado !== null}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <LockOutlinedIcon color="action" />
                      </InputAdornment>
                    ),
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          aria-label={senhaVisivel ? "Esconder a senha" : "Mostrar a senha"}
                          onClick={() => setSenhaVisivel((visivel) => !visivel)}
                          edge="end"
                        >
                          {senhaVisivel ? <VisibilityOffIcon /> : <VisibilityIcon />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  },
                }}
              />
              <Stack
                direction="row"
                sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", columnGap: 2 }}
              >
                <FormControlLabel
                  control={
                    <Checkbox checked={lembrar} onChange={(evento) => alternarLembrar(evento.target.checked)} />
                  }
                  label="Lembrar meu e-mail"
                />
                <Link component={LinkDoRoteador} to="/esqueci-senha" variant="body2" underline="hover">
                  Esqueci minha senha
                </Link>
              </Stack>
              <Button type="submit" variant="contained" size="large" disabled={enviando}>
                {enviando ? "Entrando..." : "Entrar"}
              </Button>
            </Stack>
          </Box>

          <Stack
            direction="row"
            spacing={1.5}
            component="footer"
            sx={{ mt: 6, pt: 3, borderTop: 1, borderColor: "divider", alignItems: "flex-start" }}
          >
            <VerifiedUserOutlinedIcon sx={{ color: MARCA.cores.principal }} />
            <Typography variant="body2" color="text.secondary">
              Seus dados são protegidos de acordo com a LGPD. Privacidade e segurança são nossa prioridade.
            </Typography>
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}
