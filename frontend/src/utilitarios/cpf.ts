// CPF na tela: máscara 000.000.000-00 na digitação e na exibição, e só dígitos
// para a API. O dígito verificador não é conferido aqui: isso é do backend
// (D-E5-4).

const DIGITOS_CPF = 11;

export const MENSAGEM_CPF_INCOMPLETO = "O CPF deve ter 11 dígitos.";

/** Tira tudo o que não é dígito. */
export function soDigitosCpf(valor: string): string {
  return valor.replace(/\D/g, "");
}

/** Máscara para o campo: aplica pontos e traço conforme a pessoa digita. */
export function mascararCpf(valor: string): string {
  const digitos = soDigitosCpf(valor).slice(0, DIGITOS_CPF);
  const blocos = [digitos.slice(0, 3), digitos.slice(3, 6), digitos.slice(6, 9)].filter(Boolean);
  const final = digitos.slice(9);
  return blocos.join(".") + (final ? `-${final}` : "");
}

/** "12345678909" vira "123.456.789-09". Fora do formato, volta como veio. */
export function formatarCpf(cpf: string): string {
  return /^\d{11}$/.test(cpf) ? mascararCpf(cpf) : cpf;
}

/** Texto do campo para a API: só dígitos, ou null quando vazio. */
export function cpfParaApi(valor: string): string | null {
  return soDigitosCpf(valor) || null;
}

/** Ajuda de formato antes de enviar. O backend confere de novo. */
export function cpfIncompleto(valor: string): boolean {
  const digitos = soDigitosCpf(valor);
  return digitos.length > 0 && digitos.length !== DIGITOS_CPF;
}
