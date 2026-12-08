// Escala de descuento por pares del rediseño (función tierD del diseño).
// Sin dependencias: se usa igual en el navegador (carrito) y en el servidor (cobro).

/** Escalones: a partir de `minPairs` pares se aplica `percent` % de descuento. */
export const PAIR_DISCOUNT_TIERS: ReadonlyArray<{ minPairs: number; percent: number }> = [
  { minPairs: 90, percent: 37 },
  { minPairs: 60, percent: 32 },
  { minPairs: 30, percent: 26 },
  { minPairs: 20, percent: 22 },
  { minPairs: 10, percent: 15 },
];

/**
 * Porcentaje de descuento por número de pares del pedido personalizado:
 * 10–19 → 15 %, 20–29 → 22 %, 30–59 → 26 %, 60–89 → 32 %, 90 o más → 37 %.
 * Los paquetes listos no cuentan para la escala (traen su propio descuento).
 */
export function pairDiscountPercent(pairs: number): number {
  for (const tier of PAIR_DISCOUNT_TIERS) {
    if (pairs >= tier.minPairs) return tier.percent;
  }
  return 0;
}

/** Precio con descuento, redondeado a pesos como en el diseño (finP). */
export function applyDiscount(price: number, percent: number): number {
  return Math.round(price * (1 - percent / 100));
}
