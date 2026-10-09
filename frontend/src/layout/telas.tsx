// Lista de configuração das telas internas. O menu lateral e a proteção das
// rotas leem daqui. Cada etapa acrescenta a sua entrada.
//
// Cada tela é carregada só quando é aberta (DF3-5): o import() vira um pedaço
// separado do pacote, e o FullCalendar fica só no pedaço da agenda. Nenhuma
// tela é importada de forma estática aqui.

import { lazy } from "react";
import type { ReactNode } from "react";
import type { SvgIconComponent } from "@mui/icons-material";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import DescriptionIcon from "@mui/icons-material/Description";
import PaidIcon from "@mui/icons-material/Paid";
import HomeIcon from "@mui/icons-material/Home";
import PeopleIcon from "@mui/icons-material/People";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import HistoryIcon from "@mui/icons-material/History";
import ManageAccountsIcon from "@mui/icons-material/ManageAccounts";
import SettingsIcon from "@mui/icons-material/Settings";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";

import type { Usuario } from "../api/tipos";
import { temPermissao } from "../auth/permissoes";
import type { Permissao } from "../auth/permissoes";

const TelaInicio = lazy(() => import("../telas/inicio/TelaInicio").then((m) => ({ default: m.TelaInicio })));
const TelaListaPacientes = lazy(() =>
  import("../telas/pacientes/TelaListaPacientes").then((m) => ({ default: m.TelaListaPacientes })),
);
const TelaFormularioPaciente = lazy(() =>
  import("../telas/pacientes/TelaFormularioPaciente").then((m) => ({ default: m.TelaFormularioPaciente })),
);
const TelaDetalhePaciente = lazy(() =>
  import("../telas/pacientes/TelaDetalhePaciente").then((m) => ({ default: m.TelaDetalhePaciente })),
);
const TelaAgenda = lazy(() => import("../telas/agenda/TelaAgenda").then((m) => ({ default: m.TelaAgenda })));
const TelaListaProntuarios = lazy(() =>
  import("../telas/prontuarios/TelaListaProntuarios").then((m) => ({ default: m.TelaListaProntuarios })),
);
const TelaProntuario = lazy(() =>
  import("../telas/prontuarios/TelaProntuario").then((m) => ({ default: m.TelaProntuario })),
);
const TelaFinanceiro = lazy(() =>
  import("../telas/financeiro/TelaFinanceiro").then((m) => ({ default: m.TelaFinanceiro })),
);
const TelaCobranca = lazy(() => import("../telas/financeiro/TelaCobranca").then((m) => ({ default: m.TelaCobranca })));
const TelaSessao = lazy(() => import("../telas/prontuarios/TelaSessao").then((m) => ({ default: m.TelaSessao })));
const TelaMinhaConta = lazy(() => import("../telas/conta/TelaMinhaConta").then((m) => ({ default: m.TelaMinhaConta })));
const TelaConfiguracoes = lazy(() =>
  import("../telas/configuracoes/TelaConfiguracoes").then((m) => ({ default: m.TelaConfiguracoes })),
);
const TelaUsuarios = lazy(() => import("../telas/usuarios/TelaUsuarios").then((m) => ({ default: m.TelaUsuarios })));
const TelaAssistente = lazy(() =>
  import("../telas/assistente/TelaAssistente").then((m) => ({ default: m.TelaAssistente })),
);
const TelaAuditoria = lazy(() => import("../telas/auditoria/TelaAuditoria").then((m) => ({ default: m.TelaAuditoria })));

export interface Tela extends Permissao {
  caminho: string;
  rotulo: string;
  icone: SvgIconComponent;
  elemento: ReactNode;
  /**
   * Onde a tela aparece. Sem o campo, no menu da esquerda. "usuario": no menu do
   * nome, no topo (F6). false: rota interna de uma tela, protegida, mas fora dos
   * menus (DF2-6).
   */
  menu?: false | "usuario";
}

export const TELAS: Tela[] = [
  { caminho: "/", rotulo: "Início", icone: HomeIcon, elemento: <TelaInicio /> },
  // Agenda: psicólogo, secretária e administrador (D-E6-5), cada um com o seu
  // poder dentro da tela (DF3-2 e DF3-9).
  { caminho: "/agenda", rotulo: "Agenda", icone: CalendarMonthIcon, elemento: <TelaAgenda /> },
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
  // Prontuários: o menu aparece só para o psicólogo (DF4-1). As rotas do
  // prontuário do paciente e da sessão ficam abertas a todos os perfis, para o
  // endereço digitado direto mostrar a recusa do backend (403, D-E7-2): quem
  // garante o acesso clínico é o backend.
  {
    caminho: "/prontuarios",
    rotulo: "Prontuários",
    icone: DescriptionIcon,
    elemento: <TelaListaProntuarios />,
    perfis: ["psicologo"],
  },
  {
    caminho: "/pacientes/:id/prontuario",
    rotulo: "Prontuário",
    icone: DescriptionIcon,
    elemento: <TelaProntuario />,
    menu: false,
  },
  {
    caminho: "/sessoes/:id",
    rotulo: "Sessão",
    icone: DescriptionIcon,
    elemento: <TelaSessao />,
    menu: false,
  },
  // Financeiro: secretária e psicólogo; o administrador não acessa (D-E8-2).
  {
    caminho: "/financeiro",
    rotulo: "Financeiro",
    icone: PaidIcon,
    elemento: <TelaFinanceiro />,
    perfis: ["secretaria", "psicologo"],
  },
  {
    caminho: "/financeiro/:id",
    rotulo: "Cobrança",
    icone: PaidIcon,
    elemento: <TelaCobranca />,
    perfis: ["secretaria", "psicologo"],
    menu: false,
  },
  // Assistente de IA (F7, DF7-1): só o perfil psicólogo, com ou sem acesso
  // administrativo (V11). Secretária e administrador não veem.
  {
    caminho: "/assistente",
    rotulo: "Assistente",
    icone: AutoAwesomeIcon,
    elemento: <TelaAssistente />,
    perfis: ["psicologo"],
  },
  // Menu do nome, no topo (DF6-1): Minha conta para todos; Configurações para o
  // psicólogo e para quem tem acesso administrativo (qualquer psicólogo, V6);
  // Usuários com acesso administrativo; Auditoria só do perfil administrador.
  {
    caminho: "/minha-conta",
    rotulo: "Minha conta",
    icone: AccountCircleIcon,
    elemento: <TelaMinhaConta />,
    menu: "usuario",
  },
  {
    caminho: "/configuracoes",
    rotulo: "Configurações",
    icone: SettingsIcon,
    elemento: <TelaConfiguracoes />,
    perfis: ["psicologo"],
    ouAdministrativo: true,
    menu: "usuario",
  },
  {
    caminho: "/usuarios",
    rotulo: "Usuários",
    icone: ManageAccountsIcon,
    elemento: <TelaUsuarios />,
    administrativo: true,
    menu: "usuario",
  },
  {
    caminho: "/auditoria",
    rotulo: "Auditoria",
    icone: HistoryIcon,
    elemento: <TelaAuditoria />,
    perfis: ["administrador"],
    menu: "usuario",
  },
];

/** As telas que o usuário vê no menu da esquerda. */
export function itensDoMenu(usuario: Usuario, telas: Tela[] = TELAS): Tela[] {
  return telas.filter((tela) => tela.menu === undefined && temPermissao(usuario, tela));
}

/** As telas do menu do nome, no topo, que o usuário pode abrir. */
export function itensDoMenuUsuario(usuario: Usuario, telas: Tela[] = TELAS): Tela[] {
  return telas.filter((tela) => tela.menu === "usuario" && temPermissao(usuario, tela));
}
