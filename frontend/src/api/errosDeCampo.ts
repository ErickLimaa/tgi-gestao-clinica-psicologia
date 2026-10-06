// Distribui os "erros" do 422 (regra 11 do backend) pelos campos de um
// formulário. Dentro de uma lista, o backend junta o caminho com ponto, como em
// "responsaveis.0.nome"; com o prefixo "responsaveis.0.", a função devolve os
// erros daquele item com o nome do campo sem o prefixo.

import { ErroApi } from "./cliente";

export type ErrosPorCampo = Record<string, string>;

export function errosPorCampo(erro: unknown, prefixo = ""): ErrosPorCampo {
  const resultado: ErrosPorCampo = {};
  if (!(erro instanceof ErroApi)) {
    return resultado;
  }
  for (const { campo, mensagem } of erro.erros) {
    if (!campo.startsWith(prefixo)) {
      continue;
    }
    const nome = campo.slice(prefixo.length);
    // Fica a primeira mensagem de cada campo, como a do topo.
    if (nome && !(nome in resultado)) {
      resultado[nome] = mensagem;
    }
  }
  return resultado;
}
