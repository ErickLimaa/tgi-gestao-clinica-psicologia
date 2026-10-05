// Lista de configuração das telas internas. O menu lateral e a proteção das
// rotas leem daqui. Cada etapa acrescenta a sua entrada.

import type { ReactNode } from "react";
import type { SvgIconComponent } from "@mui/icons-material";
import HomeIcon from "@mui/icons-material/Home";

import type { Usuario } from "../api/tipos";
import { temPermissao } from "../auth/permissoes";
import type { Permissao } from "../auth/permissoes";
import { TelaInicio } from "../telas/inicio/TelaInicio";

export interface Tela extends Permissao {
  caminho: string;
  rotulo: string;
  icone: SvgIconComponent;
  elemento: ReactNode;
}

export const TELAS: Tela[] = [
  { caminho: "/", rotulo: "Início", icone: HomeIcon, elemento: <TelaInicio /> },
];

/** As telas que o usuário vê no menu. */
export function itensDoMenu(usuario: Usuario, telas: Tela[] = TELAS): Tela[] {
  return telas.filter((tela) => temPermissao(usuario, tela));
}
