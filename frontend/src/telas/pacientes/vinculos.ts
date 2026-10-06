import type { Vinculo } from "../../api/tipos";

/** Vínculos do responsável legal, na ordem do seletor. Os valores são os do banco. */
export const VINCULOS: { valor: Vinculo; rotulo: string }[] = [
  { valor: "mae", rotulo: "Mãe" },
  { valor: "pai", rotulo: "Pai" },
  { valor: "tutor", rotulo: "Tutor" },
  { valor: "curador", rotulo: "Curador" },
  { valor: "outro", rotulo: "Outro" },
];

export const ROTULO_VINCULO = Object.fromEntries(
  VINCULOS.map(({ valor, rotulo }) => [valor, rotulo]),
) as Record<Vinculo, string>;
