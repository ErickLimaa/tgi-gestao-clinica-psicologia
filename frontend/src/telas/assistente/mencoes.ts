// Menções de paciente com @ (DF7-3). Funções puras, testadas sem tela.
//
// Na tela, o campo mostra "@Nome" (o nome social em destaque, DF2-4). Cada
// menção guarda o paciente e a posição do trecho no texto. No envio, cada
// trecho vira um marcador (@P1, @P2), e o mapa leva só os ids: o nome nunca
// sai do navegador. Editar dentro de uma menção, ou apagá-la com Backspace,
// remove a menção inteira (decisão do Erick), para o nome não ir ao serviço de
// IA como texto digitado.

export interface PacienteMencionado {
  id: string;
  nome_completo: string;
  nome_social: string | null;
}

export interface Mencao {
  /** Posição do "@" no texto. */
  inicio: number;
  /** Posição logo depois do nome. */
  fim: number;
  paciente: PacienteMencionado;
}

export interface EstadoDoCampo {
  texto: string;
  mencoes: Mencao[];
  /** Onde o cursor deve ficar depois da mudança. */
  cursor: number;
}

/** O nome que aparece: o social, quando há (DF2-4). */
export function nomePrincipal(paciente: Pick<PacienteMencionado, "nome_completo" | "nome_social">): string {
  return paciente.nome_social ?? paciente.nome_completo;
}

export function textoDaMencao(paciente: PacienteMencionado): string {
  return `@${nomePrincipal(paciente)}`;
}

/**
 * Aplica ao estado a mudança feita no campo (de `anterior` para `novo`).
 *
 * O trecho mudado é achado pelo começo e pelo fim em comum dos dois textos.
 * Menções antes dele ficam; depois dele, andam junto com o texto; as que ele
 * toca são removidas inteiras, com o resto do texto delas.
 */
export function aplicarEdicao(anterior: string, novo: string, mencoes: Mencao[]): EstadoDoCampo {
  let comeco = 0;
  const limite = Math.min(anterior.length, novo.length);
  while (comeco < limite && anterior[comeco] === novo[comeco]) {
    comeco += 1;
  }
  let fimComum = 0;
  while (
    fimComum < limite - comeco &&
    anterior[anterior.length - 1 - fimComum] === novo[novo.length - 1 - fimComum]
  ) {
    fimComum += 1;
  }
  const fimNoAnterior = anterior.length - fimComum;
  const inserido = novo.slice(comeco, novo.length - fimComum);

  // Uma menção é tocada quando o trecho mudado cai dentro dela. Inserir
  // exatamente no começo ou no fim não a toca.
  const tocadas = mencoes.filter((m) =>
    comeco === fimNoAnterior ? comeco > m.inicio && comeco < m.fim : comeco < m.fim && fimNoAnterior > m.inicio,
  );
  if (tocadas.length === 0) {
    const deslocamento = inserido.length - (fimNoAnterior - comeco);
    return {
      texto: novo,
      mencoes: mencoes.map((m) =>
        m.inicio >= fimNoAnterior ? { ...m, inicio: m.inicio + deslocamento, fim: m.fim + deslocamento } : m,
      ),
      cursor: comeco + inserido.length,
    };
  }

  const inicioRemovido = Math.min(comeco, ...tocadas.map((m) => m.inicio));
  const fimRemovido = Math.max(fimNoAnterior, ...tocadas.map((m) => m.fim));
  const texto = anterior.slice(0, inicioRemovido) + inserido + anterior.slice(fimRemovido);
  const deslocamento = texto.length - anterior.length;
  return {
    texto,
    mencoes: mencoes
      .filter((m) => !tocadas.includes(m))
      .map((m) => (m.inicio >= fimRemovido ? { ...m, inicio: m.inicio + deslocamento, fim: m.fim + deslocamento } : m)),
    cursor: inicioRemovido + inserido.length,
  };
}

/** O "@termo" sendo digitado antes do cursor, fora de menção, ou null. */
export function buscaEmAndamento(
  texto: string,
  cursor: number,
  mencoes: Mencao[],
): { inicio: number; termo: string } | null {
  const antes = texto.slice(0, cursor);
  const arroba = antes.lastIndexOf("@");
  if (arroba < 0) {
    return null;
  }
  if (arroba > 0 && !/\s/.test(antes[arroba - 1])) {
    return null;
  }
  if (mencoes.some((m) => arroba >= m.inicio && arroba < m.fim)) {
    return null;
  }
  const termo = antes.slice(arroba + 1);
  if (termo.includes("\n") || termo.length > 60 || termo.startsWith(" ")) {
    return null;
  }
  return { inicio: arroba, termo };
}

/** Troca o "@termo" (de `inicio` até o cursor) pela menção do paciente escolhido. */
export function inserirMencao(
  texto: string,
  mencoes: Mencao[],
  inicio: number,
  cursor: number,
  paciente: PacienteMencionado,
): EstadoDoCampo {
  const trecho = textoDaMencao(paciente);
  const depois = texto.slice(cursor);
  const espaco = depois.startsWith(" ") ? "" : " ";
  const novoTexto = texto.slice(0, inicio) + trecho + espaco + depois;
  const deslocamento = novoTexto.length - texto.length;
  const nova: Mencao = { inicio, fim: inicio + trecho.length, paciente };
  return {
    texto: novoTexto,
    mencoes: [
      ...mencoes.map((m) =>
        m.inicio >= cursor ? { ...m, inicio: m.inicio + deslocamento, fim: m.fim + deslocamento } : m,
      ),
      nova,
    ].sort((a, b) => a.inicio - b.inicio),
    cursor: inicio + trecho.length + 1,
  };
}

export interface Envio {
  /** O texto que vai à API, com @P1 no lugar dos nomes. */
  texto: string;
  /** Marcador sem o @ para o id do paciente. */
  mencoes: Record<string, string>;
  /** Marcador para o paciente, só na memória do cartão, para trocar na resposta. */
  pacientes: Record<string, PacienteMencionado>;
}

/**
 * Monta o envio: cada menção vira o marcador, numerado pela ordem em que o
 * paciente aparece. O mesmo paciente citado duas vezes usa o mesmo marcador.
 */
export function montarEnvio(texto: string, mencoes: Mencao[]): Envio {
  const ordenadas = [...mencoes].sort((a, b) => a.inicio - b.inicio);
  const marcadorDe = new Map<string, string>();
  const pacientes: Record<string, PacienteMencionado> = {};
  for (const m of ordenadas) {
    if (!marcadorDe.has(m.paciente.id)) {
      const marcador = `P${marcadorDe.size + 1}`;
      marcadorDe.set(m.paciente.id, marcador);
      pacientes[marcador] = m.paciente;
    }
  }
  let saida = "";
  let posicao = 0;
  for (const m of ordenadas) {
    saida += texto.slice(posicao, m.inicio) + `@${marcadorDe.get(m.paciente.id)}`;
    posicao = m.fim;
  }
  saida += texto.slice(posicao);
  const mapa: Record<string, string> = {};
  for (const [pacienteId, marcador] of marcadorDe) {
    mapa[marcador] = pacienteId;
  }
  return { texto: saida.trim(), mencoes: mapa, pacientes };
}

export type PedacoDeTexto = { tipo: "texto"; texto: string } | { tipo: "paciente"; texto: string };

/**
 * Divide a resposta em pedaços de texto e de paciente: "P1" e "@P1" do mapa
 * viram o nome. Marcador fora do mapa fica como veio. O resultado é sempre
 * texto simples, nunca HTML.
 */
export function trocarMarcadores(texto: string, pacientes: Record<string, PacienteMencionado>): PedacoDeTexto[] {
  const pedacos: PedacoDeTexto[] = [];
  const padrao = /@?\b(P\d{1,3})\b/g;
  let posicao = 0;
  for (const achado of texto.matchAll(padrao)) {
    const paciente = pacientes[achado[1]];
    if (!paciente || achado.index === undefined) {
      continue;
    }
    if (achado.index > posicao) {
      pedacos.push({ tipo: "texto", texto: texto.slice(posicao, achado.index) });
    }
    pedacos.push({ tipo: "paciente", texto: nomePrincipal(paciente) });
    posicao = achado.index + achado[0].length;
  }
  if (posicao < texto.length) {
    pedacos.push({ tipo: "texto", texto: texto.slice(posicao) });
  }
  return pedacos;
}
