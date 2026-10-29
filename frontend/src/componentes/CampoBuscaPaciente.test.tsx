import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";

import { campo, chamadas, renderizarComRotas, respostaJson, simularApi } from "../testes/auxiliares";
import { ADULTO, buscaPorNome, COM_NOME_SOCIAL, JULIANA_CAIO } from "../testes/pacientes";
import { CampoBuscaPaciente } from "./CampoBuscaPaciente";

function abrir(
  resposta: Response | ((url: URL) => Response) = respostaJson(200, [ADULTO, COM_NOME_SOCIAL]),
  incluirInativos = false,
) {
  const api = simularApi({ "GET /api/pacientes": resposta });
  const aoMudar = vi.fn();
  renderizarComRotas(
    "/",
    <Routes>
      <Route
        path="*"
        element={<CampoBuscaPaciente id="paciente" valor={null} aoMudar={aoMudar} incluirInativos={incluirInativos} />}
      />
    </Routes>,
  );
  return { api, aoMudar };
}

/** O Autocomplete só abre as sugestões com o campo em foco, como na digitação real. */
function digitarBusca(texto: string) {
  const entrada = campo("Paciente");
  entrada.focus();
  fireEvent.change(entrada, { target: { value: texto } });
}

describe("campo de busca de paciente", () => {
  it("busca só ativos depois da pausa de digitação, e não a cada tecla", async () => {
    const { api } = abrir();
    digitarBusca("M");
    digitarBusca("Ma");
    digitarBusca("Mar");
    expect(chamadas(api)).toEqual([]);

    await screen.findByRole("option", { name: /Maria Souza/ });
    expect(chamadas(api)).toEqual(["GET /api/pacientes?busca=Mar&ativo=true"]);
  });

  it("mostra nome social em destaque, nome completo e nascimento, nunca o CPF", async () => {
    abrir();
    digitarBusca("12345678909");

    const social = await screen.findByRole("option", { name: /Alex Lima/ });
    expect(social.textContent).toBe("Alex LimaAlexandre LimaNascimento: 15/03/1990");
    expect(document.body.textContent).not.toContain("123.456.789-09");
    expect(document.body.textContent?.match(/12345678909/g)).toBeNull();
  });

  it.each([
    ["Juliana", false],
    ["Caio", false],
    ["Juliana", true],
    ["Caio", true],
  ])("a busca por %s acha a paciente pelo nome civil ou pelo social (inativos: %s)", async (busca, incluirInativos) => {
    const { api, aoMudar } = abrir(buscaPorNome([ADULTO, JULIANA_CAIO]), incluirInativos);
    digitarBusca(busca);

    const opcao = await screen.findByRole("option", { name: /Caio Campos/ });
    expect(chamadas(api)).toEqual([
      `GET /api/pacientes?busca=${busca}${incluirInativos ? "" : "&ativo=true"}`,
    ]);
    // Nome social em destaque e o civil embaixo, como antes
    expect(opcao.textContent).toBe("Caio CamposJuliana Pereira CamposNascimento: 15/03/1990");
    expect(screen.queryByRole("option", { name: /Maria Souza/ })).toBeNull();

    fireEvent.click(opcao);
    expect(aoMudar).toHaveBeenCalledWith(expect.objectContaining({ id: JULIANA_CAIO.id }));
  });

  it("escolher avisa a tela com o paciente, sem o CPF", async () => {
    const { aoMudar } = abrir();
    digitarBusca("Mar");
    fireEvent.click(await screen.findByRole("option", { name: /Maria Souza/ }));

    expect(aoMudar).toHaveBeenCalledWith({
      id: ADULTO.id,
      nome_completo: "Maria Souza",
      nome_social: null,
      data_nascimento: "1990-03-15",
    });
  });

  it("sem resultado, avisa que não há paciente ativo", async () => {
    abrir(respostaJson(200, []));
    digitarBusca("Zé");
    expect(await screen.findByText("Nenhum paciente ativo encontrado.")).toBeTruthy();
  });

  it("falha da busca aparece no campo", async () => {
    abrir(respostaJson(500, { detalhe: "Não foi possível atender a requisição." }));
    digitarBusca("Mar");
    await waitFor(() => expect(screen.getByText("Não foi possível atender a requisição.")).toBeTruthy());
  });

  it("com incluirInativos, a busca não filtra por situação (só no Financeiro)", async () => {
    const { api } = abrir(respostaJson(200, [ADULTO]), true);
    digitarBusca("Mar");

    await screen.findByRole("option", { name: /Maria Souza/ });
    expect(chamadas(api)).toEqual(["GET /api/pacientes?busca=Mar"]);
  });
});
