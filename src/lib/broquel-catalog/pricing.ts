// Precio por par de un modelo con la fórmula de la calculadora Broquel.
import {
  calculateBroquelBreakdown,
  type BroquelPricingParameters,
  type SubcategoryBroquelPricingData,
} from "@/lib/supabase/pricing";

/**
 * Precio por par en MXN, redondeado a pesos como en el diseño.
 * Una "pieza" de la calculadora es un par vendido, así que siempre se cotiza 1 pieza
 * (sin importar las piezas base `pz` de los parámetros generales).
 */
export function broquelPairPrice(
  costs: SubcategoryBroquelPricingData,
  params: BroquelPricingParameters
): number {
  return Math.round(calculateBroquelBreakdown(costs, params, 1).finalPrice);
}
