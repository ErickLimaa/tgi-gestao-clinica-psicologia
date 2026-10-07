// Segurança das telas de pacientes: depois de buscar, abrir e editar um
// paciente, nenhum dado dele vai para o armazenamento do navegador, para o
// console ou para o endereço (regra 6 do plano, aplicada ao dado cadastral).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import {
  chamadas,
  digitar,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { ADULTO, AGORA_TESTE } from "../../testes/pacientes";
import { CHAVE_TOKEN } from "../../auth/token";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "./TelaListaPacientes";
import "./TelaDetalhePaciente";
import "./TelaFormularioPaciente";

const ALTERADO = { ...ADULTO, telefone: "(11) 97777-2222", atualizado_em: "2026-10-06T11:00:00-03:00" };

// Tudo o que identifica a paciente de exemplo.
const DADOS_PESSOAIS = [
  "Maria",
  "Souza",
  "12345678909",
  "123.456.789-09",
  "123456",
  "99999-0000",
  "97777-2222",
  "maria@exemplo.com",
  "1990-03-15",
];


const METODOS_DO_CONSOLE = ["log", "info", "warn", "error", "debug"] as const;

function semDadoPessoal(texto: string): void {
  for (const dado of DADOS_PESSOAIS) {
    expect(texto).not.toContain(dado);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("segurança dos dados do paciente", () => {
  it("buscar, abrir e editar não deixa dado do paciente no navegador, no console nem no endereço", async () => {
    const espioes = METODOS_DO_CONSOLE.map((metodo) => vi.spyOn(console, metodo));
    localStorage.setItem("clinica.email", "sara@clinica.com");
    let leituras = 0;
    const api = simularApiLogado(SECRETARIA, {
      "GET /api/pacientes": respostaJson(200, [ADULTO]),
      [`GET /api/pacientes/${ADULTO.id}`]: () => {
        leituras += 1;
        return respostaJson(200, leituras < 3 ? ADULTO : ALTERADO);
      },
      [`PATCH /api/pacientes/${ADULTO.id}`]: respostaJson(200, ALTERADO),
    });
    const enderecos: string[] = [];
    const anotarEndereco = () => enderecos.push(screen.getByTestId("endereco").textContent ?? "");

    renderizarAppComEndereco("/pacientes");
    await screen.findByRole("table", { name: "Pacientes" });

    // Busca pelo nome e pelo CPF
    digitar("Buscar por nome ou CPF", "Maria");
    await waitFor(() => expect(chamadas(api)).toContain("GET /api/pacientes?busca=Maria&ativo=true"));
    anotarEndereco();
    digitar("Buscar por nome ou CPF", "123.456");
    await waitFor(() => expect(chamadas(api)).toContain("GET /api/pacientes?busca=123.456&ativo=true"));
    anotarEndereco();

    // Abre o detalhe
    const tabela = await screen.findByRole("table", { name: "Pacientes" });
    fireEvent.click(within(tabela).getByText("Maria Souza"));
    await screen.findByRole("heading", { name: "Maria Souza" });
    anotarEndereco();

    // Edita
    fireEvent.click(screen.getByRole("link", { name: "Editar" }));
    await screen.findByDisplayValue("Maria Souza");
    anotarEndereco();
    digitar("Telefone", "(11) 97777-2222");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Cadastro atualizado.")).toBeTruthy();
    await screen.findByText("(11) 97777-2222");
    anotarEndereco();

    expect(enderecos).toEqual([
      "/pacientes",
      "/pacientes",
      `/pacientes/${ADULTO.id}`,
      `/pacientes/${ADULTO.id}/editar`,
      `/pacientes/${ADULTO.id}`,
    ]);
    enderecos.forEach(semDadoPessoal);

    // sessionStorage só com o token; localStorage no máximo com o e-mail lembrado.
    expect(Object.keys(sessionStorage)).toEqual([CHAVE_TOKEN]);
    expect(Object.keys(localStorage)).toEqual(["clinica.email"]);
    semDadoPessoal(JSON.stringify({ ...sessionStorage }));
    semDadoPessoal(JSON.stringify({ ...localStorage }));

    // O histórico do navegador também não guarda o dado no estado da navegação.
    semDadoPessoal(JSON.stringify(window.history.state ?? null));

    for (const espiao of espioes) {
      for (const argumentos of espiao.mock.calls) {
        semDadoPessoal(argumentos.map((argumento) => String(argumento)).join(" "));
      }
    }
  });
});
