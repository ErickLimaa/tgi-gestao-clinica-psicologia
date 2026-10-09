import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import {
  ADMIN,
  campo,
  chamadas,
  corpoEnviado,
  digitar,
  escolherOpcao,
  PSICOLOGA,
  renderizarApp,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { ADULTO, AGORA_TESTE, COM_NOME_SOCIAL, MAE, MENOR } from "../../testes/pacientes";
import type { AtendimentosDoMes, PacienteDetalhe, Responsavel, Usuario } from "../../api/tipos";

// As telas são carregadas sob demanda (DF3-5). Importá-las aqui faz o Vitest
// prepará-las antes dos testes, e o import() da rota fica imediato.
import "./TelaDetalhePaciente";

const INATIVO: PacienteDetalhe = {
  ...ADULTO,
  ativo: false,
  inativado_em: "2026-10-06T10:00:00-03:00",
  atualizado_em: "2026-10-06T10:00:00-03:00",
};

const PAI: Responsavel = {
  ...MAE,
  id: "bbbbbbbb-0000-0000-0000-000000000002",
  nome: "Paulo Pereira",
  cpf: null,
  vinculo: "pai",
  autorizacao_atendimento_em: null,
};

/** Últimos 12 meses, do mais recente para o mais antigo (DF8-13). */
const MESES: AtendimentosDoMes[] = Array.from({ length: 12 }, (_, indice) => {
  const mes = 10 - indice;
  return {
    mes: mes > 0 ? `2026-${String(mes).padStart(2, "0")}` : `2025-${String(mes + 12).padStart(2, "0")}`,
    realizados: indice === 0 ? 3 : 0,
    faltas: indice === 0 ? 1 : 0,
    cancelados: indice === 0 ? 2 : 0,
  };
});

/** Respostas em sequência: cada chamada recebe a próxima, e a última se repete. */
function emSequencia(...respostas: Response[]) {
  let vez = 0;
  return () => respostas[Math.min(vez++, respostas.length - 1)].clone();
}

async function abrirDetalhe(
  paciente: PacienteDetalhe,
  rotas: Parameters<typeof simularApiLogado>[1] = {},
  usuario: Usuario = SECRETARIA,
) {
  const api = simularApiLogado(usuario, {
    [`GET /api/pacientes/${paciente.id}/atendimentos-por-mes`]: respostaJson(200, MESES),
    [`GET /api/pacientes/${paciente.id}`]: respostaJson(200, paciente),
    ...rotas,
  });
  renderizarApp(`/pacientes/${paciente.id}`);
  await screen.findByRole("heading", { name: paciente.nome_social ?? paciente.nome_completo });
  return api;
}

function dialogo(nome: string) {
  return screen.getByRole("dialog", { name: nome });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("detalhe do paciente", () => {
  it("mostra os dados cadastrais formatados, a idade e a situação", async () => {
    await abrirDetalhe(ADULTO);

    expect(screen.getByText("36 anos")).toBeTruthy();
    expect(screen.getByText("Ativo")).toBeTruthy();
    expect(screen.getByText("15/03/1990")).toBeTruthy();
    expect(screen.getByText("123.456.789-09")).toBeTruthy();
    expect(screen.getByText("R$ 150,00")).toBeTruthy();
    expect(screen.getByText("maria@exemplo.com")).toBeTruthy();
    expect(screen.getByText("Nenhum responsável cadastrado.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Editar" }).getAttribute("href")).toBe(
      `/pacientes/${ADULTO.id}/editar`,
    );
  });

  it("nome social em destaque no cabeçalho, com o nome completo abaixo", async () => {
    await abrirDetalhe(COM_NOME_SOCIAL);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Alex Lima");
    expect(screen.getAllByText("Alexandre Lima").length).toBeGreaterThan(0);
  });

  it("paciente inexistente mostra o detalhe do backend", async () => {
    const id = "aaaaaaaa-0000-0000-0000-000000000099";
    simularApiLogado(SECRETARIA, {
      [`GET /api/pacientes/${id}`]: respostaJson(404, { detalhe: "Paciente não encontrado." }),
    });
    renderizarApp(`/pacientes/${id}`);
    expect(await screen.findByText("Paciente não encontrado.")).toBeTruthy();
  });

  it("desativar pede confirmação e chama a rota", async () => {
    const api = await abrirDetalhe(ADULTO, {
      [`GET /api/pacientes/${ADULTO.id}`]: emSequencia(respostaJson(200, ADULTO), respostaJson(200, INATIVO)),
      [`POST /api/pacientes/${ADULTO.id}/desativar`]: respostaJson(200, INATIVO),
    });

    fireEvent.click(screen.getByRole("button", { name: "Desativar" }));
    const confirmacao = dialogo("Desativar paciente");
    expect(chamadas(api)).not.toContain(`POST /api/pacientes/${ADULTO.id}/desativar`);

    fireEvent.click(within(confirmacao).getByRole("button", { name: "Desativar" }));
    expect(await screen.findByText("Paciente desativado.")).toBeTruthy();
    expect(chamadas(api)).toContain(`POST /api/pacientes/${ADULTO.id}/desativar`);
    expect(await screen.findByRole("button", { name: "Reativar" })).toBeTruthy();
    expect(screen.getByText("Inativo")).toBeTruthy();
  });

  it("cancelar a confirmação não desativa", async () => {
    const api = await abrirDetalhe(ADULTO);
    fireEvent.click(screen.getByRole("button", { name: "Desativar" }));
    fireEvent.click(within(dialogo("Desativar paciente")).getByRole("button", { name: "Cancelar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("409 de agendamentos em aberto mostra o detalhe do backend", async () => {
    const detalhe =
      "Este paciente tem 2 agendamentos futuros em aberto. " +
      "Cancele ou remarque esses atendimentos antes de desativar o paciente.";
    await abrirDetalhe(ADULTO, {
      [`POST /api/pacientes/${ADULTO.id}/desativar`]: respostaJson(409, { detalhe }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Desativar" }));
    fireEvent.click(within(dialogo("Desativar paciente")).getByRole("button", { name: "Desativar" }));

    expect(await within(dialogo("Desativar paciente")).findByText(detalhe)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reativar" })).toBeNull();
  });

  it("reativar chama a rota e mostra o paciente ativo", async () => {
    const api = await abrirDetalhe(INATIVO, {
      [`GET /api/pacientes/${ADULTO.id}`]: emSequencia(respostaJson(200, INATIVO), respostaJson(200, ADULTO)),
      [`POST /api/pacientes/${ADULTO.id}/reativar`]: respostaJson(200, ADULTO),
    });
    expect(screen.getByText("Inativo")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Reativar" }));
    expect(await screen.findByText("Paciente reativado.")).toBeTruthy();
    expect(chamadas(api)).toContain(`POST /api/pacientes/${ADULTO.id}/reativar`);
    expect(screen.getByRole("button", { name: "Desativar" })).toBeTruthy();
  });
});

describe("detalhe do paciente: F8", () => {
  it("o conteúdo fica num contêiner largo e o telefone aparece formatado (DF8-1, DF8-6)", async () => {
    await abrirDetalhe({ ...ADULTO, telefone: "12945872589", contato_emergencia_nome: "Joana", contato_emergencia_telefone: "1245872589" });

    expect(screen.getByTestId("conteudo").className).toContain("MuiContainer-maxWidthLg");
    expect(screen.getByText("(12) 94587-2589")).toBeTruthy();
    expect(screen.getByText("Joana, (12) 4587-2589")).toBeTruthy();
  });

  it("Desativar é um botão de texto vermelho, separado das outras ações (DF8-2)", async () => {
    await abrirDetalhe(ADULTO);
    const desativar = screen.getByRole("button", { name: "Desativar" });
    expect(desativar.className).toContain("MuiButton-text");
    expect(desativar.className).toContain("MuiButton-colorError");
  });

  it("a secretária vê os atendimentos por mês de todos os psicólogos (DF8-13)", async () => {
    const api = await abrirDetalhe(ADULTO);
    const secao = await screen.findByRole("region", { name: "Atendimentos por mês" });

    expect(await within(secao).findByText("outubro de 2026")).toBeTruthy();
    expect(within(secao).getByText("Últimos 12 meses.")).toBeTruthy();
    // Cabeçalho mais 12 meses
    expect(within(secao).getAllByRole("row")).toHaveLength(13);
    const outubro = within(secao).getByText("outubro de 2026").closest("tr") as HTMLElement;
    expect([...outubro.querySelectorAll("td")].map((c) => c.textContent)).toEqual(["outubro de 2026", "3", "1", "2"]);
    expect(within(secao).getByText("novembro de 2025")).toBeTruthy();
    expect(chamadas(api)).toContain(`GET /api/pacientes/${ADULTO.id}/atendimentos-por-mes`);
  });

  it("o psicólogo vê a seção avisando que são só os atendimentos dele (DF8-13)", async () => {
    await abrirDetalhe(ADULTO, {}, PSICOLOGA);
    const secao = await screen.findByRole("region", { name: "Atendimentos por mês" });

    expect(within(secao).getByText("Últimos 12 meses, só os seus atendimentos com este paciente.")).toBeTruthy();
    expect(await within(secao).findByText("outubro de 2026")).toBeTruthy();
  });

  it("o administrador não vê a seção nem chama a rota (DF8-13)", async () => {
    const api = await abrirDetalhe(ADULTO, {}, ADMIN);

    expect(screen.queryByRole("region", { name: "Atendimentos por mês" })).toBeNull();
    expect(chamadas(api)).not.toContain(`GET /api/pacientes/${ADULTO.id}/atendimentos-por-mes`);
  });

  it("o erro da rota aparece só na seção", async () => {
    await abrirDetalhe(ADULTO, {
      [`GET /api/pacientes/${ADULTO.id}/atendimentos-por-mes`]: respostaJson(403, {
        detalhe: "Os atendimentos por mês são vistos só pela secretária e pelo psicólogo.",
      }),
    });
    const secao = await screen.findByRole("region", { name: "Atendimentos por mês" });

    expect(
      await within(secao).findByText("Os atendimentos por mês são vistos só pela secretária e pelo psicólogo."),
    ).toBeTruthy();
    expect(screen.getByText("36 anos")).toBeTruthy();
  });
});

describe("responsáveis no detalhe", () => {
  it("lista os responsáveis com vínculo, CPF e data formatados", async () => {
    await abrirDetalhe(MENOR);
    const tabela = screen.getByRole("table", { name: "Responsáveis legais" });
    expect(within(tabela).getByText("Carla Pereira")).toBeTruthy();
    expect(within(tabela).getByText("Mãe")).toBeTruthy();
    expect(within(tabela).getByText("987.654.321-00")).toBeTruthy();
    expect(within(tabela).getByText("01/09/2026")).toBeTruthy();
  });

  it("acrescentar envia o responsável e recarrega a lista", async () => {
    const api = await abrirDetalhe(MENOR, {
      [`GET /api/pacientes/${MENOR.id}`]: emSequencia(
        respostaJson(200, MENOR),
        respostaJson(200, { ...MENOR, responsaveis: [MAE, PAI] }),
      ),
      [`POST /api/pacientes/${MENOR.id}/responsaveis`]: respostaJson(201, PAI),
    });

    fireEvent.click(screen.getByRole("button", { name: "Acrescentar responsável" }));
    const janela = dialogo("Acrescentar responsável");
    digitar("Nome", "Paulo Pereira", janela);
    digitar("Telefone", "(11) 98888-1111", janela);
    escolherOpcao("Vínculo", "Pai", janela);
    fireEvent.click(within(janela).getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Responsável cadastrado.")).toBeTruthy();
    expect(corpoEnviado(api, `POST /api/pacientes/${MENOR.id}/responsaveis`)).toEqual({
      nome: "Paulo Pereira",
      cpf: null,
      telefone: "(11) 98888-1111",
      vinculo: "pai",
      autorizacao_atendimento_em: null,
    });
    expect(await screen.findByText("Paulo Pereira")).toBeTruthy();
  });

  it("acrescentar sem os obrigatórios não envia", async () => {
    const api = await abrirDetalhe(MENOR);
    fireEvent.click(screen.getByRole("button", { name: "Acrescentar responsável" }));
    const janela = dialogo("Acrescentar responsável");
    fireEvent.click(within(janela).getByRole("button", { name: "Salvar" }));

    expect(await within(janela).findByText("Informe o nome do responsável.")).toBeTruthy();
    expect(chamadas(api).filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("erro do backend no diálogo marca o campo", async () => {
    const mensagem = "Este CPF não é válido. Confira os números digitados.";
    await abrirDetalhe(MENOR, {
      [`POST /api/pacientes/${MENOR.id}/responsaveis`]: respostaJson(422, {
        detalhe: mensagem,
        erros: [{ campo: "cpf", mensagem }],
      }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Acrescentar responsável" }));
    const janela = dialogo("Acrescentar responsável");
    digitar("Nome", "Paulo Pereira", janela);
    digitar("Telefone", "(11) 98888-1111", janela);
    escolherOpcao("Vínculo", "Pai", janela);
    digitar("CPF", "11111111111", janela);
    fireEvent.click(within(janela).getByRole("button", { name: "Salvar" }));

    expect(await within(janela).findAllByText(mensagem)).toHaveLength(2);
    expect(campo("CPF", janela).getAttribute("aria-invalid")).toBe("true");
  });

  it("editar carrega os dados e envia o atualizado_em", async () => {
    const alterada = { ...MAE, telefone: "(11) 95555-3333", atualizado_em: "2026-10-06T11:00:00-03:00" };
    const api = await abrirDetalhe(MENOR, {
      [`GET /api/pacientes/${MENOR.id}`]: emSequencia(
        respostaJson(200, MENOR),
        respostaJson(200, { ...MENOR, responsaveis: [alterada] }),
      ),
      [`PATCH /api/responsaveis/${MAE.id}`]: respostaJson(200, alterada),
    });

    fireEvent.click(screen.getByRole("button", { name: "Editar responsável 1" }));
    const janela = dialogo("Editar responsável");
    expect(campo("Nome", janela).value).toBe("Carla Pereira");
    expect(campo("CPF", janela).value).toBe("987.654.321-00");
    digitar("Telefone", "(11) 95555-3333", janela);
    fireEvent.click(within(janela).getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Responsável atualizado.")).toBeTruthy();
    expect(corpoEnviado(api, `PATCH /api/responsaveis/${MAE.id}`)).toEqual({
      nome: "Carla Pereira",
      cpf: "98765432100",
      telefone: "(11) 95555-3333",
      vinculo: "mae",
      autorizacao_atendimento_em: "2026-09-01",
      atualizado_em: MAE.atualizado_em,
    });
  });

  it("409 do controle otimista no responsável recarrega o diálogo com o aviso", async () => {
    const alterada = { ...MAE, nome: "Carla P. Souza", atualizado_em: "2026-10-06T11:00:00-03:00" };
    await abrirDetalhe(MENOR, {
      [`GET /api/pacientes/${MENOR.id}`]: emSequencia(
        respostaJson(200, MENOR),
        respostaJson(200, { ...MENOR, responsaveis: [alterada] }),
      ),
      [`PATCH /api/responsaveis/${MAE.id}`]: respostaJson(409, {
        detalhe: "Este responsável foi alterado por outra pessoa enquanto você editava.",
      }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Editar responsável 1" }));
    const janela = dialogo("Editar responsável");
    digitar("Telefone", "(11) 95555-3333", janela);
    fireEvent.click(within(janela).getByRole("button", { name: "Salvar" }));

    expect(
      await within(janela).findByText("Outra pessoa alterou este responsável. Os dados foram recarregados."),
    ).toBeTruthy();
    expect(campo("Nome", janela).value).toBe("Carla P. Souza");
    expect(campo("Telefone", janela).value).toBe(MAE.telefone);
  });

  it("409 de CPF repetido no responsável só mostra o detalhe", async () => {
    const detalhe = "Já existe um responsável com este CPF cadastrado para o paciente.";
    await abrirDetalhe(MENOR, {
      [`PATCH /api/responsaveis/${MAE.id}`]: respostaJson(409, { detalhe }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Editar responsável 1" }));
    const janela = dialogo("Editar responsável");
    digitar("CPF", "11122233344", janela);
    fireEvent.click(within(janela).getByRole("button", { name: "Salvar" }));

    expect(await within(janela).findByText(detalhe)).toBeTruthy();
    expect(campo("CPF", janela).value).toBe("111.222.333-44");
  });

  it("excluir pede confirmação e chama a rota", async () => {
    const api = await abrirDetalhe(MENOR, {
      [`GET /api/pacientes/${MENOR.id}`]: emSequencia(
        respostaJson(200, { ...MENOR, responsaveis: [MAE, PAI] }),
        respostaJson(200, MENOR),
      ),
      [`DELETE /api/responsaveis/${PAI.id}`]: new Response(null, { status: 204 }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Excluir responsável 2" }));
    const confirmacao = dialogo("Excluir responsável");
    expect(within(confirmacao).getByText(/Paulo Pereira/)).toBeTruthy();
    expect(chamadas(api)).not.toContain(`DELETE /api/responsaveis/${PAI.id}`);

    fireEvent.click(within(confirmacao).getByRole("button", { name: "Excluir" }));
    expect(await screen.findByText("Responsável excluído.")).toBeTruthy();
    expect(chamadas(api)).toContain(`DELETE /api/responsaveis/${PAI.id}`);
    await waitFor(() => expect(screen.queryByText("Paulo Pereira")).toBeNull());
  });

  it("409 do último responsável de um menor mostra o detalhe", async () => {
    const detalhe =
      "Este é o único responsável legal de um paciente menor de 18 anos. " +
      "Cadastre outro responsável antes de excluir este.";
    await abrirDetalhe(MENOR, {
      [`DELETE /api/responsaveis/${MAE.id}`]: respostaJson(409, { detalhe }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Excluir responsável 1" }));
    fireEvent.click(within(dialogo("Excluir responsável")).getByRole("button", { name: "Excluir" }));

    expect(await within(dialogo("Excluir responsável")).findByText(detalhe)).toBeTruthy();
    // O responsável continua; a tabela fica oculta para leitores de tela enquanto o diálogo está aberto.
    const tabela = screen.getByRole("table", { name: "Responsáveis legais", hidden: true });
    expect(within(tabela).getByText("Carla Pereira")).toBeTruthy();
  });
});
