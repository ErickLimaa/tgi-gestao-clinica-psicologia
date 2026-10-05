// Roda antes de cada arquivo de teste. Cada teste começa com o armazenamento
// vazio e sem simulações sobrando do anterior.

import { afterEach, beforeEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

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
