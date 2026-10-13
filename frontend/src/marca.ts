// Identidade visual: o único lugar com nome, slogan, cores e imagens da marca
// (docs/PLANO_FRONTEND.md, seção 8). O tema, a barra e o login leem daqui.

import icone from "./assets/mindcare_icone.png";
import logo from "./assets/mindcare_logo.png";

export const MARCA = {
  nome: "MindCare",
  slogan: "Gestão Inteligente para Clínicas de Psicologia",
  cores: {
    /** Cor da marca: destaques, ícones decorativos e fundos claros. */
    principal: "#28958A",
    /**
     * Versão escura da principal, para o fundo dos botões e todo texto branco
     * sobre a cor. Tem contraste de 5,1:1 com o branco, acima dos 4,5:1 do WCAG AA;
     * a principal tem só 3,6:1. É a "primary" do tema.
     */
    principalAcessivel: "#207A71",
    textoEscuro: "#101D2B",
    /** Fundo das páginas, cinza bem claro (F8.1). Os cartões ficam brancos sobre ele. */
    fundoPagina: "#F4F6F6",
    /** Borda suave dos cartões (F8.1). */
    bordaCartao: "#E1E7E6",
    /** Fundo claro da cor da marca: item ativo do menu e destaques (F8.1). */
    fundoDestaque: "#E6F4F2",
  },
  /** Logo completo, com o nome e o slogan desenhados. */
  logo,
  /** Só o símbolo. Também é o favicon, no index.html. */
  icone,
} as const;
