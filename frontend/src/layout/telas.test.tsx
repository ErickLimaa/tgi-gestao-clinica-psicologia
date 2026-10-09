import { describe, expect, it } from "vitest";
import HomeIcon from "@mui/icons-material/Home";

import { ADMIN, PSICOLOGA, SECRETARIA } from "../testes/auxiliares";
import { itensDoMenu, itensDoMenuUsuario, TELAS } from "./telas";
import type { Tela } from "./telas";

const tela = (rotulo: string, extra: Partial<Tela> = {}): Tela => ({
  caminho: `/${rotulo}`,
  rotulo,
  icone: HomeIcon,
  elemento: null,
  ...extra,
});

// Lista de teste com os tipos de permissão das telas.
const LISTA: Tela[] = [
  tela("inicio"),
  tela("financeiro", { perfis: ["psicologo", "secretaria"] }),
  tela("assistente", { perfis: ["psicologo"] }),
  tela("relatorio", { administrativo: true }),
  tela("interna", { menu: false }),
  tela("conta", { menu: "usuario" }),
];

const rotulos = (telas: Tela[]) => telas.map((t) => t.rotulo);
// Desde a migração 003 todo psicólogo tem acesso administrativo; a permissão
// continua lendo a flag, e este caso confere essa leitura.
const SEM_ACESSO = { ...PSICOLOGA, acesso_administrativo: false };

describe("itensDoMenu", () => {
  it("secretária vê só as telas do perfil dela", () => {
    expect(rotulos(itensDoMenu(SECRETARIA, LISTA))).toEqual(["inicio", "financeiro"]);
  });

  it("sem acesso administrativo, a tela administrativa não aparece", () => {
    expect(rotulos(itensDoMenu(SEM_ACESSO, LISTA))).toEqual(["inicio", "financeiro", "assistente"]);
  });

  it("acesso administrativo soma a tela administrativa ao perfil", () => {
    expect(rotulos(itensDoMenu(PSICOLOGA, LISTA))).toEqual(["inicio", "financeiro", "assistente", "relatorio"]);
  });

  it("administrador vê as telas administrativas, mas não as de perfil", () => {
    expect(rotulos(itensDoMenu(ADMIN, LISTA))).toEqual(["inicio", "relatorio"]);
  });

  it("rota interna e telas do menu do nome não aparecem no menu da esquerda", () => {
    expect(rotulos(itensDoMenu(ADMIN, LISTA))).not.toContain("interna");
    expect(rotulos(itensDoMenu(ADMIN, LISTA))).not.toContain("conta");
    expect(rotulos(itensDoMenuUsuario(ADMIN, LISTA))).toEqual(["conta"]);
  });

  it("ouAdministrativo: o acesso administrativo também libera a tela de perfil", () => {
    const lista = [tela("configuracoes", { perfis: ["psicologo"], ouAdministrativo: true })];
    expect(rotulos(itensDoMenu(PSICOLOGA, lista))).toEqual(["configuracoes"]);
    expect(rotulos(itensDoMenu(ADMIN, lista))).toEqual(["configuracoes"]);
    expect(rotulos(itensDoMenu(SECRETARIA, lista))).toEqual([]);
    expect(rotulos(itensDoMenu({ ...SECRETARIA, acesso_administrativo: true }, lista))).toEqual(["configuracoes"]);
  });
});

describe("menus da F6", () => {
  it("o menu da esquerda: Início, Agenda, Pacientes, Prontuários, Financeiro e, para o psicólogo, Assistente", () => {
    expect(rotulos(itensDoMenu(ADMIN, TELAS))).toEqual(["Início", "Agenda", "Pacientes"]);
    expect(rotulos(itensDoMenu(SECRETARIA, TELAS))).toEqual(["Início", "Agenda", "Pacientes", "Financeiro"]);
    // F7 (DF7-1): o Assistente vem depois do Financeiro, só para o psicólogo.
    expect(rotulos(itensDoMenu(PSICOLOGA, TELAS))).toEqual([
      "Início",
      "Agenda",
      "Pacientes",
      "Prontuários",
      "Financeiro",
      "Assistente",
    ]);
    expect(rotulos(itensDoMenu({ ...SECRETARIA, acesso_administrativo: true }, TELAS))).not.toContain("Assistente");
  });

  it("o menu do nome traz Minha conta e as telas de administração permitidas", () => {
    expect(rotulos(itensDoMenuUsuario(ADMIN, TELAS))).toEqual([
      "Minha conta",
      "Configurações",
      "Usuários",
      "Auditoria",
    ]);
    // O psicólogo tem acesso administrativo, mas a auditoria é só do perfil administrador.
    expect(rotulos(itensDoMenuUsuario(PSICOLOGA, TELAS))).toEqual(["Minha conta", "Configurações", "Usuários"]);
    expect(rotulos(itensDoMenuUsuario(SECRETARIA, TELAS))).toEqual(["Minha conta"]);
    expect(rotulos(itensDoMenuUsuario({ ...SECRETARIA, acesso_administrativo: true }, TELAS))).toEqual([
      "Minha conta",
      "Configurações",
      "Usuários",
    ]);
  });
});
