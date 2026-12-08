// Textos que citan la escala de descuento por pares (barra de avisos, inicio,
// Preguntas frecuentes, Contacto, blog). En messages/*.json (y en lo editado
// desde «Editar en la página») llevan marcas que se reemplazan con la escala
// vigente de Configuración, para que no se queden con porcentajes viejos:
//
//   [[desde]]      pares del primer escalón (10)
//   [[pct-desde]]  descuento del primer escalón (15)
//   [[pct-max]]    descuento más alto (37)
//   [[escala]]     la escala completa en una frase
//
// Y los que citan los tamaños de los paquetes (se crean y borran en el panel,
// migración 067):
//
//   [[paquetes]]    paquetes listos a la venta: «15, 20, 30, 60 y 90»
//   [[paquetes-o]]  tamaños del paquete personalizado: «15, 20, 30, 60 o 90»
//
// No son marcas ICU ({…}), así que quien edite el texto puede quitarlas.
import type { DiscountTier } from "./discounts";

type Locale = "es" | "en";

const TOKEN_RE = /\[\[(desde|pct-desde|pct-max|escala|paquetes|paquetes-o)\]\]/g;

/** Tamaños de paquete que citan los textos. */
export interface PackageSizesText {
  /** Paquetes listos a la venta */
  sale: readonly number[];
  /** Tamaños del paquete personalizado (también los de paquetes quitados de la tienda) */
  custom: readonly number[];
}

/** Tamaños del diseño, si no se pueden leer los de la tienda. */
export const DESIGN_PACKAGE_SIZES_TEXT: PackageSizesText = {
  sale: [15, 20, 30, 60, 90],
  custom: [15, 20, 30, 60, 90],
};

/** «15, 20, 30, 60 y 90» (conj = "y"/"and") o «15, 20, 30, 60 o 90» (conj = "o"/"or"). */
export function sizesPhrase(sizes: readonly number[], conj: string): string {
  const list = Array.from(new Set(sizes)).sort((a, b) => a - b).map(String);
  if (list.length <= 1) return list[0] ?? "";
  const last = list.pop();
  return `${list.join(", ")} ${conj} ${last}`;
}

/** «15% de 10 a 19 pares, 22% de 20 a 29 … y 37% desde 90 pares» (o en inglés). */
export function discountScalePhrase(tiers: readonly DiscountTier[], locale: Locale): string {
  const asc = [...tiers].sort((a, b) => a.minPairs - b.minPairs);
  if (asc.length === 0) return "";
  const en = locale === "en";
  const parts = asc.map((t, i) => {
    const next = asc[i + 1];
    const unit = i === 0 ? (en ? " pairs" : " pares") : "";
    if (!next) return en ? `${t.percent}% from ${t.minPairs} pairs` : `${t.percent}% desde ${t.minPairs} pares`;
    return en
      ? `${t.percent}% for ${t.minPairs} to ${next.minPairs - 1}${unit}`
      : `${t.percent}% de ${t.minPairs} a ${next.minPairs - 1}${unit}`;
  });
  if (parts.length === 1) return parts[0];
  const last = parts.pop();
  return `${parts.join(", ")} ${en ? "and" : "y"} ${last}`;
}

function tokenValues(tiers: readonly DiscountTier[], locale: Locale, sizes: PackageSizesText): Record<string, string> {
  const en = locale === "en";
  const asc = [...tiers].sort((a, b) => a.minPairs - b.minPairs);
  const first = asc[0];
  const max = asc.reduce((m, t) => Math.max(m, t.percent), 0);
  return {
    desde: String(first?.minPairs ?? ""),
    "pct-desde": String(first?.percent ?? ""),
    "pct-max": String(max),
    escala: discountScalePhrase(asc, locale),
    paquetes: sizesPhrase(sizes.sale.length ? sizes.sale : sizes.custom, en ? "and" : "y"),
    "paquetes-o": sizesPhrase(sizes.custom.length ? sizes.custom : sizes.sale, en ? "or" : "o"),
  };
}

/** Reemplaza las marcas en todos los textos (copia; no toca el original). */
export function fillDiscountTokens<T>(
  messages: T,
  tiers: readonly DiscountTier[],
  locale: Locale,
  sizes: PackageSizesText = DESIGN_PACKAGE_SIZES_TEXT
): T {
  const values = tokenValues(tiers, locale, sizes);
  const walk = (node: unknown): unknown => {
    if (typeof node === "string") {
      return node.includes("[[") ? node.replace(TOKEN_RE, (_, k: string) => values[k] ?? "") : node;
    }
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) out[k] = walk(v);
      return out;
    }
    return node;
  };
  return walk(messages) as T;
}
