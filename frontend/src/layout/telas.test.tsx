import { describe, expect, it } from "vitest";
import HomeIcon from "@mui/icons-material/Home";

import { ADMIN, PSICOLOGA, SECRETARIA } from "../testes/auxiliares";
import { itensDoMenu, TELAS } from "./telas";
import type { Tela } from "./telas";

const tela = (rotulo: string, extra: Partial<Tela> = {}): Tela => ({
  caminho: `/${rotulo}`,
  rotulo,
  icone: HomeIcon,
  elemento: null,
  ...extra,
});

// Lista de teste com os tipos de permissão que as próximas etapas vão usar.
const LISTA: Tela[] = [
  tela("inicio"),
  tela("financeiro", { perfis: ["psicologo", "secretaria"] }),
  tela("assistente", { perfis: ["psicologo"] }),
  tela("auditoria", { administrativo: true }),
  tela("interna", { menu: false }),
];

const rotulos = (telas: Tela[]) => telas.map((t) => t.rotulo);

describe("itensDoMenu", () => {
  it("secretária vê só as telas do perfil dela", () => {
    expect(rotulos(itensDoMenu(SECRETARIA, LISTA))).toEqual(["inicio", "financeiro"]);
  });

  it("psicólogo sem acesso administrativo não vê a auditoria", () => {
    expect(rotulos(itensDoMenu(PSICOLOGA, LISTA))).toEqual(["inicio", "financeiro", "assistente"]);
  });

  it("acesso administrativo soma a tela administrativa ao perfil", () => {
    const comAcesso = { ...PSICOLOGA, acesso_administrativo: true };
    expect(rotulos(itensDoMenu(comAcesso, LISTA))).toEqual([
      "inicio",
      "financeiro",
      "assistente",
      "auditoria",
    ]);
  });

  it("administrador vê as telas administrativas, mas não as de perfil", () => {
    expect(rotulos(itensDoMenu(ADMIN, LISTA))).toEqual(["inicio", "auditoria"]);
  });

  it("rota interna com menu: false não aparece no menu", () => {
    expect(rotulos(itensDoMenu(ADMIN, LISTA))).not.toContain("interna");
  });

  it("na F5, o financeiro é da secretária e do psicólogo, e os prontuários só do psicólogo", () => {
    expect(rotulos(itensDoMenu(ADMIN, TELAS))).toEqual(["Início", "Agenda", "Pacientes"]);
    expect(rotulos(itensDoMenu(SECRETARIA, TELAS))).toEqual(["Início", "Agenda", "Pacientes", "Financeiro"]);
    expect(rotulos(itensDoMenu(PSICOLOGA, TELAS))).toEqual([
      "Início",
      "Agenda",
      "Pacientes",
      "Prontuários",
      "Financeiro",
    ]);
  });
});
