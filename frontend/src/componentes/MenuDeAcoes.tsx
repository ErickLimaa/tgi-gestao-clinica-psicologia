// Menu de ações (F8, DF8-3 e DF8-7): as ações secundárias de um diálogo ou de
// uma linha de tabela, atrás de um botão. As destrutivas aparecem em vermelho,
// depois de uma linha separadora.

import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Button, Divider, IconButton, ListItemIcon, ListItemText, Menu, MenuItem } from "@mui/material";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import MoreVertIcon from "@mui/icons-material/MoreVert";

export interface AcaoDoMenu {
  rotulo: string;
  aoEscolher: () => void;
  icone?: ReactNode;
  /** Destrutiva: vermelha e separada das outras. */
  perigosa?: boolean;
}

interface Props {
  acoes: AcaoDoMenu[];
  /** "botao": "Mais ações" com texto; "icone": os três pontos, para linhas de tabela. */
  forma?: "botao" | "icone";
  /** Nome acessível do botão. Na forma de ícone, diga de quem são as ações. */
  rotulo?: string;
  disabled?: boolean;
}

export function MenuDeAcoes({ acoes, forma = "botao", rotulo = "Mais ações", disabled }: Props) {
  const id = useId();
  const [ancora, setAncora] = useState<HTMLElement | null>(null);
  if (acoes.length === 0) {
    return null;
  }
  const comuns = acoes.filter((acao) => !acao.perigosa);
  const perigosas = acoes.filter((acao) => acao.perigosa);
  const aberto = ancora !== null;

  function escolher(acao: AcaoDoMenu) {
    setAncora(null);
    acao.aoEscolher();
  }

  function item(acao: AcaoDoMenu) {
    return (
      <MenuItem key={acao.rotulo} onClick={() => escolher(acao)} sx={acao.perigosa ? { color: "error.main" } : undefined}>
        {acao.icone && <ListItemIcon sx={acao.perigosa ? { color: "error.main" } : undefined}>{acao.icone}</ListItemIcon>}
        <ListItemText>{acao.rotulo}</ListItemText>
      </MenuItem>
    );
  }

  const propsDoBotao = {
    id: `${id}-botao`,
    "aria-haspopup": "menu" as const,
    "aria-controls": aberto ? `${id}-menu` : undefined,
    "aria-expanded": aberto ? ("true" as const) : undefined,
    onClick: (evento: React.MouseEvent<HTMLElement>) => setAncora(evento.currentTarget),
    disabled,
  };

  return (
    <>
      {forma === "icone" ? (
        <IconButton {...propsDoBotao} aria-label={rotulo} size="small">
          <MoreVertIcon fontSize="small" />
        </IconButton>
      ) : (
        <Button {...propsDoBotao} variant="outlined" endIcon={<ArrowDropDownIcon />}>
          {rotulo}
        </Button>
      )}
      <Menu
        id={`${id}-menu`}
        anchorEl={ancora}
        open={aberto}
        onClose={() => setAncora(null)}
        slotProps={{ list: { "aria-labelledby": `${id}-botao` } }}
      >
        {comuns.map(item)}
        {comuns.length > 0 && perigosas.length > 0 && <Divider />}
        {perigosas.map(item)}
      </Menu>
    </>
  );
}
