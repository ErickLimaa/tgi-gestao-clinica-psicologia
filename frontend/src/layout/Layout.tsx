import { Suspense, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import {
  AppBar,
  Box,
  Button,
  Container,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Toolbar,
  Typography,
} from "@mui/material";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import LogoutIcon from "@mui/icons-material/Logout";
import MenuIcon from "@mui/icons-material/Menu";

import { useAuth } from "../auth/ContextoAuth";
import { MARCA } from "../marca";
import { CarregandoTela } from "./CarregandoTela";
import { itensDoMenu, itensDoMenuUsuario } from "./telas";

const LARGURA_MENU = 240;

// F8.1: o item ativo tem uma barra de 4 px na cor da marca à esquerda, fundo
// claro e texto em negrito, na versão acessível da cor (4,5:1 sobre o fundo).
const ESTILO_ITEM_DO_MENU = {
  py: 1.25,
  "&.Mui-selected, &.Mui-selected:hover": {
    bgcolor: MARCA.cores.fundoDestaque,
    color: MARCA.cores.principalAcessivel,
    boxShadow: `inset 4px 0 0 ${MARCA.cores.principalAcessivel}`,
  },
} as const;

function ativo(caminho: string, atual: string): boolean {
  return caminho === "/" ? atual === "/" : atual === caminho || atual.startsWith(`${caminho}/`);
}

export function Layout() {
  const { usuario, sair } = useAuth();
  const local = useLocation();
  const [gavetaAberta, setGavetaAberta] = useState(false);
  const [menuUsuario, setMenuUsuario] = useState<HTMLElement | null>(null);

  // A RotaProtegida em volta do Layout garante o usuário.
  if (!usuario) {
    return null;
  }

  const menu = (
    <Box component="nav" aria-label="Menu principal">
      <Toolbar />
      <List>
        {itensDoMenu(usuario).map(({ caminho, rotulo, icone: Icone }) => {
          const selecionado = ativo(caminho, local.pathname);
          return (
            <ListItemButton
              key={caminho}
              component={NavLink}
              to={caminho}
              selected={selecionado}
              onClick={() => setGavetaAberta(false)}
              sx={ESTILO_ITEM_DO_MENU}
            >
              <ListItemIcon sx={{ color: "inherit", minWidth: 48 }}>
                <Icone sx={{ fontSize: 26 }} />
              </ListItemIcon>
              <ListItemText
                primary={rotulo}
                slotProps={{ primary: { sx: { fontSize: "1.0625rem", fontWeight: selecionado ? 700 : 400 } } }}
              />
            </ListItemButton>
          );
        })}
      </List>
    </Box>
  );

  return (
    <Box sx={{ display: "flex", minHeight: "100vh" }}>
      {/* Barra clara, para o ícone da marca aparecer com as cores originais. */}
      <AppBar
        position="fixed"
        color="inherit"
        elevation={0}
        sx={{ zIndex: (tema) => tema.zIndex.drawer + 1, borderBottom: 1, borderColor: "divider" }}
      >
        <Toolbar>
          <IconButton
            color="inherit"
            edge="start"
            aria-label="Abrir menu"
            onClick={() => setGavetaAberta(true)}
            sx={{ mr: 2, display: { md: "none" } }}
          >
            <MenuIcon />
          </IconButton>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexGrow: 1, minWidth: 0 }}>
            <Box component="img" src={MARCA.icone} alt="" sx={{ width: 36, height: 36 }} />
            <Typography variant="h6" component="div" noWrap sx={{ fontWeight: 700 }}>
              {MARCA.nome}
            </Typography>
          </Box>
          {/* Menu do nome (DF6-1): Minha conta, as telas de administração que a
              pessoa pode abrir, uma linha separadora e Sair. */}
          <Button
            id="botao-menu-usuario"
            color="inherit"
            startIcon={<AccountCircleIcon />}
            endIcon={<ArrowDropDownIcon />}
            aria-haspopup="menu"
            aria-controls={menuUsuario ? "menu-usuario" : undefined}
            aria-expanded={menuUsuario ? "true" : undefined}
            onClick={(evento) => setMenuUsuario(evento.currentTarget)}
            sx={{ textTransform: "none", minWidth: 0 }}
          >
            <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
              {usuario.nome}
            </Box>
          </Button>
          <Menu
            id="menu-usuario"
            anchorEl={menuUsuario}
            open={menuUsuario !== null}
            onClose={() => setMenuUsuario(null)}
            anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
            transformOrigin={{ vertical: "top", horizontal: "right" }}
            slotProps={{ list: { "aria-labelledby": "botao-menu-usuario" } }}
          >
            {itensDoMenuUsuario(usuario).map(({ caminho, rotulo, icone: Icone }) => (
              <MenuItem
                key={caminho}
                component={NavLink}
                to={caminho}
                selected={ativo(caminho, local.pathname)}
                onClick={() => setMenuUsuario(null)}
              >
                <ListItemIcon>
                  <Icone fontSize="small" />
                </ListItemIcon>
                {rotulo}
              </MenuItem>
            ))}
            <Divider />
            <MenuItem
              onClick={() => {
                setMenuUsuario(null);
                sair();
              }}
            >
              <ListItemIcon>
                <LogoutIcon fontSize="small" />
              </ListItemIcon>
              Sair
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      {/* Tela estreita: gaveta que abre pelo botão. Só monta quando aberta. */}
      <Drawer
        variant="temporary"
        open={gavetaAberta}
        onClose={() => setGavetaAberta(false)}
        sx={{
          display: { xs: "block", md: "none" },
          "& .MuiDrawer-paper": { width: LARGURA_MENU },
        }}
      >
        {menu}
      </Drawer>

      {/* Tela larga: menu fixo. */}
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: "none", md: "block" },
          width: LARGURA_MENU,
          flexShrink: 0,
          "& .MuiDrawer-paper": { width: LARGURA_MENU, boxSizing: "border-box" },
        }}
      >
        {menu}
      </Drawer>

      <Box component="main" sx={{ flexGrow: 1, p: 3, minWidth: 0 }}>
        <Toolbar />
        {/* O menu e a barra ficam enquanto o pedaço da tela é baixado. */}
        {/* DF8-1: conteúdo centralizado, com largura máxima de cerca de 1200 px. */}
        <Container maxWidth="lg" disableGutters data-testid="conteudo">
          <Suspense fallback={<CarregandoTela />}>
            <Outlet />
          </Suspense>
        </Container>
      </Box>
    </Box>
  );
}
