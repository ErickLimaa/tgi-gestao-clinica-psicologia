// Divisão do pacote (DF3-5), conferida no código-fonte: o FullCalendar só é
// importado dentro de telas/agenda/, e a agenda só entra pelo import() da
// lista de telas. Assim ele nunca vai para o pedaço inicial. O npm run build
// mostra o resultado: o FullCalendar fica só no pedaço TelaAgenda.

import { describe, expect, it } from "vitest";

const FONTES = import.meta.glob<string>(["./**/*.ts", "./**/*.tsx", "!./**/*.test.ts", "!./**/*.test.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const AGENDA = "./telas/agenda/";

describe("divisão do pacote por tela (DF3-5)", () => {
  it("encontra os arquivos do código", () => {
    expect(Object.keys(FONTES)).toContain("./layout/telas.tsx");
    expect(Object.keys(FONTES)).toContain("./telas/agenda/CalendarioAgenda.tsx");
  });

  it("o FullCalendar só é importado dentro da agenda", () => {
    const fora = Object.entries(FONTES)
      .filter(([arquivo, texto]) => !arquivo.startsWith(AGENDA) && texto.includes("@fullcalendar"))
      .map(([arquivo]) => arquivo);
    expect(fora).toEqual([]);
  });

  it("fora dela, a agenda só entra pelo import() da lista de telas", () => {
    const quemCita = Object.entries(FONTES)
      .filter(([arquivo, texto]) => !arquivo.startsWith(AGENDA) && texto.includes("telas/agenda/"))
      .map(([arquivo]) => arquivo);
    expect(quemCita).toEqual(["./layout/telas.tsx"]);

    const lista = FONTES["./layout/telas.tsx"];
    expect(lista).toContain('import("../telas/agenda/TelaAgenda")');
    expect(lista).not.toMatch(/from "\.\.\/telas\//);
  });

  it("as telas públicas também são carregadas sob demanda", () => {
    const app = FONTES["./App.tsx"];
    expect(app).not.toMatch(/from "\.\/auth\/Tela/);
    expect(app).toContain('import("./auth/TelaLogin")');
  });
});
