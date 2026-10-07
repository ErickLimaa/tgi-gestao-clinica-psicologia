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

  it("na F3, todos veem o início, a agenda e os pacientes, sem as rotas internas", () => {
    for (const usuario of [ADMIN, PSICOLOGA, SECRETARIA]) {
      expect(rotulos(itensDoMenu(usuario, TELAS))).toEqual(["Início", "Agenda", "Pacientes"]);
    }
  });
});
