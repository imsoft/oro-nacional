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
// No son marcas ICU ({…}), así que quien edite el texto puede quitarlas.
import type { DiscountTier } from "./discounts";

type Locale = "es" | "en";

const TOKEN_RE = /\[\[(desde|pct-desde|pct-max|escala)\]\]/g;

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

function tokenValues(tiers: readonly DiscountTier[], locale: Locale): Record<string, string> {
  const asc = [...tiers].sort((a, b) => a.minPairs - b.minPairs);
  const first = asc[0];
  const max = asc.reduce((m, t) => Math.max(m, t.percent), 0);
  return {
    desde: String(first?.minPairs ?? ""),
    "pct-desde": String(first?.percent ?? ""),
    "pct-max": String(max),
    escala: discountScalePhrase(asc, locale),
  };
}

/** Reemplaza las marcas en todos los textos (copia; no toca el original). */
export function fillDiscountTokens<T>(messages: T, tiers: readonly DiscountTier[], locale: Locale): T {
  const values = tokenValues(tiers, locale);
  const walk = (node: unknown): unknown => {
    if (typeof node === "string") {
      return node.includes("[[") ? node.replace(TOKEN_RE, (_, k: string) => values[k] ?? "") : node;
    }
    if (node && typeof node === "object" && !Array.isArray(node)) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) out[k] = walk(v);
      return out;
    }
    return node;
  };
  return walk(messages) as T;
}
