import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";

import { ROTAS } from "./App";
import { MARCA } from "./marca";

document.title = MARCA.nome;

// Roteador de dados: permite o aviso de saída com texto clínico não salvo (DF4-3).
const roteador = createBrowserRouter(ROTAS);

createRoot(document.getElementById("raiz")!).render(
  <StrictMode>
    <RouterProvider router={roteador} />
  </StrictMode>,
);
