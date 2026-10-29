import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import type { Usuario } from "../../api/tipos";
import {
  ADMIN,
  chamadas,
  corpoEnviado,
  digitarData,
  escolherOpcao,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
} from "../../testes/auxiliares";
import { configuracao, GRADE, OUTRO_PSICOLOGO } from "../../testes/administracao";
import { AGORA_TESTE } from "../../testes/pacientes";
import { navegacaoExterna } from "./retornoGoogle";

import "./TelaConfiguracoes";

function campoDeHora(nome: string): HTMLInputElement {
  return document.querySelector(`input[name="${nome}"]`) as HTMLInputElement;
}

type Rotas = Parameters<typeof simularApiLogado>[1];

const DESCONECTADO = { conectada: false, conectada_em: null, pendentes: 0 };
const CONECTADO = { conectada: true, conectada_em: "2026-10-01T14:30:00-03:00", pendentes: 2 };
const SEGUNDA_MANHA = GRADE[1];

function rotasDe(psicologoId: string, extras: Rotas = {}): Rotas {
  return {
    [`GET /api/usuarios/${psicologoId}/configuracao`]: respostaJson(200, configuracao({ psicologo_id: psicologoId })),
    [`GET /api/usuarios/${psicologoId}/horarios`]: respostaJson(200, GRADE),
    ...extras,
  };
}

function abrir(usuario: Usuario = PSICOLOGA, rotas: Rotas = {}, rota = "/configuracoes") {
  const api = simularApiLogado(usuario, {
    ...rotasDe(PSICOLOGA.id),
    "GET /api/integracoes/google": respostaJson(200, DESCONECTADO),
    "GET /api/usuarios/psicologos": respostaJson(200, [{ id: PSICOLOGA.id, nome: PSICOLOGA.nome }, OUTRO_PSICOLOGO]),
    ...rotas,
  });
  renderizarAppComEndereco(rota);
  return api;
}

const endereco = () => screen.getByTestId("endereco").textContent;
const dia = (nome: string) => screen.getByRole("group", { name: nome });

async function esperarGrade() {
  return screen.findByRole("group", { name: "Segunda-feira" });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("configurações: permissões", () => {
  it("a secretária não acessa", async () => {
    simularApiLogado(SECRETARIA, {});
    renderizarAppComEndereco("/configuracoes");

    expect(await screen.findByText("Você não tem acesso a esta tela.")).toBeTruthy();
  });

  it("o psicólogo abre na própria configuração, com o seletor e o Google", async () => {
    abrir();
    await esperarGrade();

    expect(screen.getByRole("combobox", { name: /Psicólogo/ }).textContent).toContain(`${PSICOLOGA.nome} (você)`);
    expect(await screen.findByRole("region", { name: "Google Calendar" })).toBeTruthy();
  });

  it("sem acesso administrativo, não há seletor", async () => {
    // Estado anterior à migração 003; a tela continua lendo a flag.
    abrir({ ...PSICOLOGA, acesso_administrativo: false });
    await esperarGrade();

    expect(screen.queryByRole("combobox", { name: /Psicólogo/ })).toBeNull();
  });

  it("o administrador escolhe o psicólogo no seletor e não vê o Google", async () => {
    const api = abrir(ADMIN, rotasDe(OUTRO_PSICOLOGO.id));
    expect(await screen.findByText("Escolha o psicólogo para ver a configuração e os horários.")).toBeTruthy();

    escolherOpcao("Psicólogo", OUTRO_PSICOLOGO.nome);
    await esperarGrade();

    expect(chamadas(api)).toContain(`GET /api/usuarios/${OUTRO_PSICOLOGO.id}/configuracao`);
    expect(screen.queryByRole("region", { name: "Google Calendar" })).toBeNull();
  });

  it("o psicólogo vê o Google só na própria configuração", async () => {
    abrir(PSICOLOGA, rotasDe(OUTRO_PSICOLOGO.id));
    expect(await screen.findByRole("region", { name: "Google Calendar" })).toBeTruthy();

    escolherOpcao("Psicólogo", OUTRO_PSICOLOGO.nome);

    await waitFor(() => expect(screen.queryByRole("region", { name: "Google Calendar" })).toBeNull());
  });
});

describe("configurações: atendimento", () => {
  it("salva os quatro campos com o atualizado_em lido", async () => {
    const api = abrir(PSICOLOGA, {
      [`PUT /api/usuarios/${PSICOLOGA.id}/configuracao`]: respostaJson(
        200,
        configuracao({ duracao_sessao_minutos: 45, atualizado_em: "2026-10-06T12:00:00-03:00" }),
      ),
    });
    const secao = await screen.findByRole("region", { name: "Atendimento" });
    expect(within(secao).getByText("Usadas na sugestão de cobrança da falta e do cancelamento pelo paciente.")).toBeTruthy();
    await waitFor(() => expect((within(secao).getByLabelText(/Duração da sessão/) as HTMLInputElement).value).toBe("50"));

    fireEvent.change(within(secao).getByLabelText(/Duração da sessão/), { target: { value: "45" } });
    fireEvent.click(within(secao).getByLabelText("Cobrar falta"));
    fireEvent.click(within(secao).getByRole("button", { name: "Salvar atendimento" }));

    expect(await screen.findByText("Configuração salva.")).toBeTruthy();
    expect(corpoEnviado(api, `PUT /api/usuarios/${PSICOLOGA.id}/configuracao`)).toEqual({
      duracao_sessao_minutos: 45,
      antecedencia_cancelamento_horas: 24,
      cobra_falta: true,
      cobra_cancelamento_tardio: true,
      atualizado_em: "2026-10-02T09:00:00-03:00",
    });
  });

  it("409 com versão mais nova recarrega com o aviso (DF2-5)", async () => {
    let leituras = 0;
    abrir(PSICOLOGA, {
      [`GET /api/usuarios/${PSICOLOGA.id}/configuracao`]: () => {
        leituras += 1;
        return respostaJson(
          200,
          leituras === 1
            ? configuracao()
            : configuracao({ duracao_sessao_minutos: 30, atualizado_em: "2026-10-06T11:00:00-03:00" }),
        );
      },
      [`PUT /api/usuarios/${PSICOLOGA.id}/configuracao`]: respostaJson(409, {
        detalhe: "A configuração foi alterada por outra pessoa.",
      }),
    });
    const secao = await screen.findByRole("region", { name: "Atendimento" });
    await waitFor(() => expect((within(secao).getByLabelText(/Duração da sessão/) as HTMLInputElement).value).toBe("50"));

    fireEvent.click(within(secao).getByRole("button", { name: "Salvar atendimento" }));

    expect(await within(secao).findByText(/Outra pessoa alterou esta configuração/)).toBeTruthy();
    expect((within(secao).getByLabelText(/Duração da sessão/) as HTMLInputElement).value).toBe("30");
  });

  it("422 do backend destaca o campo com a mensagem", async () => {
    abrir(PSICOLOGA, {
      [`PUT /api/usuarios/${PSICOLOGA.id}/configuracao`]: respostaJson(422, {
        detalhe: "A duração da sessão deve ser maior que zero.",
        erros: [{ campo: "duracao_sessao_minutos", mensagem: "A duração da sessão deve ser maior que zero." }],
      }),
    });
    const secao = await screen.findByRole("region", { name: "Atendimento" });
    await waitFor(() => expect((within(secao).getByLabelText(/Duração da sessão/) as HTMLInputElement).value).toBe("50"));

    fireEvent.change(within(secao).getByLabelText(/Duração da sessão/), { target: { value: "0" } });
    fireEvent.click(within(secao).getByRole("button", { name: "Salvar atendimento" }));

    expect(await within(secao).findAllByText("A duração da sessão deve ser maior que zero.")).toHaveLength(2);
  });
});

describe("configurações: grade de horários", () => {
  it("agrupa os blocos por dia, com o aviso da grade", async () => {
    abrir();
    await esperarGrade();

    expect(screen.getByText("Os agendamentos já marcados não mudam; a grade vale para os próximos.")).toBeTruthy();
    const segunda = within(dia("Segunda-feira"));
    expect(segunda.getAllByRole("button", { name: /Editar o horário/ }).map((item) => item.textContent)).toEqual([
      "08:00 às 12:00",
      "13:00 às 18:00",
    ]);
    expect(within(dia("Quarta-feira")).getByText("09:00 às 17:00")).toBeTruthy();
    expect(within(dia("Terça-feira")).getByText("Sem atendimento")).toBeTruthy();
    for (const nome of ["Quinta-feira", "Sexta-feira", "Sábado", "Domingo"]) {
      expect(within(dia(nome)).getByText("Sem atendimento")).toBeTruthy();
    }
  });

  it("dia sem horário tem o botão Acrescentar; dia com horário, só o + depois do último bloco", async () => {
    abrir();
    await esperarGrade();

    const terca = within(dia("Terça-feira"));
    expect(terca.getByRole("button", { name: "Acrescentar horário: Terça-feira" }).textContent).toContain(
      "Acrescentar",
    );
    expect(terca.queryByRole("button", { name: /Acrescentar outro horário/ })).toBeNull();

    const segunda = within(dia("Segunda-feira"));
    expect(segunda.queryByRole("button", { name: "Acrescentar horário: Segunda-feira" })).toBeNull();
    expect(segunda.queryByText("Sem atendimento")).toBeNull();
    const mais = segunda.getByRole("button", { name: "Acrescentar outro horário: Segunda-feira" });
    expect(mais.textContent).toBe("");
    // Vem logo depois do último bloco do dia.
    const botoes = segunda.getAllByRole("button");
    expect(botoes[botoes.length - 1]).toBe(mais);
    expect(botoes[botoes.length - 2].textContent).toBe("13:00 às 18:00");

    // É um botão de verdade, que recebe o foco pelo Tab (o balão do MUI aparece no
    // foco pelo teclado e ao passar o mouse; aqui, pelo mouse, que o jsdom simula).
    expect(mais.tagName).toBe("BUTTON");
    expect(mais.getAttribute("tabindex")).not.toBe("-1");
    fireEvent.mouseOver(mais);
    expect(await screen.findByRole("tooltip", { name: "Acrescentar outro horário" })).toBeTruthy();
    fireEvent.click(mais);
    expect(await screen.findByRole("dialog", { name: "Novo horário" })).toBeTruthy();
  });

  it("acrescentar envia o dia e as horas", async () => {
    const api = abrir(PSICOLOGA, {
      [`POST /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(201, {
        ...SEGUNDA_MANHA,
        id: "novo",
        dia_semana: 2,
      }),
    });
    await esperarGrade();

    fireEvent.click(screen.getByRole("button", { name: "Acrescentar horário: Terça-feira" }));
    const dialogo = await screen.findByRole("dialog", { name: "Novo horário" });
    digitarData("hora_inicio", "08:00");
    digitarData("hora_fim", "12:00");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Horário acrescentado: Terça-feira, 08:00 às 12:00.")).toBeTruthy();
    expect(corpoEnviado(api, `POST /api/usuarios/${PSICOLOGA.id}/horarios`)).toEqual({
      dia_semana: 2,
      hora_inicio: "08:00",
      hora_fim: "12:00",
    });
  });

  it("editar envia as horas e o atualizado_em do bloco", async () => {
    const api = abrir(PSICOLOGA, {
      [`PATCH /api/horarios/${SEGUNDA_MANHA.id}`]: respostaJson(200, { ...SEGUNDA_MANHA, hora_fim: "11:30:00" }),
    });
    await esperarGrade();

    fireEvent.click(screen.getByRole("button", { name: "Editar o horário de Segunda-feira, 08:00 às 12:00" }));
    const dialogo = await screen.findByRole("dialog", { name: "Editar horário" });
    expect(campoDeHora("hora_inicio").value).toBe("08:00");
    expect(campoDeHora("hora_fim").value).toBe("12:00");
    digitarData("hora_fim", "11:30");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Horário alterado: Segunda-feira, 08:00 às 11:30.")).toBeTruthy();
    expect(corpoEnviado(api, `PATCH /api/horarios/${SEGUNDA_MANHA.id}`)).toEqual({
      dia_semana: 1,
      hora_inicio: "08:00",
      hora_fim: "11:30",
      atualizado_em: SEGUNDA_MANHA.atualizado_em,
    });
  });

  it("excluir pede confirmação e só então chama o DELETE", async () => {
    const api = abrir(PSICOLOGA, {
      [`DELETE /api/horarios/${SEGUNDA_MANHA.id}`]: new Response(null, { status: 204 }),
    });
    await esperarGrade();

    fireEvent.click(screen.getByRole("button", { name: "Editar o horário de Segunda-feira, 08:00 às 12:00" }));
    const dialogo = await screen.findByRole("dialog", { name: "Editar horário" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Excluir" }));
    const confirmacao = await screen.findByRole("dialog", { name: "Excluir horário" });
    expect(chamadas(api)).not.toContain(`DELETE /api/horarios/${SEGUNDA_MANHA.id}`);

    fireEvent.click(within(confirmacao).getByRole("button", { name: "Excluir" }));

    expect(await screen.findByText("Horário excluído: Segunda-feira, 08:00 às 12:00.")).toBeTruthy();
    expect(chamadas(api)).toContain(`DELETE /api/horarios/${SEGUNDA_MANHA.id}`);
  });

  it("sobreposição (409) mostra o detalhe do backend no diálogo", async () => {
    abrir(PSICOLOGA, {
      [`POST /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(409, {
        detalhe: "Este horário se sobrepõe a outro bloco de segunda-feira (08:00 às 12:00).",
      }),
    });
    await esperarGrade();

    fireEvent.click(screen.getByRole("button", { name: "Acrescentar outro horário: Segunda-feira" }));
    const dialogo = await screen.findByRole("dialog", { name: "Novo horário" });
    digitarData("hora_inicio", "11:00");
    digitarData("hora_fim", "14:00");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(
      await within(dialogo).findByText("Este horário se sobrepõe a outro bloco de segunda-feira (08:00 às 12:00)."),
    ).toBeTruthy();
  });

  it("hora inválida (422) do backend mostra o detalhe e a mensagem no campo", async () => {
    abrir(PSICOLOGA, {
      [`POST /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(422, {
        detalhe: "Informe o horário sem fuso, como 08:00.",
        erros: [{ campo: "hora_fim", mensagem: "Informe o horário sem fuso, como 08:00." }],
      }),
    });
    await esperarGrade();

    fireEvent.click(screen.getByRole("button", { name: "Acrescentar horário: Sexta-feira" }));
    const dialogo = await screen.findByRole("dialog", { name: "Novo horário" });
    digitarData("hora_inicio", "08:00");
    digitarData("hora_fim", "12:00");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await within(dialogo).findAllByText("Informe o horário sem fuso, como 08:00.")).toHaveLength(2);
  });

  it.each([
    ["antes", "12:00", "10:00"],
    ["igual", "10:00", "10:00"],
  ])("hora final %s da inicial é recusada na tela, sem chamar a API", async (_, inicio, fim) => {
    const api = abrir(PSICOLOGA);
    await esperarGrade();

    fireEvent.click(screen.getByRole("button", { name: "Acrescentar horário: Sexta-feira" }));
    const dialogo = await screen.findByRole("dialog", { name: "Novo horário" });
    digitarData("hora_inicio", inicio);
    digitarData("hora_fim", fim);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await within(dialogo).findByText("A hora final deve ser depois da hora inicial.")).toBeTruthy();
    expect(chamadas(api).filter((chamada) => chamada.startsWith("POST"))).toEqual([]);

    // Corrigida a hora final, a mensagem some
    digitarData("hora_fim", "18:00");
    await waitFor(() => expect(within(dialogo).queryByText("A hora final deve ser depois da hora inicial.")).toBeNull());
  });

  it("sem as horas, avisa e não chama a API", async () => {
    const api = abrir(PSICOLOGA);
    await esperarGrade();

    fireEvent.click(screen.getByRole("button", { name: "Acrescentar horário: Sexta-feira" }));
    const dialogo = await screen.findByRole("dialog", { name: "Novo horário" });
    digitarData("hora_inicio", "08:00");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await within(dialogo).findByText("Informe a hora inicial e a hora final.")).toBeTruthy();
    expect(chamadas(api).filter((chamada) => chamada.startsWith("POST"))).toEqual([]);
  });

  it("os campos de hora são o TimeField do MUI, e não o campo do navegador", async () => {
    abrir(PSICOLOGA);
    await esperarGrade();

    fireEvent.click(screen.getByRole("button", { name: "Acrescentar horário: Sexta-feira" }));
    const dialogo = await screen.findByRole("dialog", { name: "Novo horário" });

    expect(dialogo.querySelector('input[type="time"]')).toBeNull();
    expect(campoDeHora("hora_inicio")).toBeTruthy();
    expect(campoDeHora("hora_fim")).toBeTruthy();
  });
});

describe("configurações: Google Calendar", () => {
  it("desconectado mostra o botão de conectar, que usa a URL devolvida pela API", async () => {
    const abrirGoogle = vi.spyOn(navegacaoExterna, "abrir").mockImplementation(() => undefined);
    abrir(PSICOLOGA, {
      "GET /api/integracoes/google/autorizar": respostaJson(200, { url: "https://accounts.google.com/o/oauth2?x=1" }),
    });
    const secao = await screen.findByRole("region", { name: "Google Calendar" });
    expect(await within(secao).findByText("Não conectado.")).toBeTruthy();

    fireEvent.click(within(secao).getByRole("button", { name: "Conectar ao Google Calendar" }));

    await waitFor(() => expect(abrirGoogle).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2?x=1"));
  });

  it("conectado mostra desde quando e os pendentes", async () => {
    abrir(PSICOLOGA, { "GET /api/integracoes/google": respostaJson(200, CONECTADO) });
    const secao = await screen.findByRole("region", { name: "Google Calendar" });

    expect(await within(secao).findByText("Conectado")).toBeTruthy();
    expect(within(secao).getByText(/desde 01\/10\/2026 14:30/)).toBeTruthy();
    expect(within(secao).getByText(/2 agendamentos pendentes de envio/)).toBeTruthy();
    expect(within(secao).queryByRole("button", { name: "Conectar ao Google Calendar" })).toBeNull();
  });

  it("desconectar pede confirmação", async () => {
    const api = abrir(PSICOLOGA, {
      "GET /api/integracoes/google": respostaJson(200, CONECTADO),
      "POST /api/integracoes/google/desconectar": respostaJson(200, {
        conectada: false,
        revogado_no_google: true,
        motivo: null,
      }),
    });
    const secao = await screen.findByRole("region", { name: "Google Calendar" });
    fireEvent.click(await within(secao).findByRole("button", { name: "Desconectar" }));

    const confirmacao = await screen.findByRole("dialog", { name: "Desconectar o Google Calendar" });
    expect(chamadas(api)).not.toContain("POST /api/integracoes/google/desconectar");
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Desconectar" }));

    expect(await screen.findByText("Google Calendar desconectado.")).toBeTruthy();
    expect(chamadas(api)).toContain("POST /api/integracoes/google/desconectar");
  });

  it("reenviar pendentes mostra quantos foram enviados", async () => {
    abrir(PSICOLOGA, {
      "GET /api/integracoes/google": respostaJson(200, CONECTADO),
      "POST /api/integracoes/google/sincronizar": respostaJson(200, { enviados: 2, falhas: 0 }),
    });
    const secao = await screen.findByRole("region", { name: "Google Calendar" });
    fireEvent.click(await within(secao).findByRole("button", { name: "Reenviar pendentes" }));

    expect(await screen.findByText("2 agendamentos enviados ao Google.")).toBeTruthy();
  });

  it("Google não configurado no servidor mostra o detalhe", async () => {
    abrir(PSICOLOGA, {
      "GET /api/integracoes/google": respostaJson(503, {
        detalhe: "A integração com o Google não está configurada neste servidor.",
      }),
    });

    expect(await screen.findByText("A integração com o Google não está configurada neste servidor.")).toBeTruthy();
  });

  it("a volta do Google com sucesso mostra a mensagem e limpa o endereço", async () => {
    abrir(PSICOLOGA, { "GET /api/integracoes/google": respostaJson(200, CONECTADO) }, "/configuracoes#google=conectado&enviados=3&falhas=0");

    expect(await screen.findByText("Google Calendar conectado. 3 agendamentos enviados ao Google.")).toBeTruthy();
    await waitFor(() => expect(endereco()).toBe("/configuracoes"));
  });

  it("a volta do Google com recusa mostra o motivo traduzido e limpa o endereço", async () => {
    abrir(PSICOLOGA, {}, "/configuracoes#google=erro&motivo=recusado");

    expect(
      await screen.findByText("A autorização foi cancelada no Google. O Google Calendar não foi conectado."),
    ).toBeTruthy();
    await waitFor(() => expect(endereco()).toBe("/configuracoes"));
  });

  it("a volta do Google com falhas no envio avisa para reenviar", async () => {
    abrir(PSICOLOGA, { "GET /api/integracoes/google": respostaJson(200, CONECTADO) }, "/configuracoes#google=conectado&enviados=1&falhas=2");

    expect(await screen.findByText(/2 agendamentos não foram enviados ao Google/)).toBeTruthy();
  });
});
