// Cotización de envío con Envia para el checkout — SOLO servidor.
// Elige las dos opciones que ve el cliente (Estándar y Exprés), aplica el
// margen y el envío gratis, y firma un quoteToken (HMAC) para que el navegador
// no pueda cambiar el precio: /api/pedidos solo acepta el precio del token.
import { createHmac, timingSafeEqual } from "crypto";
import type { EnviaRate } from "./envia";
import type { ShippingConfig } from "./settings";

if (typeof window !== "undefined") {
  throw new Error("lib/shipping/quote solo puede usarse en el servidor");
}

export type QuoteMethod = "estandar" | "express";

/** Vigencia del quoteToken: 30 minutos. */
export const QUOTE_TTL_SECONDS = 30 * 60;

/**
 * ¿Servicio exprés (día siguiente)? Se decide por el NOMBRE del servicio: en
 * la prueba real (GDL → CDMX/MTY) varios terrestres («ground» de DHL y
 * Paquetexpress) traen dateDifference 1 y algunos exprés de DHL traen días
 * absurdos (20+), así que los días no sirven para clasificar.
 */
export function isExpressRate(rate: Pick<EnviaRate, "service">): boolean {
  return /express|next_?day|nextday|saver|priority|overnight|same_?day/i.test(rate.service);
}

/** Tarifas que la tienda acepta: paqueterías habilitadas y sin sucursal (salvo que se permita). */
export function eligibleRates(rates: EnviaRate[], config: Pick<ShippingConfig, "carriers" | "allowBranch">): EnviaRate[] {
  const allowed = new Set(config.carriers.map((c) => c.toLowerCase()));
  return rates
    .filter((r) => allowed.has(r.carrier.toLowerCase()) && (config.allowBranch || !r.branch) && r.totalPrice > 0)
    .sort((a, b) => a.totalPrice - b.totalPrice);
}

/**
 * Estándar: la más barata entre los servicios terrestres (si no hay, la más
 * barata de todas). Exprés: la más barata con entrega día siguiente/exprés,
 * distinta de la estándar.
 */
export function pickOptions(
  rates: EnviaRate[],
  config: Pick<ShippingConfig, "carriers" | "allowBranch">
): { estandar: EnviaRate | null; express: EnviaRate | null } {
  const ok = eligibleRates(rates, config);
  const ground = ok.filter((r) => !isExpressRate(r));
  const fast = ok.filter((r) => isExpressRate(r));
  const estandar = ground[0] ?? ok[0] ?? null;
  const express = fast.find((r) => r !== estandar) ?? null;
  return { estandar, express };
}

/**
 * Con seguro pedido, solo las tarifas que lo incluyen: algunos servicios (p. ej.
 * DHL 10:30) lo ignoran y saldrían más baratos sin cubrir la mercancía.
 */
export function insuredRates(rates: EnviaRate[]): EnviaRate[] {
  return rates.filter((r) => r.insuranceCost > 0);
}

/** Precio al cliente: tarifa + margen (% y fijo), redondeado hacia arriba al peso. */
export function chargedPrice(cost: number, config: Pick<ShippingConfig, "marginFixed" | "marginPercent">): number {
  if (!(cost > 0)) return 0;
  const withMargin = cost * (1 + (config.marginPercent || 0) / 100) + (config.marginFixed || 0);
  return Math.ceil(Math.round(withMargin * 100) / 100);
}

/** ¿Aplica el envío gratis? (solo el estándar, igual que en modo fijo) */
export function freeShippingApplies(merchandise: number, freeFrom: number | null | undefined): boolean {
  return freeFrom != null && freeFrom > 0 && merchandise >= freeFrom;
}

// ---------------------------------------------------------------------------
// quoteToken
// ---------------------------------------------------------------------------

export interface QuoteTokenPayload {
  v: 1;
  /** CP destino */
  z: string;
  m: QuoteMethod;
  /** Paquetería y servicio de Envia */
  c: string;
  s: string;
  /** Costo cotizado por Envia (MXN) */
  k: number;
  /** Precio cobrado al cliente (MXN) */
  p: number;
  /** Parte del precio que es el seguro (MXN); falta si no lleva */
  i?: number;
  /** Peso del paquete (kg) */
  w: number;
  /** Envío gratis: mercancía mínima con la que se dio (0 = no aplica) */
  f: number;
  /** Días estimados */
  d: number | null;
  /** Vence (segundos Unix) */
  x: number;
}

/** Secreto del token: SHIPPING_QUOTE_SECRET o derivado del service role con etiqueta. */
export function quoteSecret(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const own = env.SHIPPING_QUOTE_SECRET?.trim();
  if (own && own.length >= 16) return Buffer.from(own, "utf8");
  const sr = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!sr) return null;
  return createHmac("sha256", sr).update("oro-nacional:shipping-quote:v1").digest();
}

const sign = (payload: string, key: Buffer) => createHmac("sha256", key).update(payload).digest("base64url");

export function signQuoteToken(payload: Omit<QuoteTokenPayload, "v" | "x">, key: Buffer, now = Date.now()): string {
  const full: QuoteTokenPayload = { v: 1, ...payload, x: Math.floor(now / 1000) + QUOTE_TTL_SECONDS };
  const body = Buffer.from(JSON.stringify(full)).toString("base64url");
  return `${body}.${sign(body, key)}`;
}

export type QuoteTokenCheck =
  | { ok: true; payload: QuoteTokenPayload }
  | { ok: false; reason: "invalid" | "expired" | "zip" | "method" | "weight" | "free" };

/**
 * Verifica el token: firma, vencimiento, CP, método, peso del pedido y, si el
 * envío era gratis, que la mercancía siga llegando al mínimo.
 */
export function verifyQuoteToken(
  token: unknown,
  key: Buffer,
  expect: { zip: string; method: QuoteMethod; weight: number; merchandise: number },
  now = Date.now()
): QuoteTokenCheck {
  if (typeof token !== "string" || token.length > 1200) return { ok: false, reason: "invalid" };
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return { ok: false, reason: "invalid" };
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(body, key));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "invalid" };
  let p: QuoteTokenPayload;
  try {
    p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (!p || p.v !== 1 || typeof p.p !== "number" || typeof p.x !== "number") return { ok: false, reason: "invalid" };
  if (p.x * 1000 < now) return { ok: false, reason: "expired" };
  if (p.z !== expect.zip) return { ok: false, reason: "zip" };
  if (p.m !== expect.method) return { ok: false, reason: "method" };
  if (Math.abs(p.w - expect.weight) > 0.001) return { ok: false, reason: "weight" };
  if (p.f > 0 && expect.merchandise < p.f) return { ok: false, reason: "free" };
  return { ok: true, payload: p };
}
