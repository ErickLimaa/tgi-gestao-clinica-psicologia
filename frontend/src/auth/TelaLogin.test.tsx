import { describe, expect, it } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";

import {
  ADMIN,
  PSICOLOGA,
  renderizarApp,
  respostaDeLogin,
  respostaJson,
  sairPeloMenu,
  simularApi,
} from "../testes/auxiliares";
import { MARCA } from "../marca";
import { CHAVE_EMAIL } from "./emailLembrado";
import { CHAVE_TOKEN } from "./token";

const LOGIN_ADMIN = {
  token: "token-do-admin",
  tipo: "Bearer",
  expira_em: "2026-10-05T15:00:00-03:00",
  validade_segundos: 1800,
  usuario: ADMIN,
};

/** A tela é carregada sob demanda (DF3-5): espera o campo aparecer. */
async function preencherEEntrar(email: string, senha: string) {
  fireEvent.change(await screen.findByLabelText(/E-mail/), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/Senha/), { target: { value: senha } });
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
}

describe("login", () => {
  it("sucesso guarda o token e vai para a tela inicial", async () => {
    const api = simularApi({ "POST /api/auth/login": respostaJson(200, LOGIN_ADMIN) });
    renderizarApp("/login");
    await preencherEEntrar("Ana@Clinica.com", "Senha@12345");

    expect(await screen.findByText("Olá, Ana Admin.")).toBeTruthy();
    // DF8-8: a tela inicial não diz mais "Você entrou como..."
    expect(screen.queryByText(/Você entrou como/)).toBeNull();
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("token-do-admin");
    expect(JSON.parse(String(api.mock.calls[0][1]?.body))).toEqual({
      email: "Ana@Clinica.com",
      senha: "Senha@12345",
    });
  });

  it("erro mostra o detalhe do backend", async () => {
    simularApi({ "POST /api/auth/login": respostaJson(401, { detalhe: "E-mail ou senha inválidos." }) });
    renderizarApp("/login");
    await preencherEEntrar("ana@clinica.com", "errada");

    expect(await screen.findByText("E-mail ou senha inválidos.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBeNull();
  });

  it("falha de rede mostra a mensagem de conexão", async () => {
    simularApi({ "POST /api/auth/login": new Error("sem rede") });
    renderizarApp("/login");
    await preencherEEntrar("ana@clinica.com", "Senha@12345");
    expect(await screen.findByText("Não foi possível conectar ao servidor.")).toBeTruthy();
  });

  it("campos vazios não chamam a API", async () => {
    const api = simularApi({});
    renderizarApp("/login");
    fireEvent.click(await screen.findByRole("button", { name: "Entrar" }));
    expect(screen.getByText("Informe o e-mail e a senha.")).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });

  it("com token, abrir o login leva à tela inicial", async () => {
    sessionStorage.setItem(CHAVE_TOKEN, "token-valido");
    simularApi({ "POST /api/auth/renovar": () => respostaDeLogin(PSICOLOGA) });
    renderizarApp("/login");
    expect(await screen.findByText("Olá, Paula Psicóloga.")).toBeTruthy();
  });

  it("401 numa tela interna leva ao login com a mensagem de sessão expirada", async () => {
    sessionStorage.setItem(CHAVE_TOKEN, "token-vencido");
    simularApi({ "POST /api/auth/renovar": respostaJson(401, { detalhe: "Token inválido ou expirado." }) });
    renderizarApp("/");
    expect(await screen.findByText("Sua sessão expirou. Entre novamente.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBeNull();
  });

  it("sair apaga o token e volta ao login", async () => {
    sessionStorage.setItem(CHAVE_TOKEN, "token-valido");
    simularApi({ "POST /api/auth/renovar": () => respostaDeLogin(PSICOLOGA) });
    renderizarApp("/");
    await sairPeloMenu(PSICOLOGA.nome);
    expect(await screen.findByRole("button", { name: "Entrar" })).toBeTruthy();
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBeNull();
  });

  it("depois de entrar, a barra mostra o nome e o menu mostra a tela inicial", async () => {
    sessionStorage.setItem(CHAVE_TOKEN, "token-valido");
    simularApi({ "POST /api/auth/renovar": () => respostaDeLogin(PSICOLOGA) });
    renderizarApp("/");
    const menu = await screen.findByRole("navigation", { name: "Menu principal" });
    expect(within(menu).getByRole("link", { name: "Início" })).toBeTruthy();
    expect(screen.getByRole("banner").textContent).toContain("Paula Psicóloga");
    expect(screen.getByRole("banner").textContent).toContain(MARCA.nome);
  });
});

describe("identidade visual do login", () => {
  it("mostra a apresentação, os quatro destaques e o aviso da LGPD", async () => {
    renderizarApp("/login");
    expect(await screen.findByText("Bem-vindo(a)!")).toBeTruthy();
    expect(screen.getByText("Faça login para acessar sua clínica.")).toBeTruthy();
    expect(screen.getAllByAltText(`${MARCA.nome}: ${MARCA.slogan}`).length).toBeGreaterThan(0);
    for (const titulo of ["Agenda integrada", "Prontuário eletrônico", "Controle financeiro", "Assistente IA"]) {
      expect(screen.getByText(titulo)).toBeTruthy();
    }
    expect(screen.getByText(/Seus dados são protegidos de acordo com a LGPD/)).toBeTruthy();
  });

  it("o botão mostra e esconde a senha", async () => {
    renderizarApp("/login");
    const campo = (await screen.findByLabelText(/Senha/)) as HTMLInputElement;
    expect(campo.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar a senha" }));
    expect(campo.type).toBe("text");
    fireEvent.click(screen.getByRole("button", { name: "Esconder a senha" }));
    expect(campo.type).toBe("password");
  });

  it("os campos usam o autocomplete que o gerenciador de senhas reconhece", async () => {
    renderizarApp("/login");
    const email = (await screen.findByLabelText(/E-mail/)) as HTMLInputElement;
    const senha = screen.getByLabelText(/Senha/) as HTMLInputElement;
    expect(email.autocomplete).toBe("username");
    expect(email.name).toBe("email");
    expect(senha.autocomplete).toBe("current-password");
    expect(senha.name).toBe("senha");
    expect(senha.closest("form")).toBe(email.closest("form"));
  });

  it("não há mais o texto de procurar o administrador", async () => {
    renderizarApp("/login");
    await screen.findByText("Bem-vindo(a)!");
    expect(screen.queryByText(/Procure o administrador/)).toBeNull();
  });
});

describe("esqueci minha senha", () => {
  it("o link leva ao pedido do link de redefinição, que volta ao login", async () => {
    renderizarApp("/login");
    fireEvent.click(await screen.findByRole("link", { name: "Esqueci minha senha" }));
    expect(await screen.findByRole("button", { name: "Enviar link" })).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Voltar ao login" }));
    expect(await screen.findByRole("button", { name: "Entrar" })).toBeTruthy();
  });

  it("a tela do pedido abre sem login", async () => {
    renderizarApp("/esqueci-senha");
    expect(await screen.findByRole("button", { name: "Enviar link" })).toBeTruthy();
  });
});

describe("lembrar meu e-mail", () => {
  const caixa = () => screen.getByRole("checkbox", { name: "Lembrar meu e-mail" }) as HTMLInputElement;

  it("marcada, guarda só o e-mail depois do login, e nunca a senha", async () => {
    simularApi({ "POST /api/auth/login": respostaJson(200, LOGIN_ADMIN) });
    renderizarApp("/login");
    await screen.findByText("Bem-vindo(a)!");
    fireEvent.click(caixa());
    await preencherEEntrar("  ana@clinica.com ", "Senha@12345");
    expect(await screen.findByText("Olá, Ana Admin.")).toBeTruthy();

    expect(Object.keys(localStorage)).toEqual([CHAVE_EMAIL]);
    expect(localStorage.getItem(CHAVE_EMAIL)).toBe("ana@clinica.com");
    expect(Object.keys(sessionStorage)).toEqual([CHAVE_TOKEN]);
    for (const armazenamento of [localStorage, sessionStorage]) {
      for (const chave of Object.keys(armazenamento)) {
        expect(armazenamento.getItem(chave)).not.toContain("Senha@12345");
      }
    }
    expect(localStorage.getItem(CHAVE_EMAIL)).not.toContain("token");
  });

  it("marcada, não guarda nada se o login falhar", async () => {
    simularApi({ "POST /api/auth/login": respostaJson(401, { detalhe: "E-mail ou senha inválidos." }) });
    renderizarApp("/login");
    await screen.findByText("Bem-vindo(a)!");
    fireEvent.click(caixa());
    await preencherEEntrar("ana@clinica.com", "errada");
    expect(await screen.findByText("E-mail ou senha inválidos.")).toBeTruthy();
    expect(localStorage.length).toBe(0);
  });

  it("com e-mail guardado, o login abre preenchido e com a caixa marcada", async () => {
    localStorage.setItem(CHAVE_EMAIL, "ana@clinica.com");
    renderizarApp("/login");
    const email = (await screen.findByLabelText(/E-mail/)) as HTMLInputElement;
    expect(email.value).toBe("ana@clinica.com");
    expect(caixa().checked).toBe(true);
    expect((screen.getByLabelText(/Senha/) as HTMLInputElement).value).toBe("");
  });

  it("desmarcar apaga o e-mail guardado na hora", async () => {
    localStorage.setItem(CHAVE_EMAIL, "ana@clinica.com");
    renderizarApp("/login");
    await screen.findByText("Bem-vindo(a)!");
    fireEvent.click(caixa());
    expect(caixa().checked).toBe(false);
    expect(localStorage.getItem(CHAVE_EMAIL)).toBeNull();
  });

  it("entrar com a caixa desmarcada apaga o e-mail guardado", async () => {
    localStorage.setItem(CHAVE_EMAIL, "ana@clinica.com");
    simularApi({ "POST /api/auth/login": respostaJson(200, LOGIN_ADMIN) });
    renderizarApp("/login");
    await screen.findByText("Bem-vindo(a)!");
    fireEvent.click(caixa());
    // Volta a gravar, para provar que é o login desmarcado que apaga.
    localStorage.setItem(CHAVE_EMAIL, "ana@clinica.com");
    await preencherEEntrar("ana@clinica.com", "Senha@12345");
    expect(await screen.findByText("Olá, Ana Admin.")).toBeTruthy();
    expect(localStorage.length).toBe(0);
  });
});

describe("segurança do armazenamento", () => {
  it("sem a caixa, depois de login e navegação, o sessionStorage tem só o token e o localStorage está vazio", async () => {
    simularApi({ "POST /api/auth/login": respostaJson(200, LOGIN_ADMIN) });
    renderizarApp("/login");
    await preencherEEntrar("ana@clinica.com", "Senha@12345");
    const menu = await screen.findByRole("navigation", { name: "Menu principal" });
    fireEvent.click(within(menu).getByRole("link", { name: "Início" }));
    expect(await screen.findByText("Olá, Ana Admin.")).toBeTruthy();

    expect(Object.keys(sessionStorage)).toEqual([CHAVE_TOKEN]);
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("token-do-admin");
    expect(localStorage.length).toBe(0);
  });
});
