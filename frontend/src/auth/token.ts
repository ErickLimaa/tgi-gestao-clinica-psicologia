// Único ponto que toca no token. Ele fica no sessionStorage: sobrevive ao F5 e
// some ao fechar a aba (F-4). O outro dado guardado no navegador é o e-mail do
// "Lembrar meu e-mail", em emailLembrado.ts.

export const CHAVE_TOKEN = "clinica.token";

export function lerToken(): string | null {
  try {
    return sessionStorage.getItem(CHAVE_TOKEN);
  } catch {
    return null;
  }
}

export function guardarToken(token: string): void {
  sessionStorage.setItem(CHAVE_TOKEN, token);
}

export function apagarToken(): void {
  try {
    sessionStorage.removeItem(CHAVE_TOKEN);
  } catch {
    // Sem acesso ao armazenamento, não há token para apagar.
  }
}
