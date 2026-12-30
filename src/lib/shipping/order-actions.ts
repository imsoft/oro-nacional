// Guías de Envia desde el panel y rastreo — SOLO servidor.
// Lo usan /api/admin/shipping/orders/[id] (Crear guía, Cancelar guía,
// Programar recolección, Actualizar rastreo) y /api/envia/webhook.
// Separado de las rutas para probarlo con Supabase y Envia simulados
// (scripts/test-envia.mjs). El cambio de estado usa changeOrderStatus, el
// mismo flujo del panel (correo al cliente incluido).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Order } from "@/types/order";
import { changeOrderStatus, type ChangeStatusDeps } from "@/lib/orders/admin-status";
import {
  EnviaError,
  cancelLabel,
  generateLabel,
  isDeliveredStatus,
  lookupZip,
  rateAll,
  schedulePickup,
  trackShipments,
  verifyWebhookSignature,
  type EnviaAddress,
  type EnviaClientOptions,
  type EnviaRate,
  type TrackingEvent,
} from "./envia";
import { eligibleRates, insuredRates, isExpressRate } from "./quote";
import { getShippingConfig, getWebhookSecret, MISSING_074 } from "./server";
import { carrierName, insuresShipments, originComplete, packageWeight, stateCode, type ShippingConfig } from "./settings";

if (typeof window !== "undefined") {
  throw new Error("lib/shipping/order-actions solo puede usarse en el servidor");
}

export interface ShippingDeps {
  status: ChangeStatusDeps;
  envia?: EnviaClientOptions;
  now?: () => number;
}

export type ActionResult<T> = { ok: true; data: T } | { ok: false; httpStatus: number; error: string; code?: string; details?: Record<string, unknown> };

const fail = (httpStatus: number, error: string, code?: string, details?: Record<string, unknown>) =>
  ({ ok: false, httpStatus, error, code, details }) as const;

const enviaFail = (error: unknown) => {
  if (error instanceof EnviaError) {
    const status = error.code === "no_balance" ? 402 : error.code === "not_configured" ? 503 : 502;
    return fail(status, error.message, error.code);
  }
  console.error("[Envíos] Error inesperado:", error);
  return fail(500, "Error inesperado con Envia");
};

const MAX_EVENTS = 60;

export interface PackageForm {
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

/** Calle y número a partir de «Av. Juárez 123 int 4». */
export function splitStreet(raw: string | null | undefined): { street: string; number: string; reference: string } {
  const t = (raw ?? "").replace(/\s+/g, " ").trim();
  const clean = (s: string) => s.replace(/^[\s,]+|[\s,#]+$/g, "").trim();
  // 1. Con marca explícita: «#45», «No. 45», «Núm. 45»
  const marked = /^(.*?)\s*(?:#|\bNo\.?|\bN[úu]m\.?)\s*(\d+[A-Za-z]?(?:-\d+)?)\b(.*)$/i.exec(t);
  if (marked && marked[1].trim()) return { street: clean(marked[1]), number: marked[2], reference: clean(marked[3]) };
  // 2. El primer número suelto que no sea parte del nombre («5 de Mayo») ni un interior
  const tokens = t.split(" ");
  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i].replace(/,$/, "");
    if (!/^\d+[A-Za-z]?(?:-\d+)?$/.test(tok)) continue;
    if (/^de(l)?$/i.test(tokens[i + 1] ?? "")) continue;
    if (/^(int|interior|depto|dpto|departamento|local)\.?$/i.test(tokens[i - 1])) continue;
    return { street: clean(tokens.slice(0, i).join(" ")), number: tok, reference: clean(tokens.slice(i + 1).join(" ")) };
  }
  return { street: t, number: "", reference: "" };
}

async function loadOrder(admin: SupabaseClient, orderId: string): Promise<Order | null> {
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return null;
  const { data, error } = await admin.from("orders").select("*").eq("id", orderId).is("deleted_at", null).maybeSingle();
  if (error) {
    console.error("[Envíos] Pedido:", error.message);
    return null;
  }
  return (data as Order) ?? null;
}

const has074Columns = (order: Order) => "envia_shipment_id" in order;
const hasActiveLabel = (order: Order) => !!order.envia_shipment_id || !!order.envia_label_url;

const piecesOf = (order: Order) =>
  order.total_pairs && order.total_pairs > 0
    ? order.total_pairs
    : (order.items ?? []).reduce((sum, i) => sum + (i.line_kind === "descuento" || i.line_kind === "financiamiento" ? 0 : i.quantity), 0);

/** Paquete propuesto: el guardado en la guía anterior o el de Configuración con el peso por pieza. */
function defaultPackage(order: Order, config: ShippingConfig): PackageForm {
  if (order.envia_package) return order.envia_package;
  return {
    weightKg: packageWeight(config.pkg, piecesOf(order)),
    lengthCm: config.pkg.lengthCm,
    widthCm: config.pkg.widthCm,
    heightCm: config.pkg.heightCm,
  };
}

export interface DestinationForm {
  name: string;
  phone: string;
  email: string;
  street: string;
  number: string;
  district: string;
  city: string;
  state: string;
  postalCode: string;
  reference: string;
}

/** Destino propuesto a partir del pedido (y las colonias del CP). */
function defaultDestination(order: Order, suburbs: string[]): DestinationForm {
  const parts = splitStreet(order.shipping_address);
  const addr = (order.shipping_address ?? "").toLowerCase();
  const district = suburbs.find((s) => addr.includes(s.toLowerCase())) ?? (suburbs.length === 1 ? suburbs[0] : "");
  return {
    name: order.customer_name ?? "",
    phone: (order.customer_phone ?? order.customer_whatsapp ?? "").replace(/\D/g, "").slice(-10),
    email: order.customer_email ?? "",
    street: parts.street,
    number: parts.number,
    district,
    city: order.shipping_city ?? "",
    state: stateCode(order.shipping_state),
    postalCode: (order.shipping_zip_code ?? "").replace(/\D/g, "").slice(0, 5),
    reference: parts.reference,
  };
}

const cleanPkg = (raw: unknown, fallback: PackageForm): PackageForm => {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown, min: number, max: number, d: number) => {
    const x = Number(v);
    return Number.isFinite(x) && x >= min && x <= max ? Math.round(x * 100) / 100 : d;
  };
  return {
    weightKg: n(p.weightKg, 0.05, 70, fallback.weightKg),
    lengthCm: n(p.lengthCm, 1, 200, fallback.lengthCm),
    widthCm: n(p.widthCm, 1, 200, fallback.widthCm),
    heightCm: n(p.heightCm, 1, 200, fallback.heightCm),
  };
};

const cleanDest = (raw: unknown, fallback: DestinationForm): DestinationForm => {
  const d = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const s = (k: keyof DestinationForm, max: number) =>
    typeof d[k] === "string" ? (d[k] as string).replace(/\s+/g, " ").trim().slice(0, max) : fallback[k];
  return {
    name: s("name", 80),
    phone: s("phone", 20).replace(/\D/g, "").slice(-10),
    email: s("email", 120),
    street: s("street", 120),
    number: s("number", 20),
    district: s("district", 80),
    city: s("city", 80),
    state: stateCode(s("state", 40)),
    postalCode: s("postalCode", 5).replace(/\D/g, ""),
    reference: s("reference", 100),
  };
};

function destinationProblems(d: DestinationForm): string[] {
  const out: string[] = [];
  if (d.name.length < 2) out.push("nombre");
  if (d.phone.length < 10) out.push("teléfono (10 dígitos)");
  if (!d.street) out.push("calle");
  if (!d.number) out.push("número exterior");
  if (!d.district) out.push("colonia");
  if (!d.city) out.push("ciudad");
  if (!d.state) out.push("estado");
  if (!/^\d{5}$/.test(d.postalCode)) out.push("C. P.");
  return out;
}

const toAddress = (d: DestinationForm): EnviaAddress => ({
  name: d.name,
  phone: d.phone,
  email: d.email || undefined,
  street: d.street,
  number: d.number,
  district: d.district,
  city: d.city,
  state: d.state,
  postalCode: d.postalCode,
  reference: d.reference || undefined,
});

/** Valor de la mercancía (MXN): subtotal del pedido. */
const declaredValue = (order: Order) => Math.max(0, Number(order.subtotal ?? order.total ?? 0) || 0);

async function context(admin: SupabaseClient) {
  const state = await getShippingConfig(admin);
  if (!state.has074) return fail(409, MISSING_074, "missing_074");
  if (!originComplete(state.config.origin)) {
    return fail(409, "Captura la dirección de origen completa en Configuración › Envíos con Envia.", "origin");
  }
  return { ok: true as const, config: state.config };
}

// ---------------------------------------------------------------------------
// Cotizar para la guía
// ---------------------------------------------------------------------------

export interface LabelRateOption extends EnviaRate {
  express: boolean;
  /** ¿Pasa los filtros de Configuración (paquetería habilitada, sucursal)? */
  eligible: boolean;
}

/**
 * Datos para el diálogo «Crear guía»: destino y paquete propuestos, tarifas de
 * todas las paqueterías habilitadas y la que se cotizó en el checkout.
 */
export async function rateOrderLabel(
  admin: SupabaseClient,
  orderId: string,
  input: { pkg?: unknown; destination?: unknown },
  deps: Pick<ShippingDeps, "envia">
): Promise<
  ActionResult<{
    destination: DestinationForm;
    suburbs: string[];
    pkg: PackageForm;
    /** Valor asegurado; null = sin seguro */
    insuredAmount: number | null;
    rates: LabelRateOption[];
    errors: { carrier: string; message: string }[];
    proposed: { carrier: string; service: string } | null;
  }>
> {
  const ctx = await context(admin);
  if (!ctx.ok) return ctx;
  const order = await loadOrder(admin, orderId);
  if (!order) return fail(404, "Pedido no encontrado");

  let suburbs: string[] = [];
  try {
    const zip = await lookupZip((order.shipping_zip_code ?? "").replace(/\D/g, "").slice(0, 5), deps.envia);
    suburbs = zip?.suburbs ?? [];
  } catch {
    suburbs = [];
  }
  const baseDest = defaultDestination(order, suburbs);
  const destination = input.destination ? cleanDest(input.destination, baseDest) : baseDest;
  const pkg = cleanPkg(input.pkg, defaultPackage(order, ctx.config));

  // Para cotizar basta CP/estado/ciudad: si falta la colonia o el número se usa un valor provisional
  const rateDest = toAddress({
    ...destination,
    name: destination.name || "Cliente",
    phone: destination.phone || ctx.config.origin.phone,
    street: destination.street || "Conocido",
    number: destination.number || "1",
    district: destination.district || suburbs[0] || "Centro",
    state: destination.state || "JA",
  });
  if (!/^\d{5}$/.test(destination.postalCode)) return fail(400, "El pedido no tiene un C. P. válido");

  const declared = declaredValue(order);
  try {
    const result = await rateAll(
      {
        origin: ctx.config.origin,
        destination: rateDest,
        pkg: { ...pkg, declaredValue: declared, insuredAmount: insuresShipments(ctx.config) ? Math.round(declared) : null },
      },
      ctx.config.carriers,
      deps.envia
    );
    const eligible = new Set(eligibleRates(insuresShipments(ctx.config) ? insuredRates(result.rates) : result.rates, ctx.config));
    return {
      ok: true,
      data: {
        destination,
        suburbs,
        pkg,
        insuredAmount: insuresShipments(ctx.config) ? Math.round(declared) : null,
        rates: result.rates.map((r) => ({ ...r, express: isExpressRate(r), eligible: eligible.has(r) })),
        errors: result.errors.map((e) => ({ carrier: e.carrier, message: e.message })),
        proposed: order.envia_carrier && order.envia_service ? { carrier: order.envia_carrier, service: order.envia_service } : null,
      },
    };
  } catch (error) {
    return enviaFail(error);
  }
}

// ---------------------------------------------------------------------------
// Crear guía
// ---------------------------------------------------------------------------

export async function createOrderLabel(
  admin: SupabaseClient,
  orderId: string,
  input: { carrier?: unknown; service?: unknown; pkg?: unknown; destination?: unknown; expectedCost?: unknown },
  deps: ShippingDeps
): Promise<
  ActionResult<{
    trackingNumber: string;
    carrier: string;
    labelUrl: string | null;
    trackUrl: string | null;
    cost: number | null;
    saved: boolean;
    statusChanged: boolean;
    emailSent: boolean;
  }>
> {
  const ctx = await context(admin);
  if (!ctx.ok) return ctx;
  const order = await loadOrder(admin, orderId);
  if (!order) return fail(404, "Pedido no encontrado");
  if (!has074Columns(order)) return fail(409, MISSING_074, "missing_074");
  if (order.status === "Cancelado") return fail(409, "El pedido está cancelado");
  if (order.payment_status !== "Pagado") return fail(409, "El pedido aún no está pagado: confirma el pago antes de crear la guía");
  if (hasActiveLabel(order)) return fail(409, "Este pedido ya tiene una guía de Envia. Cancélala antes de crear otra.");

  const carrier = typeof input.carrier === "string" ? input.carrier.trim().toLowerCase() : "";
  const service = typeof input.service === "string" ? input.service.trim() : "";
  if (!/^[a-z0-9_]{2,40}$/i.test(carrier) || !/^[a-z0-9_]{2,60}$/i.test(service)) {
    return fail(400, "Elige paquetería y servicio");
  }
  const destination = cleanDest(input.destination, defaultDestination(order, []));
  const problems = destinationProblems(destination);
  if (problems.length > 0) return fail(400, `Completa el destino: ${problems.join(", ")}`, "destination");
  const pkg = cleanPkg(input.pkg, defaultPackage(order, ctx.config));
  const expected = Number(input.expectedCost);
  if (!Number.isFinite(expected) || expected <= 0) return fail(400, "Falta el costo confirmado de la guía");

  const declared = declaredValue(order);
  const rateInput = {
    origin: ctx.config.origin,
    destination: toAddress(destination),
    pkg: { ...pkg, declaredValue: declared, insuredAmount: insuresShipments(ctx.config) ? Math.round(declared) : null },
  };

  // Se recotiza justo antes de cobrar: si el costo cambió, se avisa en lugar de cobrar otro monto
  try {
    const { rates } = await rateAll(rateInput, [carrier], deps.envia);
    const rate = rates.find((r) => r.service === service);
    if (!rate) return fail(409, "Ese servicio ya no está disponible para este destino. Vuelve a cotizar.", "rate_gone");
    if (Math.abs(rate.totalPrice - expected) > 1) {
      return fail(409, `El costo cambió a $${rate.totalPrice.toFixed(2)}. Revísalo y vuelve a confirmar.`, "cost_changed", {
        cost: rate.totalPrice,
      });
    }
  } catch (error) {
    return enviaFail(error);
  }

  let label;
  try {
    label = await generateLabel({ ...rateInput, carrier, service }, deps.envia);
  } catch (error) {
    return enviaFail(error);
  }

  const display = carrierName(label.carrier);
  const now = new Date(deps.now?.() ?? Date.now()).toISOString();
  const { error: saveError } = await admin
    .from("orders")
    .update({
      tracking_number: label.trackingNumber,
      shipping_carrier: display,
      envia_carrier: label.carrier,
      envia_service: label.service,
      envia_shipment_id: label.shipmentId ?? label.trackingNumber,
      envia_label_url: label.labelUrl,
      envia_track_url: label.trackUrl,
      envia_label_cost: label.totalPrice,
      envia_label_created_at: now,
      envia_package: pkg,
      tracking_status: "Created",
      tracking_events: [],
      tracking_updated_at: now,
      pickup_confirmation: null,
      pickup_date: null,
      updated_at: now,
    })
    .eq("id", order.id);
  if (saveError) {
    // La guía YA se cobró: se devuelve para que el admin la guarde
    console.error("[Envíos] Guía creada pero no guardada en el pedido:", order.order_number, label.trackingNumber, saveError.message);
  }

  // Pasa a «Enviado» con el flujo de siempre (correo al cliente con el rastreo)
  let statusChanged = false;
  let emailSent = false;
  if (order.status !== "Enviado" && order.status !== "Entregado") {
    const changed = await changeOrderStatus(
      admin,
      { orderId: order.id, status: "Enviado", trackingNumber: label.trackingNumber, carrier: display },
      deps.status
    );
    statusChanged = changed.ok;
    emailSent = changed.ok && changed.emailSent;
  }

  return {
    ok: true,
    data: {
      trackingNumber: label.trackingNumber,
      carrier: display,
      labelUrl: label.labelUrl,
      trackUrl: label.trackUrl,
      cost: label.totalPrice,
      saved: !saveError,
      statusChanged,
      emailSent,
    },
  };
}

// ---------------------------------------------------------------------------
// Cancelar guía
// ---------------------------------------------------------------------------

export async function cancelOrderLabel(
  admin: SupabaseClient,
  orderId: string,
  deps: ShippingDeps
): Promise<ActionResult<{ refundedAmount: number | null; balanceReturned: boolean; statusReverted: boolean }>> {
  const order = await loadOrder(admin, orderId);
  if (!order) return fail(404, "Pedido no encontrado");
  if (!hasActiveLabel(order) || !order.envia_carrier || !order.tracking_number) {
    return fail(409, "Este pedido no tiene una guía de Envia activa");
  }
  if (order.status === "Entregado") return fail(409, "El pedido ya se entregó: la guía no se puede cancelar");

  let result;
  try {
    result = await cancelLabel(order.envia_carrier, order.tracking_number, deps.envia);
  } catch (error) {
    return enviaFail(error);
  }

  const now = new Date(deps.now?.() ?? Date.now()).toISOString();
  const events = [
    ...(order.tracking_events ?? []),
    { date: now, event: `Guía ${order.tracking_number} cancelada`, description: null, location: null },
  ].slice(-MAX_EVENTS);
  const { error } = await admin
    .from("orders")
    .update({
      tracking_number: null,
      envia_shipment_id: null,
      envia_label_url: null,
      envia_track_url: null,
      envia_label_cost: null,
      pickup_confirmation: null,
      pickup_date: null,
      tracking_status: "Canceled",
      tracking_events: events,
      tracking_updated_at: now,
      updated_at: now,
    })
    .eq("id", order.id);
  if (error) console.error("[Envíos] Guía cancelada pero no se limpió el pedido:", order.order_number, error.message);

  // Vuelve a «Procesando» sin correo (el cliente no necesita saberlo)
  let statusReverted = false;
  if (order.status === "Enviado") {
    const changed = await changeOrderStatus(admin, { orderId: order.id, status: "Procesando", notify: false }, deps.status);
    statusReverted = changed.ok;
  }
  return { ok: true, data: { ...result, statusReverted } };
}

// ---------------------------------------------------------------------------
// Programar recolección
// ---------------------------------------------------------------------------

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Fecha de hoy en Guadalajara (UTC-6, sin horario de verano desde 2022). */
export function todayInMexico(now = Date.now()): string {
  return new Date(now - 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export async function scheduleOrderPickup(
  admin: SupabaseClient,
  orderId: string,
  input: { date?: unknown; timeFrom?: unknown; timeTo?: unknown },
  deps: ShippingDeps
): Promise<ActionResult<{ confirmation: string | null; date: string }>> {
  const ctx = await context(admin);
  if (!ctx.ok) return ctx;
  const order = await loadOrder(admin, orderId);
  if (!order) return fail(404, "Pedido no encontrado");
  if (!hasActiveLabel(order) || !order.envia_carrier || !order.tracking_number) {
    return fail(409, "Primero crea la guía del pedido");
  }
  const date = typeof input.date === "string" ? input.date : "";
  const today = todayInMexico(deps.now?.() ?? Date.now());
  const max = todayInMexico((deps.now?.() ?? Date.now()) + 14 * 24 * 60 * 60 * 1000);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today || date > max) {
    return fail(400, "Elige una fecha de hoy a 14 días");
  }
  const timeFrom = typeof input.timeFrom === "string" && TIME_RE.test(input.timeFrom) ? input.timeFrom : ctx.config.pickupFrom;
  const timeTo = typeof input.timeTo === "string" && TIME_RE.test(input.timeTo) ? input.timeTo : ctx.config.pickupTo;
  if (timeFrom >= timeTo) return fail(400, "La hora «desde» debe ser antes que «hasta»");

  const pkg = order.envia_package ?? defaultPackage(order, ctx.config);
  let result;
  try {
    result = await schedulePickup(
      {
        origin: ctx.config.origin,
        carrier: order.envia_carrier,
        date,
        timeFrom,
        timeTo,
        totalWeightKg: pkg.weightKg,
        totalPackages: 1,
        trackingNumbers: [order.tracking_number],
      },
      deps.envia
    );
  } catch (error) {
    return enviaFail(error);
  }
  const { error } = await admin
    .from("orders")
    .update({ pickup_confirmation: result.confirmation ?? "Programada", pickup_date: date })
    .eq("id", order.id);
  if (error) console.error("[Envíos] Recolección programada pero no guardada:", order.order_number, error.message);
  return { ok: true, data: { confirmation: result.confirmation, date } };
}

// ---------------------------------------------------------------------------
// Rastreo (botón «Actualizar rastreo» y webhook)
// ---------------------------------------------------------------------------

/** Junta eventos sin repetir (por fecha y texto), del más viejo al más nuevo. */
export function mergeEvents(current: TrackingEvent[] | null | undefined, incoming: TrackingEvent[]): TrackingEvent[] {
  const seen = new Set<string>();
  const out: TrackingEvent[] = [];
  for (const e of [...(current ?? []), ...incoming]) {
    if (!e || !e.event) continue;
    const key = `${e.date ?? ""}|${e.event}|${e.location ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out.slice(-MAX_EVENTS);
}

/**
 * Guarda el estado de rastreo y, si Envia reporta «Delivered», pasa el pedido
 * a «Entregado» con el flujo de siempre (una sola vez: si ya está entregado no
 * se repite el correo).
 */
export async function applyTrackingUpdate(
  admin: SupabaseClient,
  order: Order,
  update: { status: string | null; events: TrackingEvent[]; trackUrl?: string | null },
  deps: ShippingDeps
): Promise<{ delivered: boolean; statusChanged: boolean }> {
  const now = new Date(deps.now?.() ?? Date.now()).toISOString();
  const patch: Record<string, unknown> = {
    tracking_events: mergeEvents(order.tracking_events, update.events),
    tracking_updated_at: now,
  };
  if (update.status) patch.tracking_status = update.status.slice(0, 60);
  if (update.trackUrl && !order.envia_track_url) patch.envia_track_url = update.trackUrl;
  const { error } = await admin.from("orders").update(patch).eq("id", order.id);
  if (error) throw new Error(`No se guardó el rastreo: ${error.message}`);

  const delivered = isDeliveredStatus(update.status);
  let statusChanged = false;
  if (delivered && order.status !== "Entregado" && order.status !== "Cancelado") {
    const changed = await changeOrderStatus(admin, { orderId: order.id, status: "Entregado" }, deps.status);
    if (!changed.ok) throw new Error(changed.error);
    statusChanged = true;
  }
  return { delivered, statusChanged };
}

export async function refreshOrderTracking(
  admin: SupabaseClient,
  orderId: string,
  deps: ShippingDeps
): Promise<ActionResult<{ status: string | null; events: number; delivered: boolean; statusChanged: boolean }>> {
  const order = await loadOrder(admin, orderId);
  if (!order) return fail(404, "Pedido no encontrado");
  if (!has074Columns(order)) return fail(409, MISSING_074, "missing_074");
  if (!order.tracking_number) return fail(409, "El pedido no tiene guía");
  let info;
  try {
    [info] = await trackShipments([order.tracking_number], deps.envia);
  } catch (error) {
    return enviaFail(error);
  }
  if (!info) return fail(404, "Envia no encontró la guía");
  try {
    const result = await applyTrackingUpdate(admin, order, info, deps);
    return { ok: true, data: { status: info.status, events: info.events.length, ...result } };
  } catch (error) {
    return fail(500, error instanceof Error ? error.message : "No se guardó el rastreo");
  }
}

// ---------------------------------------------------------------------------
// Webhook de Envia
// ---------------------------------------------------------------------------

export interface WebhookRequest {
  rawBody: string;
  headers: { get(name: string): string | null };
}

/**
 * Procesa un webhook de Envia (tracking.simple / tracking.ecommerce).
 * - Sin secreto configurado: 503 y no procesa.
 * - Firma o timestamp inválidos: 401.
 * - X-Webhook-Id repetido: 200 sin repetir nada.
 * - Si algo falla al guardar: 500 (Envia reintenta) y se libera el id.
 */
export async function handleEnviaWebhook(
  admin: SupabaseClient,
  req: WebhookRequest,
  deps: ShippingDeps
): Promise<{ status: number; body: Record<string, unknown> }> {
  const secret = await getWebhookSecret(admin);
  if (!secret) return { status: 503, body: { error: "Webhook no configurado" } };

  const event = req.headers.get("x-webhook-event");
  const check = verifyWebhookSignature({
    secret,
    timestamp: req.headers.get("x-webhook-timestamp"),
    event,
    signature: req.headers.get("x-webhook-signature"),
    rawBody: req.rawBody,
    now: deps.now?.(),
  });
  if (!check.ok) return { status: 401, body: { error: "Firma no válida" } };

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(req.rawBody);
  } catch {
    return { status: 400, body: { error: "JSON no válido" } };
  }
  if (event !== "tracking.simple" && event !== "tracking.ecommerce") {
    return { status: 200, body: { ignored: true } };
  }

  const data = (payload.data && typeof payload.data === "object" ? payload.data : payload) as Record<string, unknown>;
  const trackingNumber = data.trackingNumber != null ? String(data.trackingNumber) : data.tracking_number != null ? String(data.tracking_number) : "";
  const status = typeof data.status === "string" ? data.status : null;
  if (!trackingNumber) return { status: 200, body: { ignored: true } };

  // Deduplicar: el mismo X-Webhook-Id llega igual en cada reintento
  const webhookId = (req.headers.get("x-webhook-id") ?? "").slice(0, 120) || `${trackingNumber}-${status}-${req.headers.get("x-webhook-timestamp")}`;
  const { error: dupError } = await admin
    .from("envia_webhook_events")
    .insert({ id: webhookId, event, tracking_number: trackingNumber.slice(0, 60), status: status?.slice(0, 60) ?? null });
  if (dupError) {
    if (dupError.code === "23505") return { status: 200, body: { duplicate: true } };
    console.error("[Envia webhook] No se pudo registrar el evento:", dupError.message);
    return { status: 500, body: { error: "No disponible" } };
  }

  try {
    const { data: rows, error } = await admin
      .from("orders")
      .select("*")
      .eq("tracking_number", trackingNumber)
      .is("deleted_at", null)
      .limit(1);
    if (error) throw new Error(error.message);
    const order = (rows?.[0] as Order | undefined) ?? null;
    if (!order) return { status: 200, body: { ignored: true, reason: "unknown_tracking" } };

    const date = typeof payload.created_at === "string" ? payload.created_at : new Date(deps.now?.() ?? Date.now()).toISOString();
    const description = typeof data.status_description === "string" ? data.status_description : null;
    const location = typeof data.location === "string" ? data.location : data.location && typeof data.location === "object" ? JSON.stringify(data.location).slice(0, 120) : null;
    const result = await applyTrackingUpdate(
      admin,
      order,
      { status, events: status ? [{ date, event: status, description, location }] : [] },
      deps
    );
    return { status: 200, body: { ok: true, delivered: result.delivered } };
  } catch (error) {
    console.error("[Envia webhook] Error al procesar:", error instanceof Error ? error.message : error);
    await admin.from("envia_webhook_events").delete().eq("id", webhookId);
    return { status: 500, body: { error: "No se pudo procesar" } };
  }
}
