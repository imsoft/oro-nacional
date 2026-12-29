// Cliente de la API de Envia.com — SOLO servidor.
//
// - Shipping API (cotizar, generar, cancelar, recolección, rastreo):
//   https://api.envia.com (producción) o https://api-test.envia.com (pruebas).
// - Management API (webhooks): https://queries.envia.com o queries.test.envia.com.
// - Geocodes (sin token): https://geocodes.envia.com/zipcode/MX/{cp}.
//
// Token: ENVIA_API_TOKEN. Ambiente: ENVIA_ENV = "production" (por omisión) o "test".
// OJO: Envia responde errores con HTTP 200 y "meta": "error"; aquí se revisa
// siempre `meta`, además de 401/402/5xx. Los montos pueden venir como texto:
// se normalizan a número.
//
// Sin imports de Next: se prueba con fetch simulado en scripts/test-envia.mjs.
import { createHmac, timingSafeEqual } from "crypto";
import type { ShippingOrigin } from "./settings";

if (typeof window !== "undefined") {
  throw new Error("lib/shipping/envia solo puede usarse en el servidor");
}

export type EnviaErrorCode =
  | "not_configured"
  | "auth"
  | "no_balance"
  | "api"
  | "network"
  | "timeout"
  | "invalid_response";

export class EnviaError extends Error {
  code: EnviaErrorCode;
  status: number | null;
  constructor(code: EnviaErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = "EnviaError";
    this.code = code;
    this.status = status;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface EnviaClientOptions {
  token?: string | null;
  env?: "production" | "test";
  fetch?: FetchLike;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 8000;

function resolveOptions(opts: EnviaClientOptions = {}) {
  const token = (opts.token ?? process.env.ENVIA_API_TOKEN ?? "").trim();
  const env = opts.env ?? (process.env.ENVIA_ENV?.trim().toLowerCase() === "test" ? "test" : "production");
  return {
    token,
    env,
    shipUrl: env === "test" ? "https://api-test.envia.com" : "https://api.envia.com",
    queriesUrl: env === "test" ? "https://queries.test.envia.com" : "https://queries.envia.com",
    fetch: opts.fetch ?? (globalThis.fetch as FetchLike),
    timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
}

/** ¿Hay token de Envia en el servidor? */
export function isEnviaConfigured(opts: EnviaClientOptions = {}): boolean {
  return !!resolveOptions(opts).token;
}

/** Ambiente de Envia en uso. */
export function enviaEnv(opts: EnviaClientOptions = {}): "production" | "test" {
  return resolveOptions(opts).env;
}

/** Monto de Envia (número o texto "123.45") a número; null si no es válido. */
export function toAmount(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

const errorMessage = (json: unknown): string => {
  const j = json as { error?: { message?: string; description?: string } | string; message?: string } | null;
  if (!j) return "Respuesta vacía de Envia";
  if (typeof j.error === "string") return j.error;
  return j.error?.message || j.error?.description || j.message || "Error de Envia";
};

/** Petición a Envia con timeout y revisión de `meta: "error"`. */
async function request<T>(
  url: string,
  init: { method: "GET" | "POST"; body?: unknown; auth?: boolean },
  opts: ReturnType<typeof resolveOptions>
): Promise<T> {
  if (init.auth !== false && !opts.token) {
    throw new EnviaError("not_configured", "Falta ENVIA_API_TOKEN en el servidor");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  let res: Response;
  try {
    res = await opts.fetch(url, {
      method: init.method,
      headers: {
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init.auth !== false ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (error) {
    if ((error as { name?: string })?.name === "AbortError") {
      throw new EnviaError("timeout", "Envia tardó demasiado en responder");
    }
    throw new EnviaError("network", "No se pudo conectar con Envia");
  } finally {
    clearTimeout(timer);
  }

  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.status === 401 || res.status === 403) {
    throw new EnviaError("auth", "Envia rechazó el token (revisa ENVIA_API_TOKEN y ENVIA_ENV)", res.status);
  }
  if (res.status === 402) {
    throw new EnviaError("no_balance", "Saldo insuficiente en Envia: recarga saldo para generar guías", 402);
  }
  if (!res.ok) {
    throw new EnviaError("api", `Envia respondió ${res.status}: ${errorMessage(json)}`, res.status);
  }
  if (!json) throw new EnviaError("invalid_response", "Respuesta no válida de Envia", res.status);
  if (json.meta === "error") {
    const msg = errorMessage(json);
    // Sin saldo también puede llegar con 200 + meta error
    if (/saldo|balance|insufficient|fondos/i.test(msg)) throw new EnviaError("no_balance", msg, res.status);
    throw new EnviaError("api", msg, res.status);
  }
  return json as T;
}

// ---------------------------------------------------------------------------
// Direcciones y paquetes
// ---------------------------------------------------------------------------

export interface EnviaAddress {
  name: string;
  phone: string;
  street: string;
  number: string;
  /** Colonia */
  district: string;
  city: string;
  /** Código de 2 letras */
  state: string;
  postalCode: string;
  email?: string;
  reference?: string;
}

export interface EnviaPackageInput {
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  /** Valor aproximado de la mercancía (MXN) */
  declaredValue: number;
  /** Monto a asegurar con envia_insurance (MXN); null/0 = sin seguro */
  insuredAmount?: number | null;
  content?: string;
}

export const originToAddress = (o: ShippingOrigin): EnviaAddress => ({ ...o });

const toEnviaAddress = (a: EnviaAddress) => ({
  name: a.name.slice(0, 80),
  phone: a.phone.replace(/\D/g, "").slice(-10),
  street: a.street.slice(0, 120),
  number: a.number || "S/N",
  district: a.district.slice(0, 80),
  city: a.city.slice(0, 80),
  state: a.state,
  country: "MX",
  postalCode: a.postalCode,
  ...(a.email ? { email: a.email } : {}),
  ...(a.reference ? { reference: a.reference.slice(0, 100) } : {}),
});

const toEnviaPackage = (p: EnviaPackageInput) => ({
  content: p.content || "Joyería",
  amount: 1,
  type: "box",
  weight: Math.max(0.05, Math.round(p.weightKg * 100) / 100),
  weightUnit: "KG",
  lengthUnit: "CM",
  dimensions: {
    length: Math.max(1, Math.round(p.lengthCm)),
    width: Math.max(1, Math.round(p.widthCm)),
    height: Math.max(1, Math.round(p.heightCm)),
  },
  declaredValue: Math.max(0, Math.round(p.declaredValue)),
  ...(p.insuredAmount && p.insuredAmount > 0
    ? { additionalServices: [{ service: "envia_insurance", data: { amount: p.insuredAmount.toFixed(2) } }] }
    : {}),
});

// ---------------------------------------------------------------------------
// Cotizar
// ---------------------------------------------------------------------------

export interface EnviaRate {
  carrier: string;
  carrierName: string;
  service: string;
  serviceName: string;
  /** Precio total de Envia (MXN, con IVA) */
  totalPrice: number;
  /** Parte de totalPrice que es el seguro (MXN, con IVA). 0 = sin seguro o el servicio no lo ofrece */
  insuranceCost: number;
  currency: string;
  deliveryEstimate: string | null;
  /** Días estimados (dateDifference) */
  days: number | null;
  deliveryDate: string | null;
  /** Entrega o recolección en sucursal (_od / _do o dropOff ≠ 0) */
  branch: boolean;
}

export interface RateInput {
  origin: EnviaAddress;
  destination: EnviaAddress;
  pkg: EnviaPackageInput;
}

/** ¿Servicio en sucursal (ocurre)? Sufijo _od / _do. */
export function isBranchService(service: string): boolean {
  return /(_od|_do)$/i.test(service);
}

/**
 * Seguro con IVA. Envia lo manda sin IVA en additionalServices (1 % del valor;
 * es el único servicio adicional que pedimos) y el IVA junto en taxes.
 */
function insuranceWithTax(r: Record<string, unknown>, total: number): number {
  const net = toAmount(r.additionalServices) ?? 0;
  const tax = toAmount(r.taxes) ?? 0;
  if (!(net > 0) || !(total > tax)) return 0;
  return Math.round(net * (total / (total - tax)) * 100) / 100;
}

function parseRates(json: Record<string, unknown>, carrier: string): EnviaRate[] {
  const data = Array.isArray(json.data) ? (json.data as Record<string, unknown>[]) : [];
  const out: EnviaRate[] = [];
  for (const r of data) {
    const service = typeof r.service === "string" ? r.service : "";
    const price = toAmount(r.totalPrice);
    if (!service || price == null || price <= 0) continue;
    const date = (r.deliveryDate ?? null) as { date?: string; dateDifference?: number | string } | null;
    const days = date && date.dateDifference != null ? Number(date.dateDifference) : null;
    out.push({
      carrier: typeof r.carrier === "string" ? r.carrier : carrier,
      carrierName: typeof r.carrierDescription === "string" ? r.carrierDescription : carrier,
      service,
      serviceName: typeof r.serviceDescription === "string" ? r.serviceDescription : service,
      totalPrice: price,
      insuranceCost: insuranceWithTax(r, price),
      currency: typeof r.currency === "string" ? r.currency : "MXN",
      deliveryEstimate: typeof r.deliveryEstimate === "string" ? r.deliveryEstimate : null,
      days: days != null && Number.isFinite(days) ? days : null,
      deliveryDate: date && typeof date.date === "string" ? date.date : null,
      branch: isBranchService(service) || (r.dropOff != null && Number(r.dropOff) !== 0),
    });
  }
  return out;
}

const rateBody = (input: RateInput, carrier: string) => ({
  origin: toEnviaAddress(input.origin),
  destination: toEnviaAddress(input.destination),
  packages: [toEnviaPackage(input.pkg)],
  shipment: { type: 1, carrier: carrier.toLowerCase() },
  settings: { currency: "MXN" },
});

/** Cotiza con UNA paquetería (así lo pide Envia). */
export async function rateCarrier(input: RateInput, carrier: string, opts: EnviaClientOptions = {}): Promise<EnviaRate[]> {
  const o = resolveOptions(opts);
  const json = await request<Record<string, unknown>>(`${o.shipUrl}/ship/rate/`, { method: "POST", body: rateBody(input, carrier) }, o);
  return parseRates(json, carrier);
}

/** Cotiza con varias paqueterías en paralelo; las que fallan se reportan aparte. */
export async function rateAll(
  input: RateInput,
  carriers: string[],
  opts: EnviaClientOptions = {}
): Promise<{ rates: EnviaRate[]; errors: { carrier: string; code: EnviaErrorCode | "unknown"; message: string }[] }> {
  const results = await Promise.allSettled(carriers.map((c) => rateCarrier(input, c, opts)));
  const rates: EnviaRate[] = [];
  const errors: { carrier: string; code: EnviaErrorCode | "unknown"; message: string }[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") rates.push(...r.value);
    else
      errors.push({
        carrier: carriers[i],
        code: r.reason instanceof EnviaError ? r.reason.code : "unknown",
        message: r.reason instanceof Error ? r.reason.message : "Error",
      });
  });
  rates.sort((a, b) => a.totalPrice - b.totalPrice);
  return { rates, errors };
}

// ---------------------------------------------------------------------------
// Guías, cancelación, recolección y rastreo
// ---------------------------------------------------------------------------

export interface EnviaLabel {
  carrier: string;
  service: string;
  trackingNumber: string;
  labelUrl: string | null;
  trackUrl: string | null;
  shipmentId: string | null;
  totalPrice: number | null;
  currency: string;
  currentBalance: number | null;
  additionalFiles: string[];
}

/** Genera la guía. COBRA del saldo prepagado de Envia. */
export async function generateLabel(
  input: RateInput & { carrier: string; service: string },
  opts: EnviaClientOptions = {}
): Promise<EnviaLabel> {
  const o = resolveOptions({ timeoutMs: 20000, ...opts });
  if (!input.origin.number || !input.destination.number) {
    throw new EnviaError("api", "Falta el número exterior en el origen o el destino");
  }
  const body = {
    ...rateBody(input, input.carrier),
    shipment: { type: 1, carrier: input.carrier.toLowerCase(), service: input.service },
    settings: { printFormat: "PDF", printSize: "STOCK_4X6", currency: "MXN" },
  };
  const json = await request<{ data?: Record<string, unknown>[] }>(`${o.shipUrl}/ship/generate/`, { method: "POST", body }, o);
  const d = Array.isArray(json.data) ? json.data[0] : null;
  const tracking = d && typeof d.trackingNumber === "string" ? d.trackingNumber : d?.trackingNumber != null ? String(d.trackingNumber) : "";
  if (!d || !tracking) throw new EnviaError("invalid_response", "Envia no devolvió número de guía");
  return {
    carrier: typeof d.carrier === "string" ? d.carrier : input.carrier,
    service: typeof d.service === "string" ? d.service : input.service,
    trackingNumber: tracking,
    labelUrl: typeof d.label === "string" ? d.label : null,
    trackUrl: typeof d.trackUrl === "string" ? d.trackUrl : null,
    shipmentId: d.shipmentId != null ? String(d.shipmentId) : null,
    totalPrice: toAmount(d.totalPrice),
    currency: typeof d.currency === "string" ? d.currency : "MXN",
    currentBalance: toAmount(d.currentBalance),
    additionalFiles: Array.isArray(d.additionalFiles) ? d.additionalFiles.filter((f): f is string => typeof f === "string") : [],
  };
}

/** Cancela una guía; Envia regresa el saldo si la paquetería lo permite. */
export async function cancelLabel(
  carrier: string,
  trackingNumber: string,
  opts: EnviaClientOptions = {}
): Promise<{ refundedAmount: number | null; balanceReturned: boolean }> {
  const o = resolveOptions(opts);
  const json = await request<{ data?: Record<string, unknown> | Record<string, unknown>[] }>(
    `${o.shipUrl}/ship/cancel/`,
    { method: "POST", body: { carrier: carrier.toLowerCase(), trackingNumber } },
    o
  );
  const d = (Array.isArray(json.data) ? json.data[0] : json.data) ?? {};
  return {
    refundedAmount: toAmount(d.refundedAmount),
    balanceReturned: d.balanceReturned === true || d.balanceReturned === 1 || d.balanceReturned === "true",
  };
}

export interface PickupInput {
  origin: EnviaAddress;
  carrier: string;
  /** YYYY-MM-DD */
  date: string;
  timeFrom: string;
  timeTo: string;
  totalWeightKg: number;
  totalPackages: number;
  trackingNumbers: string[];
}

/** Programa la recolección. */
export async function schedulePickup(
  input: PickupInput,
  opts: EnviaClientOptions = {}
): Promise<{ confirmation: string | null; status: string | null }> {
  const o = resolveOptions(opts);
  // Envia pide la hora como entero (9, 18)
  const hour = (t: string) => Number(t.split(":")[0]);
  const body = {
    origin: toEnviaAddress(input.origin),
    shipment: {
      type: 1,
      carrier: input.carrier.toLowerCase(),
      pickup: {
        date: input.date,
        timeFrom: hour(input.timeFrom),
        timeTo: hour(input.timeTo),
        totalWeight: Math.max(0.05, Math.round(input.totalWeightKg * 100) / 100),
        weightUnit: "KG",
        totalPackages: Math.max(1, input.totalPackages),
        trackingNumbers: input.trackingNumbers,
      },
    },
    settings: { currency: "MXN" },
  };
  const json = await request<{ data?: Record<string, unknown> | Record<string, unknown>[] }>(
    `${o.shipUrl}/ship/pickup/`,
    { method: "POST", body },
    o
  );
  const d = (Array.isArray(json.data) ? json.data[0] : json.data) ?? {};
  // La referencia documenta pickupNumber; el flujo general, confirmation
  const conf = d.confirmation ?? d.pickupNumber;
  return {
    confirmation: conf != null && conf !== "" ? String(conf) : null,
    status: typeof d.status === "string" ? d.status : null,
  };
}

export interface TrackingEvent {
  date: string | null;
  event: string;
  description: string | null;
  location: string | null;
}

export interface TrackingInfo {
  trackingNumber: string;
  status: string | null;
  trackUrl: string | null;
  deliveredAt: string | null;
  estimatedDelivery: string | null;
  events: TrackingEvent[];
}

/** Rastreo de una o varias guías. */
export async function trackShipments(trackingNumbers: string[], opts: EnviaClientOptions = {}): Promise<TrackingInfo[]> {
  const o = resolveOptions(opts);
  const json = await request<{ data?: Record<string, unknown>[] }>(
    `${o.shipUrl}/ship/generaltrack/`,
    { method: "POST", body: { trackingNumbers } },
    o
  );
  const data = Array.isArray(json.data) ? json.data : [];
  return data.map((d) => ({
    trackingNumber: d.trackingNumber != null ? String(d.trackingNumber) : "",
    status: typeof d.status === "string" ? d.status : null,
    trackUrl: typeof d.trackUrl === "string" ? d.trackUrl : null,
    deliveredAt: typeof d.deliveredAt === "string" ? d.deliveredAt : null,
    estimatedDelivery: typeof d.estimatedDelivery === "string" ? d.estimatedDelivery : null,
    events: (Array.isArray(d.eventHistory) ? (d.eventHistory as Record<string, unknown>[]) : []).map((e) => ({
      date: typeof e.date === "string" ? e.date : null,
      event: typeof e.event === "string" ? e.event : "",
      description: typeof e.description === "string" && e.description ? e.description : null,
      location: typeof e.location === "string" && e.location ? e.location : null,
    })),
  }));
}

/** ¿El estado de Envia significa entregado? */
export function isDeliveredStatus(status: string | null | undefined): boolean {
  return typeof status === "string" && status.trim().toLowerCase() === "delivered";
}

// ---------------------------------------------------------------------------
// Códigos postales (geocodes, sin token)
// ---------------------------------------------------------------------------

export interface ZipInfo {
  postalCode: string;
  state: string;
  stateName: string;
  city: string;
  suburbs: string[];
}

/** Valida un CP de México y da estado, ciudad y colonias. null si no existe. */
export async function lookupZip(zip: string, opts: EnviaClientOptions = {}): Promise<ZipInfo | null> {
  if (!/^\d{5}$/.test(zip)) return null;
  const o = resolveOptions({ timeoutMs: 5000, ...opts });
  const json = await request<unknown>(`https://geocodes.envia.com/zipcode/MX/${zip}`, { method: "GET", auth: false }, o);
  const first = Array.isArray(json) ? (json[0] as Record<string, unknown> | undefined) : undefined;
  if (!first) return null;
  const state = (first.state ?? {}) as { name?: string; code?: { "2digit"?: string } };
  const code = state.code?.["2digit"];
  if (!code) return null;
  return {
    postalCode: zip,
    state: code === "DF" ? "CX" : code,
    stateName: state.name ?? "",
    city: typeof first.locality === "string" ? first.locality : "",
    suburbs: Array.isArray(first.suburbs) ? first.suburbs.filter((s): s is string => typeof s === "string") : [],
  };
}

// ---------------------------------------------------------------------------
// Webhooks (Management API)
// ---------------------------------------------------------------------------

/** Tipo de webhook que se registra: tracking.simple (v2, firmado). */
export const ENVIA_WEBHOOK_TYPE_ID = 3;

export interface EnviaWebhook {
  id: string;
  typeId: number | null;
  url: string;
  active: boolean;
  /** Secreto de firma. NUNCA se manda al navegador ni a los logs. */
  authToken: string | null;
}

export async function listWebhooks(opts: EnviaClientOptions = {}): Promise<EnviaWebhook[]> {
  const o = resolveOptions(opts);
  const json = await request<{ data?: Record<string, unknown>[] }>(`${o.queriesUrl}/webhooks`, { method: "GET" }, o);
  return (Array.isArray(json.data) ? json.data : []).map((w) => ({
    id: String(w.id ?? ""),
    typeId: w.type_id != null ? Number(w.type_id) : w.type != null && Number.isFinite(Number(w.type)) ? Number(w.type) : null,
    url: typeof w.url === "string" ? w.url : "",
    active: w.active === 1 || w.active === true || w.active === "1",
    authToken: typeof w.auth_token === "string" ? w.auth_token : null,
  }));
}

/** Registra el webhook de rastreo. Crea configuración real en Envia. */
export async function createWebhook(url: string, typeId = ENVIA_WEBHOOK_TYPE_ID, opts: EnviaClientOptions = {}): Promise<{ id: string | null }> {
  const o = resolveOptions(opts);
  const json = await request<{ data?: Record<string, unknown> }>(
    `${o.queriesUrl}/webhooks`,
    { method: "POST", body: { type_id: typeId, url, active: 1 } },
    o
  );
  return { id: json.data?.id != null ? String(json.data.id) : null };
}

/** Ventana para aceptar el timestamp del webhook (Envia reintenta ~4 min). */
export const WEBHOOK_TOLERANCE_MS = 10 * 60 * 1000;

export type WebhookVerification = { ok: true } | { ok: false; reason: "missing" | "stale" | "signature" };

/**
 * Verifica la firma de un webhook de Envia:
 * X-Webhook-Signature = "v1=" + hex(HMAC-SHA256(secreto, `${timestamp}.${event}.${cuerpo}`)).
 * El timestamp viene en milisegundos (se aceptan segundos por si acaso).
 */
export function verifyWebhookSignature(params: {
  secret: string;
  timestamp: string | null;
  event: string | null;
  signature: string | null;
  rawBody: string;
  now?: number;
}): WebhookVerification {
  const { secret, timestamp, event, signature, rawBody } = params;
  if (!secret || !timestamp || !event || !signature) return { ok: false, reason: "missing" };
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return { ok: false, reason: "stale" };
  const tsMs = tsNum < 1e12 ? tsNum * 1000 : tsNum;
  const now = params.now ?? Date.now();
  if (Math.abs(now - tsMs) > WEBHOOK_TOLERANCE_MS) return { ok: false, reason: "stale" };
  const given = signature.trim().startsWith("v1=") ? signature.trim().slice(3).toLowerCase() : "";
  const expected = createHmac("sha256", secret).update(`${timestamp}.${event}.${rawBody}`).digest("hex");
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "signature" };
  return { ok: true };
}
