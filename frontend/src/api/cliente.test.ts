import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHAVE_TOKEN } from "../auth/token";
import { respostaJson } from "../testes/auxiliares";
import {
  definirAoExpirarSessao,
  ErroApi,
  MENSAGEM_GENERICA,
  MENSAGEM_SEM_CONEXAO,
  MENSAGEM_SESSAO_EXPIRADA,
  requisicao,
} from "./cliente";
import { entrar } from "./auth";

function simularFetch(resposta: Response | Error) {
  const simulado = vi.fn(async (_endereco: string, _init?: RequestInit) => {
    if (resposta instanceof Error) {
      throw resposta;
    }
    return resposta;
  });
  vi.stubGlobal("fetch", simulado);
  return simulado;
}

function cabecalhos(simulado: ReturnType<typeof simularFetch>): Record<string, string> {
  return (simulado.mock.calls[0][1]?.headers ?? {}) as Record<string, string>;
}

async function erroDe(promessa: Promise<unknown>): Promise<ErroApi> {
  try {
    await promessa;
  } catch (erro) {
    expect(erro).toBeInstanceOf(ErroApi);
    return erro as ErroApi;
  }
  throw new Error("A requisição deveria ter falhado.");
}

const aoExpirar = vi.fn();
let espioes: ReturnType<typeof vi.spyOn>[] = [];

beforeEach(() => {
  aoExpirar.mockReset();
  definirAoExpirarSessao(aoExpirar);
  espioes = (["log", "info", "warn", "error", "debug"] as const).map((metodo) =>
    vi.spyOn(console, metodo).mockImplementation(() => {}),
  );
});

afterEach(() => {
  // Regra 6: nada do que vai ou volta da API aparece no console.
  for (const espiao of espioes) {
    expect(espiao).not.toHaveBeenCalled();
  }
  definirAoExpirarSessao(null);
});

describe("requisicao", () => {
  it("monta o endereço a partir do VITE_API_URL", async () => {
    const simulado = simularFetch(respostaJson(200, { ok: true }));
    await requisicao("GET", "/api/usuarios/eu");
    expect(simulado.mock.calls[0][0]).toBe("http://api.teste/api/usuarios/eu");
  });

  it("envia o token quando há", async () => {
    sessionStorage.setItem(CHAVE_TOKEN, "abc.def.ghi");
    const simulado = simularFetch(respostaJson(200, {}));
    await requisicao("GET", "/api/usuarios/eu");
    expect(cabecalhos(simulado).Authorization).toBe("Bearer abc.def.ghi");
  });

  it("não envia o cabeçalho de token quando não há", async () => {
    const simulado = simularFetch(respostaJson(200, {}));
    await requisicao("GET", "/api/usuarios/eu");
    expect(cabecalhos(simulado)).not.toHaveProperty("Authorization");
  });

  it("envia e recebe JSON", async () => {
    const simulado = simularFetch(respostaJson(201, { id: "1", nome: "Teste" }));
    const resposta = await requisicao<{ id: string }>("POST", "/api/pacientes", {
      corpo: { nome: "Teste" },
    });
    expect(resposta).toEqual({ id: "1", nome: "Teste" });
    const init = simulado.mock.calls[0][1]!;
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"nome":"Teste"}');
    expect(cabecalhos(simulado)["Content-Type"]).toBe("application/json");
  });

  it("aceita resposta 204 sem corpo", async () => {
    simularFetch(new Response(null, { status: 204 }));
    await expect(requisicao("POST", "/api/usuarios/eu/senha", { corpo: {} })).resolves.toBeUndefined();
  });

  it("transforma o erro no formato da regra 11", async () => {
    simularFetch(
      respostaJson(422, {
        detalhe: "A senha precisa de um número.",
        erros: [{ campo: "senha", mensagem: "A senha precisa de um número." }],
      }),
    );
    const erro = await erroDe(requisicao("POST", "/api/usuarios", { corpo: {} }));
    expect(erro.status).toBe(422);
    expect(erro.detalhe).toBe("A senha precisa de um número.");
    expect(erro.message).toBe("A senha precisa de um número.");
    expect(erro.erros).toEqual([{ campo: "senha", mensagem: "A senha precisa de um número." }]);
    expect(erro.mensagemDoCampo("senha")).toBe("A senha precisa de um número.");
    expect(erro.mensagemDoCampo("email")).toBeUndefined();
  });

  it("guarda os campos extras do erro", async () => {
    const ocorrencias = [{ inicio: "2026-10-12T09:00:00-03:00", motivo: "Fora da grade." }];
    simularFetch(respostaJson(422, { detalhe: "A série não foi gravada.", ocorrencias }));
    const erro = await erroDe(requisicao("POST", "/api/agendamentos/recorrentes", { corpo: {} }));
    expect(erro.erros).toEqual([]);
    expect(erro.extras).toEqual({ ocorrencias });
  });

  it("erro sem o formato da regra 11 vira a mensagem genérica", async () => {
    simularFetch(new Response("<html>Bad Gateway</html>", { status: 502 }));
    const erro = await erroDe(requisicao("GET", "/api/pacientes"));
    expect(erro.status).toBe(502);
    expect(erro.detalhe).toBe(MENSAGEM_GENERICA);
  });

  it("409 chega à tela com o detalhe do backend", async () => {
    sessionStorage.setItem(CHAVE_TOKEN, "abc");
    simularFetch(respostaJson(409, { detalhe: "O registro foi alterado por outra pessoa." }));
    const erro = await erroDe(requisicao("PUT", "/api/pacientes/1", { corpo: {} }));
    expect(erro.status).toBe(409);
    expect(erro.detalhe).toBe("O registro foi alterado por outra pessoa.");
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("abc");
    expect(aoExpirar).not.toHaveBeenCalled();
  });

  it("401 apaga o token e leva ao login", async () => {
    sessionStorage.setItem(CHAVE_TOKEN, "vencido");
    simularFetch(respostaJson(401, { detalhe: "Token inválido ou expirado." }));
    const erro = await erroDe(requisicao("GET", "/api/pacientes"));
    expect(erro.status).toBe(401);
    expect(erro.detalhe).toBe(MENSAGEM_SESSAO_EXPIRADA);
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBeNull();
    expect(aoExpirar).toHaveBeenCalledTimes(1);
  });

  it("401 no login não desloga, só devolve o erro", async () => {
    sessionStorage.setItem(CHAVE_TOKEN, "de-outra-sessao");
    const simulado = simularFetch(respostaJson(401, { detalhe: "E-mail ou senha inválidos." }));
    const erro = await erroDe(entrar("ana@clinica.com", "errada"));
    expect(erro.status).toBe(401);
    expect(erro.detalhe).toBe("E-mail ou senha inválidos.");
    expect(sessionStorage.getItem(CHAVE_TOKEN)).toBe("de-outra-sessao");
    expect(aoExpirar).not.toHaveBeenCalled();
    expect(cabecalhos(simulado)).not.toHaveProperty("Authorization");
  });

  it("falha de rede dá a mensagem de conexão", async () => {
    simularFetch(new TypeError("Failed to fetch"));
    const erro = await erroDe(requisicao("GET", "/api/pacientes"));
    expect(erro.status).toBe(0);
    expect(erro.detalhe).toBe(MENSAGEM_SEM_CONEXAO);
  });

  it("requisição cancelada pela tela não vira falha de conexão", async () => {
    const controle = new AbortController();
    controle.abort();
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new DOMException("Aborted", "AbortError"))));
    await expect(requisicao("GET", "/api/pacientes", { sinal: controle.signal })).rejects.toHaveProperty(
      "name",
      "AbortError",
    );
  });
});
