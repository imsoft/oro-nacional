// Escala de descuento por pares del rediseño (función tierD del diseño).
// Sin dependencias: se usa igual en el navegador (carrito) y en el servidor (cobro).
//
// La escala se edita en el panel (Configuración) y se guarda en
// store_settings.pair_discount_tiers (migración 064). El servidor la lee y la
// manda a las páginas: el navegador nunca decide el descuento que se cobra.
// Si la columna no existe o trae algo no válido se usa la escala del diseño.

/** Escalón: a partir de `minPairs` pares se aplica `percent` % de descuento. */
export interface DiscountTier {
  minPairs: number;
  percent: number;
}

/** Escala del diseño, de menor a mayor: 10 → 15 %, 20 → 22 %, 30 → 26 %, 60 → 32 %, 90 → 37 %. */
export const DEFAULT_PAIR_DISCOUNT_TIERS: ReadonlyArray<DiscountTier> = [
  { minPairs: 10, percent: 15 },
  { minPairs: 20, percent: 22 },
  { minPairs: 30, percent: 26 },
  { minPairs: 60, percent: 32 },
  { minPairs: 90, percent: 37 },
];

/** Límites de la escala editable. */
export const TIER_LIMITS = { maxTiers: 10, minPairs: 1, maxPairs: 1000, maxPercent: 90 } as const;

export type TierValidation = { ok: true; tiers: DiscountTier[] } | { ok: false; error: string };

/**
 * Valida una escala: de 1 a 10 escalones, pares enteros de 1 a 1000 sin
 * repetir y descuentos de 0 a 90 % (hasta 2 decimales). Devuelve la escala
 * ordenada de menor a mayor número de pares.
 */
export function validateDiscountTiers(raw: unknown): TierValidation {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: "La escala necesita al menos un escalón." };
  if (raw.length > TIER_LIMITS.maxTiers) {
    return { ok: false, error: `La escala admite hasta ${TIER_LIMITS.maxTiers} escalones.` };
  }
  const tiers: DiscountTier[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return { ok: false, error: "Escalón no válido." };
    const { minPairs, percent } = item as Record<string, unknown>;
    if (
      typeof minPairs !== "number" ||
      !Number.isInteger(minPairs) ||
      minPairs < TIER_LIMITS.minPairs ||
      minPairs > TIER_LIMITS.maxPairs
    ) {
      return { ok: false, error: `Los pares deben ser un número entero de ${TIER_LIMITS.minPairs} a ${TIER_LIMITS.maxPairs}.` };
    }
    if (typeof percent !== "number" || !Number.isFinite(percent) || percent < 0 || percent > TIER_LIMITS.maxPercent) {
      return { ok: false, error: `El descuento debe ir de 0 a ${TIER_LIMITS.maxPercent} %.` };
    }
    tiers.push({ minPairs, percent: Math.round(percent * 100) / 100 });
  }
  tiers.sort((a, b) => a.minPairs - b.minPairs);
  for (let i = 1; i < tiers.length; i++) {
    if (tiers[i].minPairs === tiers[i - 1].minPairs) {
      return { ok: false, error: `Hay dos escalones que empiezan en ${tiers[i].minPairs} pares.` };
    }
  }
  return { ok: true, tiers };
}

/** Escala guardada en la base, o la del diseño si falta o no es válida. */
export function resolveDiscountTiers(raw: unknown): DiscountTier[] {
  const parsed = validateDiscountTiers(raw);
  return parsed.ok ? parsed.tiers : DEFAULT_PAIR_DISCOUNT_TIERS.map((t) => ({ ...t }));
}

/**
 * Porcentaje de descuento por número de pares del pedido personalizado. Con la
 * escala del diseño: 10–19 → 15 %, 20–29 → 22 %, 30–59 → 26 %, 60–89 → 32 %,
 * 90 o más → 37 %. Los paquetes listos no cuentan para la escala (traen su
 * propio descuento). `tiers` va de menor a mayor.
 */
export function pairDiscountPercent(
  pairs: number,
  tiers: ReadonlyArray<DiscountTier> = DEFAULT_PAIR_DISCOUNT_TIERS
): number {
  let percent = 0;
  for (const tier of tiers) {
    if (pairs >= tier.minPairs) percent = tier.percent;
  }
  return percent;
}

/** Pares desde los que hay descuento (primer escalón con más de 0 %). null si no hay. */
export function firstDiscountPairs(tiers: ReadonlyArray<DiscountTier>): number | null {
  return tiers.find((t) => t.percent > 0)?.minPairs ?? null;
}

/** Precio con descuento, redondeado a pesos como en el diseño (finP). */
export function applyDiscount(price: number, percent: number): number {
  return Math.round(price * (1 - percent / 100));
}
