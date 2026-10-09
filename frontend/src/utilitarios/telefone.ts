// Telefone formatado para exibição (F8, DF8-6). Só formata: o valor gravado não
// muda. Com 11 dígitos, "(12) 94587-2589"; com 10, "(12) 4587-2589". Fora desses
// tamanhos, o valor aparece como está.

export function formatarTelefone(valor: string | null | undefined): string {
  if (!valor) {
    return "";
  }
  const digitos = valor.replace(/\D/g, "");
  if (digitos.length === 11) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 7)}-${digitos.slice(7)}`;
  }
  if (digitos.length === 10) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
  }
  return valor;
}
