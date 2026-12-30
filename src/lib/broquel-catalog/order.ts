// Cotización del pedido de broqueles (etapa 2: pago).
// Sin dependencias de servidor: la usan la página de pago (para mostrar el
// resumen) y la ruta /api/pedidos (para cobrar). El cobro SIEMPRE se calcula en
// el servidor con el catálogo del servidor; el navegador solo manda cantidades.
import { summarizeCart, type CartInput, type CartModelInfo, type CartSummary, type PackageVariant } from "./cart";
import { DEFAULT_PAIR_DISCOUNT_TIERS, type DiscountTier } from "./discounts";
import { isValidPackagePairs } from "./packages";
import type { BroquelCatalog } from "./types";
import { zoneForZip, type ShippingZones } from "../shipping/settings";

/**
 * Tamaños de paquete personalizado que ofrece la tienda: los de todos sus
 * paquetes (también los quitados de la tienda, cuyo descuento sigue sirviendo),
 * de menor a mayor. El pedido libre (0) no va en la lista.
 */
export function customPackSizes(catalog: Pick<BroquelCatalog, "packages" | "packDiscounts">): number[] {
  const sizes = new Set<number>(catalog.packages.map((p) => p.pairs));
  for (const key of Object.keys(catalog.packDiscounts ?? {})) {
    const n = Number(key);
    if (isValidPackagePairs(n)) sizes.add(n);
  }
  return Array.from(sizes).sort((a, b) => a - b);
}
/** Tope de pares por modelo (igual que el campo del catálogo). */
export const CHECKOUT_MAX_PAIRS_PER_MODEL = 999;
/** Tope de paquetes listos de una misma variante. */
export const CHECKOUT_MAX_PACKAGES = 50;
/** Tope de modelos distintos en un pedido. */
export const CHECKOUT_MAX_MODELS = 200;

export type CheckoutMethod = "card" | "transfer" | "link";
/** Plazo del link de pago: 1 = un solo pago; 3, 6 o 12 = meses con intereses. */
export type LinkPlan = 1 | 3 | 6 | 12;
export const LINK_PLANS: readonly LinkPlan[] = [1, 3, 6, 12];

/** Envío elegido por el cliente (orders.shipping_method, migración 064). */
export type ShippingMethod = "estandar" | "express";
export const SHIPPING_METHODS: readonly ShippingMethod[] = ["estandar", "express"];

/** Envío con los ajustes de la tienda (store_settings). */
export interface ShippingSettings {
  /** Gratis a partir de este monto (MXN). null o 0 = no aplica. Solo para el estándar. */
  freeShippingFrom: number | null;
  /** Costo del envío estándar (MXN). null = por confirmar (no se cobra). */
  standardCost: number | null;
  /**
   * Costo del envío exprés (MXN). null = no se ofrece (vacío o 0 en el panel,
   * o falta la migración 064 para guardar el método en el pedido).
   */
  expressCost?: number | null;
  /** Tiempo de entrega en días hábiles, p. ej. '3-5'. */
  deliveryTime: string | null;
  /**
   * Tarifas por zona (modo «zonas», migración 077). Con ellas standardCost
   * viene en null hasta que settingsForZip lo resuelve con el C. P.
   */
  zones?: ShippingZones | null;
}

/**
 * Ajustes con la tarifa de la zona del C. P. Sin zonas no cambia nada; con un
 * C. P. que no es de ningún estado el costo queda sin resolver (null). Las
 * zonas son una sola tarifa por destino: no hay exprés.
 */
export function settingsForZip(settings: ShippingSettings, zip: string): ShippingSettings {
  if (!settings.zones) return settings;
  return { ...settings, standardCost: zoneForZip(settings.zones, zip)?.price ?? null, expressCost: null };
}

/** ¿Se ofrece el envío exprés? Solo con un costo mayor a 0 capturado. */
export function expressAvailable(settings: ShippingSettings): boolean {
  return settings.expressCost != null && Number(settings.expressCost) > 0;
}

export interface CartContext {
  models: Map<string, CartModelInfo>;
  variants: Map<string, PackageVariant>;
  packDiscount: (pairs: number) => number;
  /** Tamaños de paquete personalizado vigentes (pares); otro tamaño se cobra como pedido libre */
  packSizes: ReadonlySet<number>;
  /** Datos de cada modelo disponible (foto y nombres) para las líneas del pedido. */
  modelData: Map<string, { name: string; nameEs: string; photo: string | null }>;
  packageData: Map<string, { list: string; photo: string | null; withBox: boolean }>;
  /** Escala de descuento por pares del servidor */
  tiers: ReadonlyArray<DiscountTier>;
}

/** Lo mínimo del catálogo que necesita el pago (se manda a la página /checkout). */
export interface CheckoutCatalog {
  models: Array<{ code: string; name: string; nameEn: string | null; price: number | null; photo: string | null }>;
  packages: Array<{
    pairs: number;
    price: number;
    discount: number;
    list: string;
    photo: string | null;
    withBox?: boolean;
  }>;
  /** Escala de descuento por pares (la que cobra el servidor) */
  tiers: DiscountTier[];
  /** Descuento de cada tamaño de paquete, también de los quitados de la tienda */
  packDiscounts?: Record<number, number>;
}

/** Modelos disponibles y paquetes del catálogo, sin los datos que el pago no usa. */
export function toCheckoutCatalog(catalog: BroquelCatalog): CheckoutCatalog {
  return {
    models: catalog.families.flatMap((f) =>
      f.disponibles.map((m) => ({ code: m.code, name: m.name, nameEn: m.nameEn, price: m.pricePerPair, photo: m.photo }))
    ),
    packages: catalog.packages.map((p) => ({
      pairs: p.pairs,
      price: p.price,
      discount: p.discount,
      list: p.list,
      photo: p.photo,
      withBox: p.withBox !== false,
    })),
    tiers: catalog.discountTiers ?? DEFAULT_PAIR_DISCOUNT_TIERS.map((t) => ({ ...t })),
    ...(catalog.packDiscounts ? { packDiscounts: { ...catalog.packDiscounts } } : {}),
  };
}

/**
 * Modelos con precio y paquetes del catálogo, en el mismo formato que usa el
 * carrito (broquel-catalog-view.tsx). Solo entran los modelos disponibles con precio.
 */
export function buildCartContext(catalog: BroquelCatalog | CheckoutCatalog, locale: "es" | "en"): CartContext {
  const compact = "families" in catalog ? toCheckoutCatalog(catalog) : catalog;
  const models = new Map<string, CartModelInfo>();
  const modelData = new Map<string, { name: string; nameEs: string; photo: string | null }>();
  for (const m of compact.models) {
    if (m.price == null || !(m.price > 0)) continue;
    const name = locale === "en" ? m.nameEn || m.name : m.name;
    models.set(m.code, { code: m.code, name, price: m.price });
    modelData.set(m.code, { name, nameEs: m.name, photo: m.photo });
  }
  const variants = new Map<string, PackageVariant>();
  const packageData = new Map<string, { list: string; photo: string | null; withBox: boolean }>();
  const discounts = new Map<number, number>();
  // Descuentos de todos los tamaños (también los paquetes quitados de la tienda)
  for (const [pairs, discount] of Object.entries(compact.packDiscounts ?? {})) {
    const n = Number(pairs);
    if (Number.isFinite(n) && Number.isFinite(discount)) discounts.set(n, discount);
  }
  for (const p of compact.packages) {
    discounts.set(p.pairs, p.discount);
    if (!(p.price > 0)) continue;
    const key = String(p.pairs);
    variants.set(key, { key, pairs: p.pairs, option: 0, price: p.price, withBox: p.withBox });
    packageData.set(key, { list: p.list, photo: p.photo, withBox: p.withBox !== false });
  }
  return {
    models,
    variants,
    packDiscount: (pairs) => discounts.get(pairs) ?? 0,
    packSizes: new Set(discounts.keys()),
    modelData,
    packageData,
    tiers: compact.tiers ?? DEFAULT_PAIR_DISCOUNT_TIERS,
  };
}

const freeApplies = (merchandiseTotal: number, settings: ShippingSettings) =>
  settings.freeShippingFrom != null && settings.freeShippingFrom > 0 && merchandiseTotal >= settings.freeShippingFrom;

const money2 = (n: unknown) => {
  const cost = Number(n);
  return Number.isFinite(cost) && cost > 0 ? Math.round(cost * 100) / 100 : 0;
};

/**
 * Costo de envío.
 * - Estándar: gratis desde `freeShippingFrom`; si no, el costo estándar. Con
 *   el costo vacío (null, "por confirmar" en el panel) no se cobra: ver
 *   isShippingPending.
 * - Exprés: siempre su costo (el envío gratis es solo para el estándar). Si
 *   no se ofrece (expressAvailable), se cotiza como estándar.
 */
export function shippingCost(
  merchandiseTotal: number,
  settings: ShippingSettings,
  method: ShippingMethod = "estandar"
): number {
  if (!(merchandiseTotal > 0)) return 0;
  if (method === "express" && expressAvailable(settings)) return money2(settings.expressCost);
  if (freeApplies(merchandiseTotal, settings)) return 0;
  if (settings.standardCost == null) return 0;
  return money2(settings.standardCost);
}

/** Envío "por confirmar": estándar con el costo vacío y sin envío gratis. */
export function isShippingPending(
  merchandiseTotal: number,
  settings: ShippingSettings,
  method: ShippingMethod = "estandar"
): boolean {
  if (method === "express" && expressAvailable(settings)) return false;
  return merchandiseTotal > 0 && !freeApplies(merchandiseTotal, settings) && settings.standardCost == null;
}

export type CartValidation =
  | { ok: true; cart: CartInput }
  | { ok: false; error: "invalid" | "empty" };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Valida el carrito que manda el navegador: solo cantidades enteras positivas,
 * claves de texto razonables y un tamaño de paquete posible (0 o de 2 a 500
 * pares). Si ese tamaño es de un paquete de la tienda lo decide quoteOrder.
 */
export function parseCheckoutCart(raw: unknown): CartValidation {
  if (!isPlainObject(raw)) return { ok: false, error: "invalid" };
  const { qty, pkgs, pack } = raw;
  if (!isPlainObject(qty) || !isPlainObject(pkgs)) return { ok: false, error: "invalid" };
  if (typeof pack !== "number" || (pack !== 0 && !isValidPackagePairs(pack))) {
    return { ok: false, error: "invalid" };
  }
  const keyOk = (k: string) => k.length > 0 && k.length <= 20 && /^[A-Za-z0-9:-]+$/.test(k);
  const cleanQty: Record<string, number> = {};
  const qtyEntries = Object.entries(qty);
  if (qtyEntries.length > CHECKOUT_MAX_MODELS) return { ok: false, error: "invalid" };
  for (const [k, v] of qtyEntries) {
    if (!keyOk(k) || typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > CHECKOUT_MAX_PAIRS_PER_MODEL) {
      return { ok: false, error: "invalid" };
    }
    if (v > 0) cleanQty[k] = v;
  }
  const cleanPkgs: Record<string, number> = {};
  const pkgEntries = Object.entries(pkgs);
  if (pkgEntries.length > 20) return { ok: false, error: "invalid" };
  for (const [k, v] of pkgEntries) {
    if (!keyOk(k) || typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > CHECKOUT_MAX_PACKAGES) {
      return { ok: false, error: "invalid" };
    }
    if (v > 0) cleanPkgs[k] = v;
  }
  if (Object.keys(cleanQty).length === 0 && Object.keys(cleanPkgs).length === 0) {
    return { ok: false, error: "empty" };
  }
  return { ok: true, cart: { qty: cleanQty, pkgs: cleanPkgs, pack } };
}

export interface OrderQuote {
  summary: CartSummary;
  /** Paquete personalizado que se cotizó: el del carrito si existe en la tienda; si no, 0 (pedido libre) */
  pack: number;
  /** Monto del descuento del personalizado (MXN) */
  discountAmount: number;
  /** Mercancía después del descuento (= summary.total) */
  merchandise: number;
  shipping: number;
  /** Envío elegido (exprés solo si se ofrece; si no, estándar) */
  shippingMethod: ShippingMethod;
  /** Envío por confirmar (no incluido en el total) */
  shippingPending: boolean;
  /** Total a cobrar de contado */
  total: number;
  totalPairs: number;
  /** Claves o paquetes del carrito que ya no se venden (el pedido no debe crearse) */
  unavailable: string[];
}

/**
 * Cotiza el pedido con las mismas funciones del carrito (summarizeCart,
 * appliedDiscount): el monto que ve el cliente en el carrito es el que se cobra.
 */
export function quoteOrder(
  cart: CartInput,
  ctx: CartContext,
  shipping: ShippingSettings,
  method: ShippingMethod = "estandar"
): OrderQuote {
  const unavailable = [
    ...Object.keys(cart.qty).filter((code) => !ctx.models.has(code)),
    ...Object.keys(cart.pkgs).filter((key) => !ctx.variants.has(key)),
  ];
  // Un tamaño que ya no es de ningún paquete (borrado en el panel) se cobra como pedido libre
  const pack = cart.pack && ctx.packSizes.has(cart.pack) ? cart.pack : 0;
  const summary = summarizeCart({ ...cart, pack }, ctx.models, ctx.variants, ctx.packDiscount, ctx.tiers);
  const merchandise = summary.total;
  const shippingMethod: ShippingMethod = method === "express" && expressAvailable(shipping) ? "express" : "estandar";
  const ship = shippingCost(merchandise, shipping, shippingMethod);
  return {
    summary,
    pack,
    discountAmount: Math.max(0, summary.customSubtotal - summary.customTotal),
    merchandise,
    shipping: ship,
    shippingMethod,
    shippingPending: isShippingPending(merchandise, shipping, shippingMethod),
    total: Math.round((merchandise + ship) * 100) / 100,
    totalPairs: summary.customPairs + summary.packagePairs,
    unavailable,
  };
}

/**
 * La cotización con el envío de Envia (modo envia): reemplaza el envío fijo
 * por el precio cotizado. La usan la página de pago (con el precio que mandó
 * /api/shipping/quote) y /api/pedidos (con el precio del quoteToken), así
 * que el total coincide.
 */
export function withShippingPrice(quote: OrderQuote, price: number, method: ShippingMethod): OrderQuote {
  const ship = Number.isFinite(price) && price > 0 ? Math.round(price * 100) / 100 : 0;
  return {
    ...quote,
    shipping: ship,
    shippingMethod: method === "express" ? "express" : "estandar",
    shippingPending: false,
    total: Math.round((quote.merchandise + ship) * 100) / 100,
  };
}

/** Línea del pedido tal como se guarda en order_items (sin order_id). */
export interface OrderLineRow {
  line_kind: "modelo" | "paquete" | "descuento" | "financiamiento";
  product_id: null;
  product_name: string;
  product_slug: null;
  product_sku: string | null;
  product_image: string | null;
  model_code: string | null;
  package_pairs: number | null;
  quantity: number;
  unit_price: number;
  unit_price_charged: number;
  size: null;
  material: string | null;
  subtotal: number;
}

/**
 * Líneas del pedido: paquetes (con caja), modelos del personalizado a precio de
 * lista y una línea negativa con el descuento por pares. La suma de las líneas
 * es exactamente la mercancía cotizada (summary.total).
 * Los nombres van en español: el admin y los correos internos los leen así.
 */
export function buildOrderLines(quote: OrderQuote, ctx: CartContext, pack: number): OrderLineRow[] {
  const rows: OrderLineRow[] = [];
  for (const l of quote.summary.packageLines) {
    const data = ctx.packageData.get(l.key);
    rows.push({
      line_kind: "paquete",
      product_id: null,
      product_name: `Paquete de ${l.pairs} pares${data?.list ? ` (${data.list})` : ""}${data?.withBox === false ? "" : " con caja"}`,
      product_slug: null,
      product_sku: `PAQ-${l.pairs}`,
      product_image: data?.photo ?? null,
      model_code: null,
      package_pairs: l.pairs,
      quantity: l.count,
      unit_price: l.price,
      unit_price_charged: l.price,
      size: null,
      material: "Oro 10K",
      subtotal: l.subtotal,
    });
  }
  for (const l of quote.summary.modelLines) {
    const data = ctx.modelData.get(l.code);
    const price = l.price ?? 0;
    rows.push({
      line_kind: "modelo",
      product_id: null,
      product_name: `${l.code} · ${data?.nameEs ?? l.name}`,
      product_slug: null,
      product_sku: l.code,
      product_image: data?.photo ?? null,
      model_code: l.code,
      package_pairs: null,
      quantity: l.pairs,
      unit_price: price,
      unit_price_charged: price,
      size: null,
      material: "Oro 10K",
      subtotal: price * l.pairs,
    });
  }
  if (quote.discountAmount > 0) {
    const label = pack && quote.summary.customPairs === pack
      ? `Descuento paquete personalizado de ${pack} pares (${quote.summary.discount} %)`
      : `Descuento por pares (${quote.summary.discount} %)`;
    rows.push({
      line_kind: "descuento",
      product_id: null,
      product_name: label,
      product_slug: null,
      product_sku: null,
      product_image: null,
      model_code: null,
      package_pairs: null,
      quantity: 1,
      unit_price: -quote.discountAmount,
      unit_price_charged: -quote.discountAmount,
      size: null,
      material: null,
      subtotal: -quote.discountAmount,
    });
  }
  return rows;
}
