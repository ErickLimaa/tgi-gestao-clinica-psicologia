import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";

import {
  campo,
  chamadas,
  corpoEnviado,
  digitar,
  digitarData,
  escolherOpcao,
  renderizarApp,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { ADULTO, AGORA_TESTE, MENOR } from "../../testes/pacientes";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "./TelaFormularioPaciente";
import "./TelaDetalhePaciente";

const MENSAGEM_MENOR = "Paciente menor de idade: informe ao menos um responsável legal.";

function salvar() {
  fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
}

async function abrirCadastro(rotas: Parameters<typeof simularApiLogado>[1] = {}) {
  const api = simularApiLogado(SECRETARIA, rotas);
  renderizarApp("/pacientes/novo");
  await screen.findByRole("heading", { name: "Novo paciente" });
  return api;
}

function preencherAdulto() {
  digitar("Nome completo", "Maria Souza");
  digitarData("data_nascimento", "15/03/1990");
  digitar("Telefone", "(11) 99999-0000");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("cadastro de paciente", () => {
  it("obrigatórios vazios não são enviados", async () => {
    const api = await abrirCadastro();
    salvar();

    expect(await screen.findByText("Informe o nome completo.")).toBeTruthy();
    expect(screen.getByText("Informe a data de nascimento.")).toBeTruthy();
    expect(screen.getByText("Informe o telefone.")).toBeTruthy();
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("maior sem responsável envia, com CPF só com dígitos, valor com ponto e opcional vazio como null", async () => {
    const api = await abrirCadastro({
      "POST /api/pacientes": respostaJson(201, ADULTO),
      [`GET /api/pacientes/${ADULTO.id}`]: respostaJson(200, ADULTO),
    });
    preencherAdulto();
    digitar("CPF", "12345678909");
    expect(campo("CPF").value).toBe("123.456.789-09");
    digitar("Valor da sessão acordado", "150,5");
    digitar("Nome social", "   ");
    salvar();

    expect(await screen.findByText("Paciente cadastrado.")).toBeTruthy();
    expect(corpoEnviado(api, "POST /api/pacientes")).toEqual({
      nome_completo: "Maria Souza",
      nome_social: null,
      data_nascimento: "1990-03-15",
      cpf: "12345678909",
      telefone: "(11) 99999-0000",
      email: null,
      contato_emergencia_nome: null,
      contato_emergencia_telefone: null,
      valor_sessao_acordado: "150.50",
      responsaveis: [],
    });
  });

  it("valor em formato errado não é enviado", async () => {
    const api = await abrirCadastro();
    preencherAdulto();
    digitar("Valor da sessão acordado", "150.50");
    salvar();

    expect(await screen.findByText("Use vírgula para separar os centavos.")).toBeTruthy();
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("CPF incompleto não é enviado", async () => {
    const api = await abrirCadastro();
    preencherAdulto();
    digitar("CPF", "123456");
    salvar();

    expect(await screen.findByText("O CPF deve ter 11 dígitos.")).toBeTruthy();
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("menor sem responsável mostra o aviso e não envia", async () => {
    const api = await abrirCadastro();
    digitar("Nome completo", "João Pereira");
    digitarData("data_nascimento", "03/05/2015");
    digitar("Telefone", "(11) 99999-0000");

    expect(await screen.findByText(MENSAGEM_MENOR)).toBeTruthy();
    salvar();

    // DF8-5: o aviso aparece uma vez só, no topo
    expect(await screen.findAllByText(MENSAGEM_MENOR)).toHaveLength(1);
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("os campos do paciente e do responsável pedem ao navegador para não preencher (DF8-4)", async () => {
    await abrirCadastro();
    digitarData("data_nascimento", "03/05/2015");
    await screen.findByText(MENSAGEM_MENOR);

    const formulario = document.querySelector("form") as HTMLFormElement;
    expect(formulario.getAttribute("autocomplete")).toBe("off");
    const campos = [...formulario.querySelectorAll("input")].filter(
      (entrada) => entrada.type !== "checkbox" && entrada.type !== "radio" && entrada.type !== "hidden" && !entrada.hasAttribute("aria-hidden"),
    );
    expect(campos.length).toBeGreaterThan(5);
    for (const entrada of campos) {
      expect(entrada.getAttribute("autocomplete"), entrada.id).toBe("nao-preencher");
    }
    // Os nomes não são os que o navegador reconhece (nome, telefone, cpf)
    const nomes = [...formulario.querySelectorAll("input[name]")].map((entrada) => entrada.getAttribute("name") ?? "");
    for (const nome of nomes.filter((n) => n.startsWith("campo-"))) {
      expect(nome).not.toMatch(/nome|telefone|cpf|email/i);
    }
    expect(nomes.filter((n) => n.startsWith("campo-")).length).toBeGreaterThan(3);
  });

  it("Cancelar e Salvar ficam no rodapé do cartão, à direita, com Cancelar antes (F8.1)", async () => {
    await abrirCadastro();
    const salvarBotao = screen.getByRole("button", { name: "Salvar" });
    const cancelar = screen.getByRole("link", { name: "Cancelar" });

    expect(salvarBotao.parentElement).toBe(cancelar.parentElement);
    expect(cancelar.nextElementSibling).toBe(salvarBotao);
    // Dentro do cartão do formulário
    expect(salvarBotao.closest(".MuiPaper-outlined")).toBeTruthy();
  });

  it("maior de idade não mostra o aviso de menor", async () => {
    await abrirCadastro();
    digitarData("data_nascimento", "06/10/2008");
    expect(screen.queryByText(MENSAGEM_MENOR)).toBeNull();
    digitarData("data_nascimento", "07/10/2008");
    expect(await screen.findByText(MENSAGEM_MENOR)).toBeTruthy();
  });

  it("menor com responsável envia o responsável junto", async () => {
    const api = await abrirCadastro({
      "POST /api/pacientes": respostaJson(201, MENOR),
      [`GET /api/pacientes/${MENOR.id}`]: respostaJson(200, MENOR),
    });
    digitar("Nome completo", "João Pereira");
    digitarData("data_nascimento", "03/05/2015");
    digitar("Telefone", "(11) 99999-0000");
    fireEvent.click(screen.getByRole("button", { name: "Acrescentar responsável" }));

    const grupo = screen.getByRole("group", { name: "Responsável 1" });
    digitar("Nome", "Carla Pereira", grupo);
    digitar("Telefone", "(11) 98888-1111", grupo);
    escolherOpcao("Vínculo", "Mãe", grupo);
    digitar("CPF", "987.654.321-00", grupo);
    salvar();

    expect(await screen.findByText("Paciente cadastrado.")).toBeTruthy();
    const corpo = corpoEnviado(api, "POST /api/pacientes") as { responsaveis: unknown[] };
    expect(corpo.responsaveis).toEqual([
      {
        nome: "Carla Pereira",
        cpf: "98765432100",
        telefone: "(11) 98888-1111",
        vinculo: "mae",
        autorizacao_atendimento_em: null,
      },
    ]);
  });

  it("responsável incompleto não é enviado", async () => {
    const api = await abrirCadastro();
    preencherAdulto();
    fireEvent.click(screen.getByRole("button", { name: "Acrescentar responsável" }));
    salvar();

    const grupo = screen.getByRole("group", { name: "Responsável 1" });
    expect(await within(grupo).findByText("Informe o nome do responsável.")).toBeTruthy();
    expect(within(grupo).getByText("Escolha o vínculo.")).toBeTruthy();
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("erro do backend aparece no campo certo, inclusive dentro de um responsável", async () => {
    const mensagemCpf = "Este CPF não é válido. Confira os números digitados.";
    await abrirCadastro({
      "POST /api/pacientes": respostaJson(422, {
        detalhe: mensagemCpf,
        erros: [
          { campo: "responsaveis.1.cpf", mensagem: mensagemCpf },
          { campo: "email", mensagem: "Informe um e-mail válido." },
        ],
      }),
    });
    preencherAdulto();
    digitar("E-mail", "maria@");
    for (const _ of [1, 2]) {
      fireEvent.click(screen.getByRole("button", { name: "Acrescentar responsável" }));
    }
    for (const numero of [1, 2]) {
      const grupo = screen.getByRole("group", { name: `Responsável ${numero}` });
      digitar("Nome", `Responsável ${numero}`, grupo);
      digitar("Telefone", "(11) 98888-1111", grupo);
      escolherOpcao("Vínculo", "Outro", grupo);
      digitar("CPF", "11111111111", grupo);
    }
    salvar();

    expect(await screen.findByText("Informe um e-mail válido.")).toBeTruthy();
    expect(campo("E-mail").getAttribute("aria-invalid")).toBe("true");
    const primeiro = screen.getByRole("group", { name: "Responsável 1" });
    const segundo = screen.getByRole("group", { name: "Responsável 2" });
    expect(campo("CPF", primeiro).getAttribute("aria-invalid")).toBe("false");
    expect(campo("CPF", segundo).getAttribute("aria-invalid")).toBe("true");
    expect(within(segundo).getByText(mensagemCpf)).toBeTruthy();
  });

  it("menor sem responsável recusado pelo backend mostra o detalhe", async () => {
    const detalhe = "Paciente menor de 18 anos precisa de pelo menos um responsável legal no cadastro.";
    await abrirCadastro({ "POST /api/pacientes": respostaJson(422, { detalhe }) });
    preencherAdulto();
    salvar();
    expect(await screen.findByText(detalhe)).toBeTruthy();
  });
});

describe("edição de paciente", () => {
  const ALTERADO = {
    ...ADULTO,
    telefone: "(11) 97777-2222",
    atualizado_em: "2026-10-06T11:00:00-03:00",
  };

  async function abrirEdicao(rotas: Parameters<typeof simularApiLogado>[1]) {
    const api = simularApiLogado(SECRETARIA, rotas);
    renderizarApp(`/pacientes/${ADULTO.id}/editar`);
    await screen.findByRole("heading", { name: "Editar paciente" });
    await screen.findByDisplayValue("Maria Souza");
    return api;
  }

  it("carrega os dados e não mostra os responsáveis", async () => {
    await abrirEdicao({ [`GET /api/pacientes/${ADULTO.id}`]: respostaJson(200, ADULTO) });
    expect(campo("CPF").value).toBe("123.456.789-09");
    expect(campo("Valor da sessão acordado").value).toBe("150,00");
    expect(screen.queryByRole("button", { name: "Acrescentar responsável" })).toBeNull();
  });

  it("envia todos os campos com o atualizado_em lido", async () => {
    const api = await abrirEdicao({
      [`GET /api/pacientes/${ADULTO.id}`]: respostaJson(200, ADULTO),
      [`PATCH /api/pacientes/${ADULTO.id}`]: respostaJson(200, ALTERADO),
    });
    digitar("Telefone", "(11) 97777-2222");
    digitar("E-mail", "");
    salvar();

    expect(await screen.findByText("Cadastro atualizado.")).toBeTruthy();
    expect(corpoEnviado(api, `PATCH /api/pacientes/${ADULTO.id}`)).toEqual({
      nome_completo: "Maria Souza",
      nome_social: null,
      data_nascimento: "1990-03-15",
      cpf: "12345678909",
      telefone: "(11) 97777-2222",
      email: null,
      contato_emergencia_nome: null,
      contato_emergencia_telefone: null,
      valor_sessao_acordado: "150.00",
      atualizado_em: ADULTO.atualizado_em,
    });
  });

  it("409 do controle otimista recarrega os dados com o aviso", async () => {
    let leituras = 0;
    const api = await abrirEdicao({
      [`GET /api/pacientes/${ADULTO.id}`]: () => {
        leituras += 1;
        return respostaJson(200, leituras === 1 ? ADULTO : ALTERADO);
      },
      [`PATCH /api/pacientes/${ADULTO.id}`]: respostaJson(409, {
        detalhe: "Este paciente foi alterado por outra pessoa enquanto você editava.",
      }),
    });
    digitar("Nome social", "Mari");
    salvar();

    expect(
      await screen.findByText("Outra pessoa alterou este cadastro. Os dados foram recarregados."),
    ).toBeTruthy();
    expect(campo("Telefone").value).toBe("(11) 97777-2222");
    expect(campo("Nome social").value).toBe("");
    expect(screen.getByRole("heading", { name: "Editar paciente" })).toBeTruthy();
    expect(chamadas(api).filter((c) => c === `GET /api/pacientes/${ADULTO.id}`)).toHaveLength(2);
  });

  it("409 de CPF repetido só mostra o detalhe e mantém o que foi digitado", async () => {
    await abrirEdicao({
      [`GET /api/pacientes/${ADULTO.id}`]: respostaJson(200, ADULTO),
      [`PATCH /api/pacientes/${ADULTO.id}`]: respostaJson(409, { detalhe: "Este CPF já está cadastrado." }),
    });
    digitar("CPF", "98765432100");
    salvar();

    expect(await screen.findByText("Este CPF já está cadastrado.")).toBeTruthy();
    expect(campo("CPF").value).toBe("987.654.321-00");
    expect(screen.queryByText("Outra pessoa alterou este cadastro. Os dados foram recarregados.")).toBeNull();
  });
});
