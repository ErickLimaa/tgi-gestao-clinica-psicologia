/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/testes/preparacao.ts"],
    // A máquina de quem roda pode estar em qualquer fuso. Com UTC fixo, o teste
    // prova que a conversão para o fuso da clínica não depende do relógio local.
    // O VITE_API_URL dos testes é próprio, para não depender do .env de quem roda.
    env: { TZ: "UTC", VITE_API_URL: "http://api.teste" },
  },
});
