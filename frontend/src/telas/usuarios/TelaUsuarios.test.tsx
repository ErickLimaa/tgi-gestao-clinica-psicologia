import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import type { Usuario } from "../../api/tipos";
import {
  ADMIN,
  chamadas,
  corpoEnviado,
  escolherOpcao,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  SECRETARIA,
  simularApiLogado,
  usuarioDeTeste,
} from "../../testes/auxiliares";

import "./TelaUsuarios";

type Rotas = Parameters<typeof simularApiLogado>[1];

const NOVA = usuarioDeTeste({
  id: "00000000-0000-0000-0000-000000000009",
  nome: "Nina Nova",
  email: "nina@clinica.com",
  senha_provisoria: true,
});
const LISTA: Usuario[] = [ADMIN, NOVA, PSICOLOGA, SECRETARIA];

function abrir(rotas: Rotas = {}, usuario: Usuario = ADMIN) {
  const api = simularApiLogado(usuario, { "GET /api/usuarios": respostaJson(200, LISTA), ...rotas });
  renderizarAppComEndereco("/usuarios");
  return api;
}

/** DF8-7: as ações de cada linha ficam num menu com ícone. */
function acaoDaLinha(nome: string, acao: string) {
  fireEvent.click(screen.getByRole("button", { name: `Ações de ${nome}` }));
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: acao }));
}

const tabela = () => screen.findByRole("table", { name: "Usuários" });
/** A linha da tabela (o nome do logado aparece também na barra do topo). */
const linhaDe = (nome: string) =>
  within(screen.getByRole("table", { name: "Usuários" })).getByText(nome, { exact: false }).closest("tr") as HTMLElement;

describe("usuários", () => {
  it("só com acesso administrativo", async () => {
    simularApiLogado(SECRETARIA, {});
    renderizarAppComEndereco("/usuarios");

    expect(await screen.findByText("Você não tem acesso a esta tela.")).toBeTruthy();
  });

  it("lista com as colunas e a marca de senha provisória", async () => {
    const api = abrir();
    await tabela();

    expect(within(linhaDe("Nina Nova")).getByText("Senha provisória")).toBeTruthy();
    expect(within(linhaDe("Paula Psicóloga")).queryByText("Senha provisória")).toBeNull();
    expect(within(linhaDe("Paula Psicóloga")).getByText("Psicólogo")).toBeTruthy();
    expect(within(linhaDe("Ana Admin")).getByText(/\(você\)/)).toBeTruthy();
    // DF8-7: a coluna "Acesso administrativo" saiu; psicólogo e administrador não têm etiqueta
    expect(screen.queryByRole("columnheader", { name: "Acesso administrativo" })).toBeNull();
    expect(within(linhaDe("Ana Admin")).queryByText("Acesso administrativo")).toBeNull();
    expect(within(linhaDe("Paula Psicóloga")).queryByText("Acesso administrativo")).toBeNull();
    // Abre com os ativos
    expect(chamadas(api)).toEqual(["GET /api/usuarios?ativo=true"]);
  });

  it("só a secretária com acesso administrativo ganha a etiqueta ao lado do perfil", async () => {
    const comAcesso = usuarioDeTeste({
      id: "00000000-0000-0000-0000-000000000010",
      nome: "Sônia Secretária",
      email: "sonia@clinica.com",
      perfil: "secretaria",
      acesso_administrativo: true,
    });
    abrir({ "GET /api/usuarios": respostaJson(200, [ADMIN, SECRETARIA, comAcesso]) });
    await tabela();

    expect(within(linhaDe("Sônia Secretária")).getByText("Acesso administrativo")).toBeTruthy();
    expect(within(linhaDe(SECRETARIA.nome)).queryByText("Acesso administrativo")).toBeNull();
  });

  it("as ações de cada linha ficam num menu com ícone", async () => {
    abrir();
    await tabela();

    fireEvent.click(screen.getByRole("button", { name: `Ações de ${SECRETARIA.nome}` }));
    const itens = within(screen.getByRole("menu")).getAllByRole("menuitem").map((item) => item.textContent);

    expect(itens).toEqual(["Editar", "Redefinir senha", "Desativar"]);
  });

  it("os filtros de situação e perfil chegam à API", async () => {
    const api = abrir();
    await tabela();

    escolherOpcao("Situação", "Inativos");
    await waitFor(() => expect(chamadas(api)).toContain("GET /api/usuarios?ativo=false"));
    escolherOpcao("Perfil", "Psicólogo");
    await waitFor(() => expect(chamadas(api)).toContain("GET /api/usuarios?ativo=false&perfil=psicologo"));
    escolherOpcao("Situação", "Todos");
    await waitFor(() => expect(chamadas(api)).toContain("GET /api/usuarios?perfil=psicologo"));
  });

  it("o CRP aparece só para psicólogo", async () => {
    abrir();
    await tabela();
    fireEvent.click(screen.getByRole("button", { name: "Novo usuário" }));
    const dialogo = await screen.findByRole("dialog", { name: "Novo usuário" });

    expect(within(dialogo).queryByLabelText(/CRP/)).toBeNull();
    escolherOpcao("Perfil", "Psicólogo", dialogo);
    expect(within(dialogo).getByLabelText(/CRP/)).toBeTruthy();
    escolherOpcao("Perfil", "Secretária", dialogo);
    expect(within(dialogo).queryByLabelText(/CRP/)).toBeNull();
  });

  it("acesso administrativo marcado e travado para psicólogo e administrador", async () => {
    abrir();
    await tabela();
    fireEvent.click(screen.getByRole("button", { name: "Novo usuário" }));
    const dialogo = await screen.findByRole("dialog", { name: "Novo usuário" });
    const acesso = () => within(dialogo).getByLabelText("Acesso administrativo") as HTMLInputElement;

    // Secretária: livre
    expect(acesso().checked).toBe(false);
    expect(acesso().disabled).toBe(false);
    escolherOpcao("Perfil", "Administrador", dialogo);
    expect(acesso().checked).toBe(true);
    expect(acesso().disabled).toBe(true);
    escolherOpcao("Perfil", "Psicólogo", dialogo);
    expect(acesso().checked).toBe(true);
    expect(acesso().disabled).toBe(true);
  });

  it("quem não é do perfil administrador não vê o perfil administrador nem as ações nessas linhas", async () => {
    abrir({}, PSICOLOGA);
    await tabela();

    const linhaAdmin = within(linhaDe(ADMIN.nome));
    expect(linhaAdmin.queryByRole("button", { name: `Ações de ${ADMIN.nome}` })).toBeNull();
    expect(screen.getByRole("button", { name: `Ações de ${SECRETARIA.nome}` })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Novo usuário" }));
    const dialogo = await screen.findByRole("dialog", { name: "Novo usuário" });
    fireEvent.mouseDown(within(dialogo).getByRole("combobox", { name: /^Perfil/ }));
    const opcoes = screen.getAllByRole("option").map((opcao) => opcao.textContent);
    expect(opcoes).toEqual(["Psicólogo", "Secretária"]);
  });

  it("a recusa do backend ao mexer num administrador aparece com o detalhe", async () => {
    // Se a linha aparecer (por exemplo, dados antigos), quem decide é o backend.
    const api = abrir({
      [`POST /api/usuarios/${NOVA.id}/desativar`]: respostaJson(403, {
        detalhe: "Só o perfil administrador pode alterar um usuário administrador.",
      }),
    });
    await tabela();
    acaoDaLinha(NOVA.nome, "Desativar");
    const confirmacao = await screen.findByRole("dialog", { name: "Desativar usuário" });
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Desativar" }));

    expect(
      await within(confirmacao).findByText("Só o perfil administrador pode alterar um usuário administrador."),
    ).toBeTruthy();
    expect(chamadas(api)).toContain(`POST /api/usuarios/${NOVA.id}/desativar`);
  });

  it("criação com senha provisória, com as regras e o aviso, e os campos certos", async () => {
    const api = abrir({ "POST /api/usuarios": respostaJson(201, NOVA) });
    await tabela();
    fireEvent.click(screen.getByRole("button", { name: "Novo usuário" }));
    const dialogo = await screen.findByRole("dialog", { name: "Novo usuário" });

    expect(within(dialogo).getByText(/pelo menos 10 caracteres/)).toBeTruthy();
    expect(within(dialogo).getByText("A pessoa vai criar a própria senha no primeiro acesso.")).toBeTruthy();
    fireEvent.change(within(dialogo).getByLabelText(/^Nome/), { target: { value: "Bruno Psicólogo" } });
    fireEvent.change(within(dialogo).getByLabelText(/^E-mail/), { target: { value: "bruno@clinica.com" } });
    escolherOpcao("Perfil", "Psicólogo", dialogo);
    fireEvent.change(within(dialogo).getByLabelText(/^CRP/), { target: { value: "06/999999" } });
    fireEvent.change(within(dialogo).getByLabelText("Senha provisória"), { target: { value: "Provisoria@1" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Usuário criado, com senha provisória.")).toBeTruthy();
    expect(corpoEnviado(api, "POST /api/usuarios")).toEqual({
      nome: "Bruno Psicólogo",
      email: "bruno@clinica.com",
      perfil: "psicologo",
      crp: "06/999999",
      // Todo psicólogo tem acesso administrativo (migração 003).
      acesso_administrativo: true,
      senha: "Provisoria@1",
    });
  });

  it("regra de senha recusada pelo backend destaca o campo", async () => {
    abrir({
      "POST /api/usuarios": respostaJson(422, {
        detalhe: "A senha precisa ter pelo menos 10 caracteres.",
        erros: [{ campo: "senha", mensagem: "A senha precisa ter pelo menos 10 caracteres." }],
      }),
    });
    await tabela();
    fireEvent.click(screen.getByRole("button", { name: "Novo usuário" }));
    const dialogo = await screen.findByRole("dialog", { name: "Novo usuário" });
    fireEvent.change(within(dialogo).getByLabelText(/^Nome/), { target: { value: "Nina" } });
    fireEvent.change(within(dialogo).getByLabelText(/^E-mail/), { target: { value: "nina@clinica.com" } });
    fireEvent.change(within(dialogo).getByLabelText("Senha provisória"), { target: { value: "Curta@1" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await within(dialogo).findAllByText("A senha precisa ter pelo menos 10 caracteres.")).toHaveLength(2);
    expect(within(dialogo).getByLabelText("Senha provisória").getAttribute("aria-invalid")).toBe("true");
  });

  it("edição envia o atualizado_em e não tem campo de senha", async () => {
    const api = abrir({
      [`PATCH /api/usuarios/${SECRETARIA.id}`]: respostaJson(200, { ...SECRETARIA, nome: "Sara Souza" }),
    });
    await tabela();
    acaoDaLinha(SECRETARIA.nome, "Editar");
    const dialogo = await screen.findByRole("dialog", { name: "Editar usuário" });

    expect(within(dialogo).queryByLabelText("Senha provisória")).toBeNull();
    fireEvent.change(within(dialogo).getByLabelText(/^Nome/), { target: { value: "Sara Souza" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Usuário alterado.")).toBeTruthy();
    expect(corpoEnviado(api, `PATCH /api/usuarios/${SECRETARIA.id}`)).toEqual({
      nome: "Sara Souza",
      email: SECRETARIA.email,
      perfil: "secretaria",
      crp: null,
      acesso_administrativo: false,
      atualizado_em: SECRETARIA.atualizado_em,
    });
  });

  it("desativar pede confirmação e só então chama a API", async () => {
    const api = abrir({
      [`POST /api/usuarios/${SECRETARIA.id}/desativar`]: respostaJson(200, { ...SECRETARIA, ativo: false }),
    });
    await tabela();

    acaoDaLinha(SECRETARIA.nome, "Desativar");
    const confirmacao = await screen.findByRole("dialog", { name: "Desativar usuário" });
    expect(chamadas(api)).not.toContain(`POST /api/usuarios/${SECRETARIA.id}/desativar`);
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Desativar" }));

    expect(await screen.findByText("Usuário desativado.")).toBeTruthy();
    expect(chamadas(api)).toContain(`POST /api/usuarios/${SECRETARIA.id}/desativar`);
  });

  it("desativar a si mesmo mostra a recusa do backend", async () => {
    abrir({
      [`POST /api/usuarios/${ADMIN.id}/desativar`]: respostaJson(409, {
        detalhe: "Você não pode desativar o próprio usuário.",
      }),
    });
    await tabela();

    acaoDaLinha(ADMIN.nome, "Desativar");
    const confirmacao = await screen.findByRole("dialog", { name: "Desativar usuário" });
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Desativar" }));

    expect(await within(confirmacao).findByText("Você não pode desativar o próprio usuário.")).toBeTruthy();
  });

  it("tirar o próprio acesso administrativo mostra a recusa do backend", async () => {
    abrir({
      [`PATCH /api/usuarios/${ADMIN.id}`]: respostaJson(409, {
        detalhe: "Você não pode remover o próprio acesso administrativo.",
      }),
      [`GET /api/usuarios/${ADMIN.id}`]: respostaJson(200, ADMIN),
    });
    await tabela();
    acaoDaLinha(ADMIN.nome, "Editar");
    const dialogo = await screen.findByRole("dialog", { name: "Editar usuário" });
    escolherOpcao("Perfil", "Secretária", dialogo);
    fireEvent.click(within(dialogo).getByLabelText("Acesso administrativo"));
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));

    expect(await within(dialogo).findByText("Você não pode remover o próprio acesso administrativo.")).toBeTruthy();
  });

  it("redefinir senha pede confirmação da senha e avisa que é provisória", async () => {
    const api = abrir({
      [`POST /api/usuarios/${SECRETARIA.id}/senha`]: new Response(null, { status: 204 }),
    });
    await tabela();
    acaoDaLinha(SECRETARIA.nome, "Redefinir senha");
    const dialogo = await screen.findByRole("dialog", { name: "Redefinir senha" });

    expect(within(dialogo).getByText("A pessoa vai criar a própria senha no próximo acesso.")).toBeTruthy();
    fireEvent.change(within(dialogo).getByLabelText("Senha provisória"), { target: { value: "Provisoria@1" } });
    fireEvent.change(within(dialogo).getByLabelText("Confirmar senha provisória"), { target: { value: "Outra@12345" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Redefinir senha" }));
    expect(await within(dialogo).findByText("As senhas não são iguais.")).toBeTruthy();
    expect(chamadas(api)).not.toContain(`POST /api/usuarios/${SECRETARIA.id}/senha`);

    fireEvent.change(within(dialogo).getByLabelText("Confirmar senha provisória"), { target: { value: "Provisoria@1" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Redefinir senha" }));

    expect(await screen.findByText(/Senha redefinida/)).toBeTruthy();
    expect(corpoEnviado(api, `POST /api/usuarios/${SECRETARIA.id}/senha`)).toEqual({ senha_nova: "Provisoria@1" });
  });

  it("redefinir a própria senha mostra a recusa do backend", async () => {
    abrir({
      [`POST /api/usuarios/${ADMIN.id}/senha`]: respostaJson(409, {
        detalhe: "Para trocar a própria senha, use Minha conta.",
      }),
    });
    await tabela();
    acaoDaLinha(ADMIN.nome, "Redefinir senha");
    const dialogo = await screen.findByRole("dialog", { name: "Redefinir senha" });
    fireEvent.change(within(dialogo).getByLabelText("Senha provisória"), { target: { value: "Provisoria@1" } });
    fireEvent.change(within(dialogo).getByLabelText("Confirmar senha provisória"), { target: { value: "Provisoria@1" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Redefinir senha" }));

    expect(await within(dialogo).findByText("Para trocar a própria senha, use Minha conta.")).toBeTruthy();
  });

  it("reativar um inativo pede confirmação", async () => {
    const inativa = { ...SECRETARIA, ativo: false };
    const api = abrir({
      "GET /api/usuarios": respostaJson(200, [inativa]),
      [`POST /api/usuarios/${SECRETARIA.id}/reativar`]: respostaJson(200, SECRETARIA),
    });
    await tabela();
    expect(within(linhaDe(SECRETARIA.nome)).getByText("Inativo")).toBeTruthy();

    acaoDaLinha(SECRETARIA.nome, "Reativar");
    const confirmacao = await screen.findByRole("dialog", { name: "Reativar usuário" });
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Reativar" }));

    expect(await screen.findByText("Usuário reativado.")).toBeTruthy();
    expect(chamadas(api)).toContain(`POST /api/usuarios/${SECRETARIA.id}/reativar`);
  });
});
