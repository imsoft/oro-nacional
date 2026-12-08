// Resumen del pedido del catálogo de broqueles (panel del carrito del diseño).
// Sin dependencias: sirve en el navegador y, en la etapa de pago, en el servidor.
import { applyDiscount, pairDiscountPercent, DEFAULT_PAIR_DISCOUNT_TIERS, type DiscountTier } from "./discounts";

/** Variante de un paquete listo: '15' es el básico; '15:1', '15:2'... opciones del panel. */
export interface PackageVariant {
  key: string;
  pairs: number;
  /** 0 = básico; 1, 2... = opción */
  option: number;
  price: number;
  /** false si el paquete se vende sin caja (Productos → paquetes) */
  withBox?: boolean;
}

export interface CartModelInfo {
  code: string;
  name: string;
  /** Precio por par sin descuento (MXN). null si no hay precio. */
  price: number | null;
}

export interface CartInput {
  qty: Record<string, number>;
  /** Tamaño del paquete personalizado (0 = pedido libre) */
  pack: number;
  pkgs: Record<string, number>;
}

export interface CartPackageLine extends PackageVariant {
  count: number;
  subtotal: number;
}

export interface CartModelLine extends CartModelInfo {
  pairs: number;
}

export interface CartSummary {
  packageLines: CartPackageLine[];
  modelLines: CartModelLine[];
  /** Pares de los paquetes listos */
  packagePairs: number;
  /** Pares del pedido personalizado */
  customPairs: number;
  packageSubtotal: number;
  /** Subtotal del personalizado sin descuento */
  customSubtotal: number;
  /** Descuento aplicado al personalizado (%) */
  discount: number;
  /** Personalizado con descuento, redondeado */
  customTotal: number;
  /** Total del pedido antes de envío */
  total: number;
  empty: boolean;
}

/**
 * Descuento que muestran las tarjetas (dCard del diseño): con paquete
 * personalizado, el del tamaño elegido; en pedido libre, la escala por pares.
 */
export function displayDiscount(
  pack: number,
  customPairs: number,
  packDiscount: (pairs: number) => number,
  tiers: ReadonlyArray<DiscountTier> = DEFAULT_PAIR_DISCOUNT_TIERS
): number {
  return pack ? packDiscount(pack) : pairDiscountPercent(customPairs, tiers);
}

/**
 * Descuento que se cobra (dApl del diseño): el del paquete personalizado solo
 * cuando está completo; si no, la escala por pares.
 */
export function appliedDiscount(
  pack: number,
  customPairs: number,
  packDiscount: (pairs: number) => number,
  tiers: ReadonlyArray<DiscountTier> = DEFAULT_PAIR_DISCOUNT_TIERS
): number {
  return pack && customPairs === pack ? packDiscount(pack) : pairDiscountPercent(customPairs, tiers);
}

export function summarizeCart(
  input: CartInput,
  models: ReadonlyMap<string, CartModelInfo>,
  variants: ReadonlyMap<string, PackageVariant>,
  packDiscount: (pairs: number) => number,
  /** Escala por pares (la del servidor; por omisión, la del diseño) */
  tiers: ReadonlyArray<DiscountTier> = DEFAULT_PAIR_DISCOUNT_TIERS
): CartSummary {
  const packageLines: CartPackageLine[] = [];
  for (const [key, count] of Object.entries(input.pkgs)) {
    const v = variants.get(key);
    if (!v || !(count > 0)) continue;
    packageLines.push({ ...v, count, subtotal: v.price * count });
  }
  packageLines.sort((a, b) => a.pairs - b.pairs || a.option - b.option);

  const modelLines: CartModelLine[] = [];
  for (const [code, pairs] of Object.entries(input.qty)) {
    const m = models.get(code);
    // Modelos que ya no están disponibles no entran al pedido
    if (!m || !(pairs > 0)) continue;
    modelLines.push({ ...m, pairs });
  }

  const customPairs = modelLines.reduce((a, l) => a + l.pairs, 0);
  const packagePairs = packageLines.reduce((a, l) => a + l.pairs * l.count, 0);
  const packageSubtotal = packageLines.reduce((a, l) => a + l.subtotal, 0);
  const customSubtotal = modelLines.reduce((a, l) => a + l.pairs * (l.price ?? 0), 0);
  const discount = appliedDiscount(input.pack, customPairs, packDiscount, tiers);
  const customTotal = applyDiscount(customSubtotal, discount);

  return {
    packageLines,
    modelLines,
    packagePairs,
    customPairs,
    packageSubtotal,
    customSubtotal,
    discount,
    customTotal,
    total: packageSubtotal + customTotal,
    empty: packageLines.length === 0 && modelLines.length === 0,
  };
}

export interface WhatsAppOrderText {
  greeting: string;
  /** (pares, opción) → 'Paquete de 15 pares' / 'Paquete de 15 pares · Opción 1' */
  packageName: (pairs: number, option: number) => string;
  withBox: string;
  customPackHeader: (pack: number) => string;
  freeOrderHeader: string;
  customPairsLabel: string;
}

/** Mensaje de WhatsApp del pedido (msgWa del diseño). */
export function whatsAppOrderMessage(summary: CartSummary, pack: number, tx: WhatsAppOrderText): string {
  const parts: string[] = [tx.greeting];
  for (const l of summary.packageLines) {
    parts.push(`• ${tx.packageName(l.pairs, l.option)}${l.withBox === false ? "" : ` (${tx.withBox})`} x${l.count}`);
  }
  if (summary.modelLines.length > 0) {
    parts.push(pack ? tx.customPackHeader(pack) : tx.freeOrderHeader);
    for (const l of summary.modelLines) parts.push(`• ${l.code} ${l.name} x${l.pairs}`);
    parts.push(`${tx.customPairsLabel}: ${summary.customPairs}`);
  }
  return parts.join("\n");
}

/** Formato de dinero del diseño: $1,234 (pesos, sin centavos). */
export function formatMxn(n: number): string {
  return "$" + Math.round(n).toLocaleString("es-MX");
}
