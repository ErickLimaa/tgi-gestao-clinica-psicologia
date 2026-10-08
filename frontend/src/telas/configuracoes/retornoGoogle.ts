// Volta do Google para a tela de configurações (DF6-4). O backend leva o
// navegador a /configuracoes com o resultado no fragmento (#), que não vai aos
// logs do servidor: "google=conectado&enviados=N&falhas=M" ou
// "google=erro&motivo=<código>". O motivo é sempre um código fixo, traduzido
// aqui; nenhum texto do endereço é mostrado como veio.

export type RetornoGoogle =
  | { resultado: "conectado"; enviados: number; falhas: number }
  | { resultado: "erro"; mensagem: string };

const MENSAGENS_DE_ERRO: Record<string, string> = {
  recusado: "A autorização foi cancelada no Google. O Google Calendar não foi conectado.",
  invalido: "O link de autorização venceu ou não é válido. Clique em \"Conectar ao Google Calendar\" de novo.",
  sem_permissao: "Só o psicólogo pode conectar o próprio Google Calendar.",
  nao_configurado: "A integração com o Google não está configurada neste servidor.",
  indisponivel: "Não foi possível concluir a conexão com o Google. Tente de novo em alguns minutos.",
  conflito: "A conexão com o Google foi alterada ao mesmo tempo por outra janela. Tente de novo.",
};

const MENSAGEM_ERRO_DESCONHECIDO = MENSAGENS_DE_ERRO.indisponivel;

function numero(valor: string | null): number {
  const lido = Number(valor);
  return Number.isInteger(lido) && lido >= 0 ? lido : 0;
}

/** Lê o fragmento. Sem "google=", devolve null: não é a volta do Google. */
export function lerRetornoGoogle(fragmento: string): RetornoGoogle | null {
  const campos = new URLSearchParams(fragmento.replace(/^#/, ""));
  const google = campos.get("google");
  if (google === "conectado") {
    return { resultado: "conectado", enviados: numero(campos.get("enviados")), falhas: numero(campos.get("falhas")) };
  }
  if (google === "erro") {
    const motivo = campos.get("motivo") ?? "";
    const mensagem = Object.hasOwn(MENSAGENS_DE_ERRO, motivo) ? MENSAGENS_DE_ERRO[motivo] : MENSAGEM_ERRO_DESCONHECIDO;
    return { resultado: "erro", mensagem };
  }
  return null;
}

function agendamentos(quantidade: number): string {
  return quantidade === 1 ? "1 agendamento" : `${quantidade} agendamentos`;
}

/** Frase do sucesso, para o Snackbar. */
export function mensagemDeConexao(enviados: number): string {
  return enviados === 0
    ? "Google Calendar conectado."
    : `Google Calendar conectado. ${agendamentos(enviados)} enviado${enviados === 1 ? "" : "s"} ao Google.`;
}

/** Aviso quando parte do envio falhou: o agendamento continua valendo e fica pendente. */
export function avisoDeFalhas(falhas: number): string {
  return `${agendamentos(falhas)} não ${falhas === 1 ? "foi enviado" : "foram enviados"} ao Google. Use "Reenviar pendentes" para tentar de novo.`;
}

/**
 * Saída para o Google na mesma aba. Fica num objeto para os testes trocarem
 * por um espião: o jsdom não navega para outro endereço.
 */
export const navegacaoExterna = {
  abrir(url: string): void {
    window.location.assign(url);
  },
};
