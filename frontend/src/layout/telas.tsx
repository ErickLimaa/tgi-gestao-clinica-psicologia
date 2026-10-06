// Lista de configuração das telas internas. O menu lateral e a proteção das
// rotas leem daqui. Cada etapa acrescenta a sua entrada.

import type { ReactNode } from "react";
import type { SvgIconComponent } from "@mui/icons-material";
import HomeIcon from "@mui/icons-material/Home";
import PeopleIcon from "@mui/icons-material/People";

import type { Usuario } from "../api/tipos";
import { temPermissao } from "../auth/permissoes";
import type { Permissao } from "../auth/permissoes";
import { TelaInicio } from "../telas/inicio/TelaInicio";
import { TelaDetalhePaciente } from "../telas/pacientes/TelaDetalhePaciente";
import { TelaFormularioPaciente } from "../telas/pacientes/TelaFormularioPaciente";
import { TelaListaPacientes } from "../telas/pacientes/TelaListaPacientes";

export interface Tela extends Permissao {
  caminho: string;
  rotulo: string;
  icone: SvgIconComponent;
  elemento: ReactNode;
  /** false: rota interna de uma tela, protegida, mas fora do menu (DF2-6). */
  menu?: boolean;
}

export const TELAS: Tela[] = [
  { caminho: "/", rotulo: "Início", icone: HomeIcon, elemento: <TelaInicio /> },
  // Pacientes: todos os perfis leem e escrevem o cadastro (D-E5-2).
  { caminho: "/pacientes", rotulo: "Pacientes", icone: PeopleIcon, elemento: <TelaListaPacientes /> },
  {
    caminho: "/pacientes/novo",
    rotulo: "Novo paciente",
    icone: PeopleIcon,
    elemento: <TelaFormularioPaciente />,
    menu: false,
  },
  {
    caminho: "/pacientes/:id",
    rotulo: "Paciente",
    icone: PeopleIcon,
    elemento: <TelaDetalhePaciente />,
    menu: false,
  },
  {
    caminho: "/pacientes/:id/editar",
    rotulo: "Editar paciente",
    icone: PeopleIcon,
    elemento: <TelaFormularioPaciente />,
    menu: false,
  },
];

/** As telas que o usuário vê no menu. */
export function itensDoMenu(usuario: Usuario, telas: Tela[] = TELAS): Tela[] {
  return telas.filter((tela) => tela.menu !== false && temPermissao(usuario, tela));
}
