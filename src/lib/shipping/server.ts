// Envíos con Envia.com del lado del servidor — SOLO servidor.
// Lee la configuración (shipping_settings, migración 074), cotiza para el
// checkout y verifica el quoteToken al crear el pedido. Si falta la 074, el
// modo es siempre «fijo» y todo funciona como antes.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  EnviaError,
  isEnviaConfigured,
  lookupZip,
  rateAll,
  type EnviaClientOptions,
  type EnviaRate,
  type ZipInfo,
} from "./envia";
import {
  chargedPrice,
  freeShippingApplies,
  insuredRates,
  pickOptions,
  quoteSecret,
  signQuoteToken,
  verifyQuoteToken,
  type QuoteMethod,
  type QuoteTokenPayload,
} from "./quote";
import { configFromRow, originComplete, packageWeight, type ShippingConfig } from "./settings";

if (typeof window !== "undefined") {
  throw new Error("lib/shipping/server solo puede usarse en el servidor");
}

/** Código de Postgres/PostgREST de «la tabla no existe». */
const missingTable = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? ""));

export const MISSING_074 =
  "Falta correr la migración 074 (envíos con Envia) en el SQL Editor de Supabase. Mientras tanto el envío sigue con la tarifa fija.";

export const MISSING_077 =
  "Falta correr la migración 077 (envío por zonas) en el SQL Editor de Supabase. Mientras tanto el cobro del envío sigue como está.";

export interface ShippingConfigState {
  has074: boolean;
  /** ¿Existe la columna zones? (tarifas por zona) */
  has077: boolean;
  config: ShippingConfig;
  webhookRegisteredAt: string | null;
  webhookUrl: string | null;
}

/** Configuración de envíos (con valores por omisión si falta la 074 o la fila). */
export async function getShippingConfig(admin: SupabaseClient): Promise<ShippingConfigState> {
  const { data, error } = await admin.from("shipping_settings").select("*").eq("id", true).maybeSingle();
  if (error) {
    if (!missingTable(error)) console.error("[Envíos] Configuración:", error.message);
    return { has074: false, has077: false, config: configFromRow(null), webhookRegisteredAt: null, webhookUrl: null };
  }
  const row = (data ?? null) as Record<string, unknown> | null;
  return {
    has074: true,
    has077: !!row && "zones" in row,
    config: configFromRow(row),
    webhookRegisteredAt: typeof row?.webhook_registered_at === "string" ? row.webhook_registered_at : null,
    webhookUrl: typeof row?.webhook_url === "string" ? row.webhook_url : null,
  };
}

/** Modo de cobro vigente: «envia» solo con la 074, el modo elegido y el token en el servidor. */
export async function getShippingMode(admin: SupabaseClient | null): Promise<"fijo" | "envia"> {
  if (!admin) return "fijo";
  const { config } = await getShippingConfig(admin);
  return config.mode === "envia" && isEnviaConfigured() ? "envia" : "fijo";
}

/** Secreto del webhook: ENVIA_WEBHOOK_SECRET o el guardado en admin_private_settings. */
export async function getWebhookSecret(admin: SupabaseClient | null): Promise<string | null> {
  const env = process.env.ENVIA_WEBHOOK_SECRET?.trim();
  if (env) return env;
  if (!admin) return null;
  const { data, error } = await admin
    .from("admin_private_settings")
    .select("envia_webhook_secret")
    .eq("id", true)
    .maybeSingle();
  if (error) return null;
  const s = (data as { envia_webhook_secret?: string | null } | null)?.envia_webhook_secret;
  return s && s.trim() ? s.trim() : null;
}

// ---------------------------------------------------------------------------
// Cotización del checkout
// ---------------------------------------------------------------------------

export interface CheckoutShippingOption {
  method: QuoteMethod;
  /** Precio al cliente (MXN). 0 = gratis */
  price: number;
  /** Costo que cobra Envia (MXN): solo para el panel, no se manda al cliente */
  cost: number;
  /** Parte de price que es el seguro (MXN); 0 = sin seguro o envío gratis */
  insurance: number;
  free: boolean;
  carrier: string;
  carrierName: string;
  service: string;
  serviceName: string;
  days: number | null;
  deliveryEstimate: string | null;
  token: string;
}

export type CheckoutShippingQuote =
  | { mode: "fijo" }
  | { mode: "envia"; ok: true; options: CheckoutShippingOption[]; zip: ZipInfo }
  | { mode: "envia"; ok: false; reason: "zip" | "unavailable" | "not_configured" };

// Caché corta en memoria por CP + peso: el mismo carrito cotizado varias veces
// (cambiar de opción, volver atrás) no repite 4 llamadas a Envia.
const RATE_CACHE_MS = 10 * 60 * 1000;
const rateCache = new Map<string, { at: number; rates: EnviaRate[] }>();
const zipCache = new Map<string, { at: number; info: ZipInfo | null }>();

export function __resetShippingCaches() {
  rateCache.clear();
  zipCache.clear();
}

async function cachedZip(zip: string, opts: EnviaClientOptions): Promise<ZipInfo | null> {
  const hit = zipCache.get(zip);
  if (hit && Date.now() - hit.at < 24 * 60 * 60 * 1000) return hit.info;
  const info = await lookupZip(zip, opts);
  zipCache.set(zip, { at: Date.now(), info });
  return info;
}

/** Destino «de cotización» a partir del CP (Envia solo usa CP, estado y ciudad para cotizar). */
export function quoteDestination(zip: ZipInfo) {
  return {
    name: "Cliente",
    phone: "3300000000",
    street: "Conocido",
    number: "1",
    district: zip.suburbs[0] ?? "Centro",
    city: zip.city || zip.stateName,
    state: zip.state,
    postalCode: zip.postalCode,
  };
}

/**
 * Cotiza el envío del checkout. Nunca lanza por fallas de Envia: devuelve
 * ok:false y el checkout cae a la tarifa fija.
 */
export async function quoteCheckoutShipping(
  admin: SupabaseClient,
  params: { zip: string; merchandise: number; pieces: number; freeShippingFrom: number | null; /** Con o sin seguro (cotizador); por omisión, lo de Configuración */ insure?: boolean },
  opts: EnviaClientOptions = {}
): Promise<CheckoutShippingQuote> {
  const { config, has074 } = await getShippingConfig(admin);
  if (!has074 || config.mode !== "envia") return { mode: "fijo" };
  const key = quoteSecret();
  if (!isEnviaConfigured(opts) || !key || !originComplete(config.origin)) {
    return { mode: "envia", ok: false, reason: "not_configured" };
  }

  let zip: ZipInfo | null;
  try {
    zip = await cachedZip(params.zip, opts);
  } catch (error) {
    console.warn("[Envíos] Geocodes:", error instanceof Error ? error.message : error);
    // Sin geocodes no se sabe el estado: se cae a la tarifa fija
    return { mode: "envia", ok: false, reason: "unavailable" };
  }
  if (!zip) return { mode: "envia", ok: false, reason: "zip" };

  const weight = packageWeight(config.pkg, params.pieces);
  const insured = (params.insure ?? config.insure) ? Math.round(params.merchandise) : null;
  const cacheKey = [params.zip, weight, insured ?? 0, config.carriers.join(","), config.origin.postalCode].join("|");
  let rates: EnviaRate[];
  const hit = rateCache.get(cacheKey);
  if (hit && Date.now() - hit.at < RATE_CACHE_MS) {
    rates = hit.rates;
  } else {
    const result = await rateAll(
      {
        origin: config.origin,
        destination: quoteDestination(zip),
        pkg: {
          weightKg: weight,
          lengthCm: config.pkg.lengthCm,
          widthCm: config.pkg.widthCm,
          heightCm: config.pkg.heightCm,
          declaredValue: params.merchandise,
          insuredAmount: insured,
        },
      },
      config.carriers,
      opts
    );
    if (result.errors.length > 0) {
      console.warn("[Envíos] Paqueterías sin tarifa:", result.errors.map((e) => `${e.carrier}: ${e.message}`).join("; "));
    }
    rates = result.rates;
    if (rates.length > 0) rateCache.set(cacheKey, { at: Date.now(), rates });
  }

  const picked = pickOptions(insured ? insuredRates(rates) : rates, config);
  if (!picked.estandar) return { mode: "envia", ok: false, reason: "unavailable" };

  const free = freeShippingApplies(params.merchandise, params.freeShippingFrom);
  const options: CheckoutShippingOption[] = [];
  for (const method of ["estandar", "express"] as const) {
    const rate = picked[method];
    if (!rate) continue;
    const isFree = method === "estandar" && free;
    const price = isFree ? 0 : chargedPrice(rate.totalPrice, config);
    const insurance = isFree || !(rate.insuranceCost > 0) ? 0 : price - chargedPrice(rate.totalPrice - rate.insuranceCost, config);
    const payload: Omit<QuoteTokenPayload, "v" | "x"> = {
      z: params.zip,
      m: method,
      c: rate.carrier,
      s: rate.service,
      k: rate.totalPrice,
      p: price,
      ...(insurance > 0 ? { i: insurance } : {}),
      w: weight,
      f: isFree ? (params.freeShippingFrom ?? 0) : 0,
      d: rate.days,
    };
    options.push({
      method,
      price,
      cost: rate.totalPrice,
      insurance,
      free: isFree,
      carrier: rate.carrier,
      carrierName: rate.carrierName,
      service: rate.service,
      serviceName: rate.serviceName,
      days: rate.days,
      deliveryEstimate: rate.deliveryEstimate,
      token: signQuoteToken(payload, key),
    });
  }
  return { mode: "envia", ok: true, options, zip };
}

export type CheckoutShippingResolution =
  | { kind: "fijo" }
  | { kind: "envia"; payload: QuoteTokenPayload }
  | { kind: "changed"; reason: string };

/**
 * Al crear el pedido: en modo envia con quoteToken, lo verifica (firma,
 * vencimiento, CP, método, peso y envío gratis). Sin token (Envia falló en el
 * navegador) se cobra la tarifa fija: nunca se bloquea la venta.
 */
export async function resolveCheckoutShipping(
  admin: SupabaseClient,
  params: { token: unknown; zip: string; method: QuoteMethod; pieces: number; merchandise: number }
): Promise<CheckoutShippingResolution> {
  if (params.token == null || params.token === "") return { kind: "fijo" };
  const { config, has074 } = await getShippingConfig(admin);
  if (!has074 || config.mode !== "envia") return { kind: "fijo" };
  const key = quoteSecret();
  if (!key) return { kind: "fijo" };
  const check = verifyQuoteToken(params.token, key, {
    zip: params.zip,
    method: params.method,
    weight: packageWeight(config.pkg, params.pieces),
    merchandise: params.merchandise,
  });
  if (!check.ok) return { kind: "changed", reason: check.reason };
  return { kind: "envia", payload: check.payload };
}

/** Mensaje para el panel a partir de un error de Envia. */
export function enviaErrorText(error: unknown): string {
  if (error instanceof EnviaError) return error.message;
  return error instanceof Error ? error.message : "Error inesperado con Envia";
}
