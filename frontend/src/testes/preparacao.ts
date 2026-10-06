// Roda antes de cada arquivo de teste. Cada teste começa com o armazenamento
// vazio e sem simulações sobrando do anterior.

import { afterEach, beforeEach, vi } from "vitest";
import { cleanup, configure } from "@testing-library/react";

// A primeira renderização de uma tela com tabela e seletor de data passa de 1 s
// quando a suíte inteira roda em paralelo. O findBy espera até 5 s; um teste
// que passa não fica mais lento por isso.
configure({ asyncUtilTimeout: 5000 });

// Nenhum teste acessa a rede: sem simulação explícita, o fetch falha o teste.
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Teste tentou acessar a rede sem simular o fetch.");
    }),
  );
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
