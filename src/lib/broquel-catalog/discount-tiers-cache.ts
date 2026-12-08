// Escala de descuento vigente con caché, para textos y metadatos. SOLO servidor.
// Se invalida con DISCOUNT_TIERS_TAG al guardar Configuración
// (/api/admin/revalidate con target «catalog»).
import { unstable_cache } from "next/cache";
import { getPairDiscountTiers } from "./server";
import { DEFAULT_PAIR_DISCOUNT_TIERS } from "./discounts";

export const DISCOUNT_TIERS_TAG = "discount-tiers";

export const getCachedDiscountTiers = unstable_cache(
  async () => {
    try {
      return await getPairDiscountTiers();
    } catch {
      return DEFAULT_PAIR_DISCOUNT_TIERS;
    }
  },
  ["discount-tiers-v1"],
  { tags: [DISCOUNT_TIERS_TAG], revalidate: 600 }
);
