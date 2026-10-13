import { describe, expect, it } from "vitest";

import { MARCA } from "./marca";
import { CORES_SITUACAO, FUNDO_HOJE, LEGENDA, TEXTO_CARTAO } from "./telas/agenda/status";
import { CORES_SITUACAO_COBRANCA, CORES_VENCIDA } from "./telas/financeiro/situacao";
import { CORES_DO_INDICADOR } from "./telas/inicio/Indicadores";
import { tema } from "./tema";

// Contraste do WCAG 2.1: (L1 + 0,05) / (L2 + 0,05), com a luminância relativa.
function luminancia(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const canal = parseInt(hex.slice(i, i + 2), 16) / 255;
    return canal <= 0.03928 ? canal / 12.92 : ((canal + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const [clara, escura] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (clara + 0.05) / (escura + 0.05);
}

describe("cores do tema", () => {
  it("a primary do tema é a versão acessível da cor da marca", () => {
    expect(tema.palette.primary.main).toBe(MARCA.cores.principalAcessivel);
    expect(tema.palette.primary.contrastText).toBe("#FFFFFF");
  });

  it("texto branco sobre a primary passa dos 4,5:1 do WCAG AA", () => {
    expect(contraste(tema.palette.primary.main, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });

  it("a cor da marca não serve para texto branco, e por isso não é a primary", () => {
    expect(contraste(MARCA.cores.principal, "#FFFFFF")).toBeLessThan(4.5);
  });

  it("o texto usa a cor escura da marca", () => {
    expect(tema.palette.text.primary).toBe(MARCA.cores.textoEscuro);
  });
});

describe("fundo, cartões e menu (F8.1)", () => {
  /** Cor com transparência sobre um fundo, como o navegador pinta. */
  function sobre(fundo: string, opacidade: number): string {
    const canal = (i: number) => Math.round(parseInt(fundo.slice(i, i + 2), 16) * (1 - opacidade));
    return `#${[1, 3, 5].map((i) => canal(i).toString(16).padStart(2, "0")).join("")}`;
  }

  it("o fundo da página é o cinza claro da marca, e os cartões são brancos", () => {
    expect(tema.palette.background.default).toBe(MARCA.cores.fundoPagina);
    expect(tema.palette.background.paper).toBe("#FFFFFF");
  });

  it("o texto escuro sobre o fundo cinza passa dos 4,5:1", () => {
    expect(contraste(tema.palette.text.primary, MARCA.cores.fundoPagina)).toBeGreaterThanOrEqual(4.5);
  });

  it("o texto secundário (preto a 60 %) sobre o fundo cinza passa dos 4,5:1", () => {
    expect(tema.palette.text.secondary).toBe("rgba(0, 0, 0, 0.6)");
    expect(contraste(sobre(MARCA.cores.fundoPagina, 0.6), MARCA.cores.fundoPagina)).toBeGreaterThanOrEqual(4.5);
  });

  it("o item ativo do menu, na cor acessível sobre o fundo claro, passa dos 4,5:1", () => {
    expect(contraste(MARCA.cores.principalAcessivel, MARCA.cores.fundoDestaque)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.entries(CORES_DO_INDICADOR))("o número do indicador %s sobre o branco passa dos 4,5:1", (_, cores) => {
    expect(contraste(cores.cor, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    // O ícone, sobre o fundo claro dele, passa dos 3:1 de elemento gráfico
    expect(contraste(cores.cor, cores.fundo)).toBeGreaterThanOrEqual(3);
  });

  it("texto maior: body2, botões e células com 15 px, legendas com 13 px (item 14)", () => {
    expect(tema.typography.body2.fontSize).toBe("0.9375rem");
    expect(tema.typography.button.fontSize).toBe("0.9375rem");
    expect(tema.typography.caption.fontSize).toBe("0.8125rem");
    expect(tema.typography.body1.fontSize).toBe("1rem");
  });
});

describe("cores da agenda (DF3-10 e DF3.1-1)", () => {
  const situacoes = Object.entries(CORES_SITUACAO);
  const claros = situacoes.filter(([, cores]) => cores.claro !== "transparent");

  it.each(claros)("texto do cartão sobre o fundo claro de %s passa dos 4,5:1", (_, cores) => {
    expect(contraste(TEXTO_CARTAO, cores.claro)).toBeGreaterThanOrEqual(4.5);
  });

  it("o cancelado, sem fundo, fica legível sobre o branco e sobre o dia de hoje", () => {
    expect(contraste(TEXTO_CARTAO, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(contraste(TEXTO_CARTAO, FUNDO_HOJE)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(situacoes)("o rótulo do detalhe de %s passa dos 4,5:1", (_, cores) => {
    expect(contraste(cores.texto, cores.fundo)).toBeGreaterThanOrEqual(4.5);
  });

  it("o número de hoje, branco no círculo da primary, passa dos 4,5:1", () => {
    expect(contraste(tema.palette.primary.contrastText, tema.palette.primary.main)).toBeGreaterThanOrEqual(4.5);
  });

  it("o texto da legenda, escuro sobre o branco, passa dos 4,5:1", () => {
    expect(LEGENDA).toHaveLength(5);
    expect(contraste(tema.palette.text.primary, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });

  it("o status escrito na própria cor não passaria sobre o fundo claro, e por isso o texto é escuro", () => {
    expect(contraste(CORES_SITUACAO.agendado.fundo, CORES_SITUACAO.agendado.claro)).toBeLessThan(4.5);
  });
});

describe("cores do financeiro (F5)", () => {
  it.each(Object.entries(CORES_SITUACAO_COBRANCA))("o rótulo de %s passa dos 4,5:1", (_, cores) => {
    expect(contraste(cores.texto, cores.fundo)).toBeGreaterThanOrEqual(4.5);
  });

  it("a marca Vencida passa dos 4,5:1", () => {
    expect(contraste(CORES_VENCIDA.texto, CORES_VENCIDA.fundo)).toBeGreaterThanOrEqual(4.5);
  });
});
