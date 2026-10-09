// Segurança das telas da F6: depois de trocar a senha, criar usuário com senha
// provisória, redefinir senha e navegar pelas telas novas, o sessionStorage
// contém só o token, o localStorage no máximo o "clinica.email", e nenhuma
// senha vai para o console nem para o endereço.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";

import { CHAVE_EMAIL } from "../auth/emailLembrado";
import { CHAVE_TOKEN } from "../auth/token";
import { configuracao, GRADE, itemLog } from "../testes/administracao";
import {
  abrirPeloMenuDoUsuario,
  ADMIN,
  escolherOpcao,
  PSICOLOGA,
  renderizarAppComEndereco,
  respostaJson,
  simularApiLogado,
} from "../testes/auxiliares";
import { AGORA_TESTE } from "../testes/pacientes";

import "./conta/TelaMinhaConta";
import "./usuarios/TelaUsuarios";
import "./configuracoes/TelaConfiguracoes";
import "./auditoria/TelaAuditoria";
import "./inicio/TelaInicio";

const METODOS_DO_CONSOLE = ["log", "info", "warn", "error", "debug"] as const;
const SENHAS = ["Atual#Senha11", "Nova#Senha22", "Provisoria#33", "Redefinida#44"];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA_TESTE);
});

afterEach(() => {
  vi.useRealTimers();
});


describe("segurança das telas de administração", () => {
  it("nenhuma senha vai para o armazenamento, o console ou o endereço", async () => {
    const espioes = METODOS_DO_CONSOLE.map((metodo) => vi.spyOn(console, metodo));
    localStorage.setItem(CHAVE_EMAIL, ADMIN.email);
    const admin = ADMIN;
    simularApiLogado(admin, {
      "GET /api/agendamentos": respostaJson(200, []),
      "GET /api/usuarios/psicologos": respostaJson(200, [{ id: PSICOLOGA.id, nome: PSICOLOGA.nome }]),
      [`GET /api/usuarios/${PSICOLOGA.id}/horarios`]: respostaJson(200, GRADE),
      [`GET /api/usuarios/${PSICOLOGA.id}/configuracao`]: respostaJson(200, configuracao()),
      "POST /api/usuarios/eu/senha": new Response(null, { status: 204 }),
      "GET /api/usuarios": respostaJson(200, [admin]),
      "POST /api/usuarios": respostaJson(201, { ...admin, id: "novo", senha_provisoria: true }),
      [`POST /api/usuarios/${admin.id}/senha`]: respostaJson(409, {
        detalhe: "Para trocar a própria senha, use Minha conta.",
      }),
      "GET /api/auditoria": respostaJson(200, { itens: [itemLog(1)], proximo: null }),
    });
    const enderecos: string[] = [];
    const anotar = () => enderecos.push(screen.getByTestId("endereco").textContent ?? "");

    renderizarAppComEndereco("/");
    await screen.findByText(`Olá, ${admin.nome}.`);

    // Minha conta: troca da senha
    await abrirPeloMenuDoUsuario(admin.nome, "Minha conta");
    await screen.findByRole("heading", { name: "Minha conta" });
    fireEvent.change(screen.getByLabelText("Senha atual"), { target: { value: SENHAS[0] } });
    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: SENHAS[1] } });
    fireEvent.change(screen.getByLabelText("Confirmar nova senha"), { target: { value: SENHAS[1] } });
    fireEvent.click(screen.getByRole("button", { name: "Trocar senha" }));
    await screen.findByText("Senha alterada.");
    anotar();

    // Usuários: criação com senha provisória e redefinição
    await abrirPeloMenuDoUsuario(admin.nome, "Usuários");
    await screen.findByRole("table", { name: "Usuários" });
    fireEvent.click(screen.getByRole("button", { name: "Novo usuário" }));
    const novo = await screen.findByRole("dialog", { name: "Novo usuário" });
    fireEvent.change(within(novo).getByLabelText(/^Nome/), { target: { value: "Nina" } });
    fireEvent.change(within(novo).getByLabelText(/^E-mail/), { target: { value: "nina@clinica.com" } });
    escolherOpcao("Perfil", "Secretária", novo);
    fireEvent.change(within(novo).getByLabelText("Senha provisória"), { target: { value: SENHAS[2] } });
    fireEvent.click(within(novo).getByRole("button", { name: "Salvar" }));
    await screen.findByText("Usuário criado, com senha provisória.");
    anotar();
    fireEvent.click(screen.getByRole("button", { name: `Ações de ${admin.nome}` }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Redefinir senha" }));
    const redefinir = await screen.findByRole("dialog", { name: "Redefinir senha" });
    fireEvent.change(within(redefinir).getByLabelText("Senha provisória"), { target: { value: SENHAS[3] } });
    fireEvent.change(within(redefinir).getByLabelText("Confirmar senha provisória"), { target: { value: SENHAS[3] } });
    fireEvent.click(within(redefinir).getByRole("button", { name: "Redefinir senha" }));
    await within(redefinir).findByText("Para trocar a própria senha, use Minha conta.");
    fireEvent.click(within(redefinir).getByRole("button", { name: "Cancelar" }));
    anotar();

    // Configurações e auditoria
    await abrirPeloMenuDoUsuario(admin.nome, "Configurações");
    await screen.findByRole("combobox", { name: /^Psicólogo/ });
    escolherOpcao("Psicólogo", PSICOLOGA.nome);
    await screen.findByRole("group", { name: "Segunda-feira" });
    anotar();
    await abrirPeloMenuDoUsuario(admin.nome, "Auditoria");
    await screen.findByRole("table", { name: "Log de auditoria" });
    anotar();

    expect(enderecos).toEqual(["/minha-conta", "/usuarios", "/usuarios", "/configuracoes", "/auditoria"]);
    expect(Object.keys(sessionStorage)).toEqual([CHAVE_TOKEN]);
    expect(Object.keys(localStorage).filter((chave) => chave !== CHAVE_EMAIL)).toEqual([]);
    const armazenado = [
      ...Object.values(sessionStorage),
      ...Object.values(localStorage),
      ...enderecos,
      window.location.href,
    ].join(" ");
    const doConsole = espioes.flatMap((espiao) => espiao.mock.calls.flat().map(String)).join(" ");
    for (const senha of SENHAS) {
      expect(armazenado).not.toContain(senha);
      expect(doConsole).not.toContain(senha);
    }
  });
});
