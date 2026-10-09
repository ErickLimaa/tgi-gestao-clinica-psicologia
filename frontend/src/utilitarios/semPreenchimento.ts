// Campos sem o preenchimento automático do navegador (F8, DF8-4). Os dados do
// paciente e do responsável não podem receber os dados pessoais de quem usa o
// computador (LGPD).
//
// O Chrome ignora autocomplete="off" nos campos que ele reconhece pelo nome,
// pelo id ou pelo rótulo. Por isso, os atributos que vão para o <input> são:
// - autoComplete com um valor que o navegador não reconhece: desliga o
//   preenchimento naquele campo;
// - name neutro, sem "nome", "telefone", "email" nem "cpf", para a heurística
//   não reconhecer o campo. O id e o rótulo continuam, por acessibilidade.
// O formulário também leva autoComplete="off".

export const VALOR_SEM_PREENCHIMENTO = "nao-preencher";

/** Um código curto e estável para o campo, sem nenhuma palavra reconhecível. */
function codigo(chave: string): string {
  let soma = 7;
  for (const letra of chave) {
    soma = (soma * 31 + letra.charCodeAt(0)) % 1_000_003;
  }
  return soma.toString(36);
}

/** Os atributos do <input>, para o `htmlInput` do TextField ou o `inputProps`. */
export function semPreenchimento(chave: string): { autoComplete: string; name: string } {
  return { autoComplete: VALOR_SEM_PREENCHIMENTO, name: `campo-${codigo(chave)}` };
}
