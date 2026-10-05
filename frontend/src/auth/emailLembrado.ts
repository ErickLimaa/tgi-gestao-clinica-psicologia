// "Lembrar meu e-mail": o único dado no localStorage, numa chave própria. A
// senha fica a cargo do gerenciador de senhas do navegador, e o token continua
// só no sessionStorage (F-4).

export const CHAVE_EMAIL = "clinica.email";

export function lerEmailLembrado(): string | null {
  try {
    return localStorage.getItem(CHAVE_EMAIL);
  } catch {
    return null;
  }
}

export function lembrarEmail(email: string): void {
  try {
    localStorage.setItem(CHAVE_EMAIL, email);
  } catch {
    // Sem acesso ao armazenamento, o e-mail só não fica lembrado.
  }
}

export function esquecerEmail(): void {
  try {
    localStorage.removeItem(CHAVE_EMAIL);
  } catch {
    // Sem acesso ao armazenamento, não há e-mail para apagar.
  }
}
