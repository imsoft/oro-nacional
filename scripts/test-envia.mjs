// Prueba de los envíos con Envia.com (src/lib/shipping/*) con Envia y Supabase
// SIMULADOS: ninguna llamada sale a internet (fetch global bloqueado), no se
// generan guías reales ni se toca la base de datos.
//
// Cubre: parseo de tarifas (montos en texto, meta:"error" con HTTP 200, 401,
// 402, timeout), elección de Estándar/Exprés (sin sucursal), margen y envío
// gratis, quoteToken (válido, alterado, vencido, otro CP, otro método, otro
// peso), caída a modo fijo, pedido de broqueles con el precio del token,
// crear guía (generate), costo cambiado, cancelar, recolección, rastreo y el
// webhook firmado (válido, falsificado, viejo, duplicado, sin secreto).
//
// Uso: node --no-warnings scripts/test-envia.mjs

import { registerHooks } from "node:module";
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Nada sale a la red: cualquier fetch sin simular falla la prueba
globalThis.fetch = async (url) => {
  throw new Error(`fetch real bloqueado en la prueba: ${url}`);
};
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-de-prueba";
delete process.env.SHIPPING_QUOTE_SECRET;
delete process.env.ENVIA_WEBHOOK_SECRET;
delete process.env.ENVIA_API_TOKEN;

const STUBS = {
  "@/lib/broquel-catalog/server": "export const getBroquelCatalog = async () => globalThis.__catalog;",
  "@/lib/orders/server": "export const getOrderWithItems = async (admin, id) => admin.__getOrder(id);",
  "@/lib/payment-links/server": "export const INSTALLMENT_LINK_TTL_SECONDS = 7 * 24 * 60 * 60;",
  "@/lib/admin/server": "export const CATALOG_PATHS = []; export const revalidateLocalized = () => {}; export const revalidateCatalogPdfs = () => {};",
  "@/lib/supabase/admin": "export const createAdminClient = () => null;",
  "@/lib/supabase/client": "export const supabase = null;",
};

registerHooks({
  load(url, context, next) {
    if (url.startsWith(pathToFileURL(path.join(root, "messages")).href) && url.endsWith(".json")) {
      return { format: "module", source: `export default ${readFileSync(fileURLToPath(url), "utf8")};`, shortCircuit: true };
    }
    return next(url, context);
  },
  resolve(specifier, context, next) {
    if (STUBS[specifier]) return { url: `data:text/javascript,${encodeURIComponent(STUBS[specifier])}`, shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const base = path.join(root, "src", specifier.slice(2));
      for (const ext of [".ts", ".tsx", "/index.ts"]) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
    }
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".") && !/\.[cm]?[jt]sx?$/.test(specifier)) return next(`${specifier}.ts`, context);
      throw error;
    }
  },
});

const envia = await import("../src/lib/shipping/envia.ts");
const quote = await import("../src/lib/shipping/quote.ts");
const settings = await import("../src/lib/shipping/settings.ts");
const server = await import("../src/lib/shipping/server.ts");
const actions = await import("../src/lib/shipping/order-actions.ts");
const broquel = await import("../src/lib/orders/broquel.ts");
const { BROQUEL_PACKAGES } = await import("../src/lib/broquel-catalog/packages.ts");
const { orderTrackingUrl } = await import("../src/lib/orders/tracking.ts");

let n = 0;
const ok = (msg) => {
  n++;
  console.log(`ok  ${msg}`);
};

// ---------------------------------------------------------------------------
// Envia simulado
// ---------------------------------------------------------------------------
const rate = (carrier, service, totalPrice, days, extra = {}) => ({
  carrier,
  carrierDescription: carrier.toUpperCase(),
  service,
  serviceDescription: `${carrier} ${service}`,
  totalPrice,
  currency: "MXN",
  deliveryEstimate: `${days} días`,
  deliveryDate: { date: "2026-12-12", dateDifference: days },
  dropOff: 0,
  ...extra,
});
// Tarifas parecidas a las reales (GDL → CDMX 0.3 kg); fedex trae el precio como texto
const RATES = {
  estafeta: [rate("estafeta", "express", 200, 1), rate("estafeta", "ground", 170, 5), rate("estafeta", "ground_od", 120, 5)],
  fedex: [rate("fedex", "ground", "155.50", 4), rate("fedex", "express", "260.10", 1)],
  dhl: [rate("dhl", "ground", 190, 4), rate("dhl", "express", 230, 1), rate("dhl", "ground_do", 100, 4)],
  paquetexpress: null, // error con HTTP 200
};

function mockEnvia({ rates = RATES, generate, cancel, pickup, track, zip } = {}) {
  const calls = [];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, body, auth: init.headers?.Authorization ?? null });
    if (url.startsWith("https://geocodes.envia.com/zipcode/MX/")) {
      const cp = url.split("/").pop();
      if (zip) return zip(cp);
      if (cp === "00000") return json([]);
      return json([{ zip_code: cp, state: { name: "Ciudad de México", code: { "2digit": "CX" } }, locality: "Ciudad de México", suburbs: ["Juárez", "Roma Norte"] }]);
    }
    if (url.endsWith("/ship/rate/")) {
      const list = rates[body.shipment.carrier];
      if (!list) return json({ meta: "error", error: { code: 1125, message: "Service provided not available or incorrect" } });
      return json({ meta: "rate", data: list });
    }
    if (url.endsWith("/ship/generate/")) return generate ? generate(body, json) : json({ meta: "error", error: { message: "sin simular" } });
    if (url.endsWith("/ship/cancel/")) return cancel ? cancel(body, json) : json({ meta: "error", error: { message: "sin simular" } });
    if (url.endsWith("/ship/pickup/")) return pickup ? pickup(body, json) : json({ meta: "error", error: { message: "sin simular" } });
    if (url.endsWith("/ship/generaltrack/")) return track ? track(body, json) : json({ meta: "error", error: { message: "No shipments found" } });
    return json({ meta: "error", error: { message: `URL no simulada ${url}` } });
  };
  return { calls, opts: { token: "token-de-prueba", env: "production", fetch: fetchImpl } };
}

// ---------------------------------------------------------------------------
// Supabase simulado
// ---------------------------------------------------------------------------
const ORIGIN = { name: "Oro Nacional", phone: "3316083664", street: "Dionisio Rodríguez", number: "14", district: "San Juan de Dios", city: "Guadalajara", state: "JA", postalCode: "44360" };
const shippingRow = (over = {}) => ({
  id: true,
  mode: "envia",
  carriers: ["estafeta", "fedex", "dhl", "paquetexpress"],
  allow_branch: false,
  margin_fixed: 0,
  margin_percent: 0,
  insure: false,
  origin: ORIGIN,
  package: { weightKg: 0.3, lengthCm: 15, widthCm: 10, heightCm: 5, perPieceKg: 0.01 },
  pickup_from: "09:00",
  pickup_to: "18:00",
  ...over,
});

function fakeAdmin({ shipping = shippingRow(), has074 = true, storeSettings = { free_shipping_from: 3000, standard_shipping_cost: 150, delivery_time: "3-5" }, privateSecret = null } = {}) {
  const db = {
    orders: [],
    order_items: [],
    envia_webhook_events: [],
    shipping_settings: shipping ? [shipping] : [],
    admin_private_settings: [{ id: true, envia_webhook_secret: privateSecret }],
  };
  let seq = 0;
  const admin = {
    db,
    rpc: async (name) => (name === "generate_order_number" ? { data: `ON-T-${++seq}`, error: null } : { data: null, error: { message: "no" } }),
    from(table) {
      const q = { op: "select", filters: [], payload: null };
      const exec = async (single) => {
        if (table === "store_settings") return { data: storeSettings, error: null };
        if (table === "shipping_settings" && !has074) return { data: null, error: { code: "42P01", message: 'relation "shipping_settings" does not exist' } };
        const match = (r) => q.filters.every(([k, v, kind]) => (kind === "is" ? (r[k] ?? null) === v : r[k] === v));
        let result;
        if (q.op === "insert") {
          const rows = (Array.isArray(q.payload) ? q.payload : [q.payload]).map((r) => ({
            ...(table === "orders"
              ? { id: `00000000-0000-4000-8000-${String(db.orders.length + 1).padStart(12, "0")}`, status: "Pendiente", payment_status: "Pendiente", deleted_at: null, created_at: "2026-12-09T12:00:00Z" }
              : {}),
            ...r,
          }));
          if (table === "envia_webhook_events" && rows.some((r) => db[table].some((x) => x.id === r.id))) {
            return { data: null, error: { code: "23505", message: "duplicate key" } };
          }
          db[table].push(...rows);
          result = Array.isArray(q.payload) ? rows : rows[0];
        } else if (q.op === "update") {
          const hit = db[table].filter(match);
          hit.forEach((r) => Object.assign(r, q.payload));
          result = hit;
        } else if (q.op === "delete") {
          db[table] = db[table].filter((r) => !match(r));
          result = null;
        } else {
          result = db[table].filter(match);
        }
        if (single && Array.isArray(result)) result = result[0] ?? null;
        return { data: result, error: null };
      };
      const chain = {
        select: () => chain,
        insert: (p) => ((q.op = "insert"), (q.payload = p), chain),
        update: (p) => ((q.op = "update"), (q.payload = p), chain),
        upsert: (p) => ((q.op = "update"), (q.payload = p), chain),
        delete: () => ((q.op = "delete"), chain),
        eq: (k, v) => (q.filters.push([k, v, "eq"]), chain),
        is: (k, v) => (q.filters.push([k, v, "is"]), chain),
        neq: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        single: () => exec(true),
        maybeSingle: () => exec(true),
        then: (res, rej) => exec(false).then(res, rej),
      };
      return chain;
    },
    __getOrder: (id) => {
      const o = db.orders.find((r) => r.id === id);
      return o ? { ...o, items: db.order_items.filter((i) => i.order_id === id) } : null;
    },
  };
  return admin;
}

const emails = [];
const deps = (mock, now) => ({
  envia: mock.opts,
  now: now ? () => now : undefined,
  status: {
    sendStatusEmail: async (order, status, locale, note, tracking) => {
      emails.push({ order: order.order_number, status, tracking });
      return { success: true };
    },
    applyStock: async () => undefined,
    placeholderEmail: "hola@oronacional.com",
  },
});

// ===========================================================================
// 1. Cliente de Envia
// ===========================================================================
{
  assert.equal(envia.toAmount("155.50"), 155.5);
  assert.equal(envia.toAmount(200), 200);
  assert.equal(envia.toAmount("$1,234.5"), 1234.5);
  assert.equal(envia.toAmount("abc"), null);
  assert.equal(envia.isBranchService("ground_od"), true);
  assert.equal(envia.isBranchService("ground_do"), true);
  assert.equal(envia.isBranchService("ground"), false);
  ok("montos en texto o número y servicios en sucursal (_od/_do)");

  const m = mockEnvia();
  const input = { origin: ORIGIN, destination: { ...ORIGIN, postalCode: "06600", state: "CX" }, pkg: { weightKg: 0.3, lengthCm: 15, widthCm: 10, heightCm: 5, declaredValue: 2000 } };
  const fedex = await envia.rateCarrier(input, "fedex", m.opts);
  assert.equal(fedex[0].totalPrice, 155.5);
  assert.equal(typeof fedex[0].totalPrice, "number");
  assert.equal(m.calls[0].auth, "Bearer token-de-prueba");
  assert.equal(m.calls[0].body.shipment.carrier, "fedex");
  assert.equal(m.calls[0].body.packages[0].weightUnit, "KG");
  assert.equal(m.calls[0].body.origin.country, "MX");
  assert.equal(m.calls[0].body.packages[0].additionalServices, undefined, "sin seguro por omisión");
  await assert.rejects(envia.rateCarrier(input, "paquetexpress", m.opts), (e) => e instanceof envia.EnviaError && e.code === "api" && /not available/.test(e.message));
  ok("rate: una paquetería por petición, precio normalizado y meta:error con HTTP 200 se detecta");

  const insured = mockEnvia();
  await envia.rateCarrier({ ...input, pkg: { ...input.pkg, insuredAmount: 2500 } }, "dhl", insured.opts);
  assert.deepEqual(insured.calls[0].body.packages[0].additionalServices, [{ service: "envia_insurance", data: { amount: "2500.00" } }]);
  ok("seguro: envia_insurance con el monto en packages[].additionalServices");

  const status = (code) => ({ token: "x", fetch: async () => new Response("{}", { status: code }) });
  await assert.rejects(envia.rateCarrier(input, "dhl", status(401)), (e) => e.code === "auth");
  await assert.rejects(envia.rateCarrier(input, "dhl", status(402)), (e) => e.code === "no_balance");
  await assert.rejects(envia.rateCarrier(input, "dhl", status(503)), (e) => e.code === "api");
  await assert.rejects(envia.rateCarrier(input, "dhl", { token: "" }), (e) => e.code === "not_configured");
  const slow = {
    token: "x",
    timeoutMs: 30,
    fetch: (url, init) => new Promise((_, rej) => init.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" })))),
  };
  await assert.rejects(envia.rateCarrier(input, "dhl", slow), (e) => e.code === "timeout");
  ok("errores tipados: 401 auth, 402 sin saldo, 5xx, sin token y timeout");

  const all = await envia.rateAll(input, ["estafeta", "fedex", "dhl", "paquetexpress"], m.opts);
  assert.equal(all.errors.length, 1);
  assert.equal(all.errors[0].carrier, "paquetexpress");
  assert.equal(all.rates.length, 8);
  assert.ok(all.rates.every((r, i, a) => i === 0 || a[i - 1].totalPrice <= r.totalPrice));
  ok("rateAll: en paralelo, ordenadas por precio y la que falla no tumba las demás");

  const picked = quote.pickOptions(all.rates, { carriers: ["estafeta", "fedex", "dhl"], allowBranch: false });
  assert.equal(picked.estandar.carrier, "fedex");
  assert.equal(picked.estandar.service, "ground");
  assert.equal(picked.express.carrier, "estafeta");
  assert.equal(picked.express.service, "express");
  const withBranch = quote.pickOptions(all.rates, { carriers: ["estafeta", "fedex", "dhl"], allowBranch: true });
  assert.equal(withBranch.estandar.service, "ground_do");
  const onlyDhl = quote.pickOptions(all.rates, { carriers: ["dhl"], allowBranch: false });
  assert.equal(onlyDhl.estandar.service, "ground");
  assert.equal(onlyDhl.express.service, "express");
  // Clasificación por nombre: en producción «ground» de DHL/Paquetexpress trae dateDifference 1
  assert.equal(quote.isExpressRate({ service: "ground", days: 1 }), false);
  assert.equal(quote.isExpressRate({ service: "next_day", days: 3 }), true);
  assert.equal(quote.isExpressRate({ service: "saver", days: 2 }), true);
  assert.equal(quote.isExpressRate({ service: "estandar", days: 1 }), false);
  ok("Estándar = terrestre más barata sin sucursal; Exprés = día siguiente más barata; sucursal solo si se permite");

  assert.equal(quote.chargedPrice(155.5, { marginFixed: 0, marginPercent: 0 }), 156);
  assert.equal(quote.chargedPrice(170, { marginFixed: 20, marginPercent: 10 }), 207);
  assert.equal(quote.chargedPrice(0, { marginFixed: 20, marginPercent: 10 }), 0);
  assert.equal(quote.freeShippingApplies(3000, 3000), true);
  assert.equal(quote.freeShippingApplies(2999, 3000), false);
  assert.equal(quote.freeShippingApplies(5000, null), false);
  ok("margen fijo y en %, redondeo hacia arriba al peso, envío gratis desde el monto");

  assert.equal(settings.stateCode("Jalisco"), "JA");
  assert.equal(settings.stateCode("ciudad de méxico"), "CX");
  assert.equal(settings.stateCode("CDMX"), "CX");
  assert.equal(settings.stateCode("Nuevo León"), "NL");
  assert.equal(settings.stateCode("Edo. Mex"), "");
  assert.equal(settings.packageWeight({ weightKg: 0.3, perPieceKg: 0.01 }, 25), 0.55);
  const cfg = settings.normalizeShippingConfig({ mode: "hack", carriers: ["dhl", "malo"], marginPercent: 999, pickupFrom: "19:00", pickupTo: "10:00" });
  assert.equal(cfg.mode, "fijo");
  assert.deepEqual(cfg.carriers, ["dhl"]);
  assert.equal(cfg.marginPercent, 0);
  assert.equal(cfg.pickupFrom, "09:00");
  assert.equal(settings.normalizeShippingConfig({}).mode, "fijo");
  ok("configuración: por omisión modo fijo, valores fuera de rango se descartan, estados a código de 2 letras");

  assert.equal(actions.splitStreet("Av. Juárez 123 int 4").number, "123");
  assert.equal(actions.splitStreet("Av. Juárez 123 int 4").street, "Av. Juárez");
  assert.equal(actions.splitStreet("Calle 5 de Mayo #45").number, "45");
  assert.equal(actions.splitStreet("Conocido").number, "");
  ok("calle y número exterior separados para la guía");
}

// ===========================================================================
// 2. quoteToken
// ===========================================================================
{
  const key = quote.quoteSecret();
  assert.ok(key && key.length === 32);
  const now = Date.UTC(2026, 11, 9, 18, 0, 0);
  const payload = { z: "06600", m: "estandar", c: "fedex", s: "ground", k: 155.5, p: 156, w: 0.55, f: 0, d: 4 };
  const token = quote.signQuoteToken(payload, key, now);
  const expect = { zip: "06600", method: "estandar", weight: 0.55, merchandise: 2000 };
  const good = quote.verifyQuoteToken(token, key, expect, now + 60_000);
  assert.equal(good.ok, true);
  assert.equal(good.payload.p, 156);

  // Alterado: otro precio en el cuerpo con la misma firma
  const [body, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), p: 1 })).toString("base64url");
  assert.deepEqual(quote.verifyQuoteToken(`${forged}.${sig}`, key, expect, now), { ok: false, reason: "invalid" });
  assert.deepEqual(quote.verifyQuoteToken(`${body}.${sig}x`, key, expect, now), { ok: false, reason: "invalid" });
  assert.deepEqual(quote.verifyQuoteToken("basura", key, expect, now), { ok: false, reason: "invalid" });
  assert.deepEqual(quote.verifyQuoteToken(token, Buffer.from("otra-llave-de-32-bytes-123456789"), expect, now), { ok: false, reason: "invalid" });
  assert.deepEqual(quote.verifyQuoteToken(token, key, expect, now + 31 * 60_000), { ok: false, reason: "expired" });
  assert.deepEqual(quote.verifyQuoteToken(token, key, { ...expect, zip: "44100" }, now), { ok: false, reason: "zip" });
  assert.deepEqual(quote.verifyQuoteToken(token, key, { ...expect, method: "express" }, now), { ok: false, reason: "method" });
  assert.deepEqual(quote.verifyQuoteToken(token, key, { ...expect, weight: 0.9 }, now), { ok: false, reason: "weight" });
  const freeTok = quote.signQuoteToken({ ...payload, p: 0, f: 3000 }, key, now);
  assert.equal(quote.verifyQuoteToken(freeTok, key, { ...expect, merchandise: 3500 }, now).ok, true);
  assert.deepEqual(quote.verifyQuoteToken(freeTok, key, { ...expect, merchandise: 2500 }, now), { ok: false, reason: "free" });

  process.env.SHIPPING_QUOTE_SECRET = "un-secreto-propio-de-32-caracteres";
  const own = quote.quoteSecret();
  assert.notDeepEqual(own, key);
  assert.equal(quote.verifyQuoteToken(token, own, expect, now).ok, false);
  delete process.env.SHIPPING_QUOTE_SECRET;
  ok("quoteToken: válido; alterado, firma mala, otra llave, vencido (30 min), otro CP, método, peso o sin llegar al envío gratis se rechazan");
}

// ===========================================================================
// 3. Cotización del checkout y caída a modo fijo
// ===========================================================================
{
  server.__resetShippingCaches();
  const m = mockEnvia();
  const admin = fakeAdmin({ shipping: shippingRow({ margin_fixed: 10 }) });
  const q = await server.quoteCheckoutShipping(admin, { zip: "06600", merchandise: 2000, pieces: 25, freeShippingFrom: 3000 }, m.opts);
  assert.equal(q.mode, "envia");
  assert.equal(q.ok, true);
  const [std, exp] = q.options;
  assert.equal(std.method, "estandar");
  assert.equal(std.carrier, "fedex");
  assert.equal(std.price, Math.ceil(155.5 + 10));
  assert.equal(exp.method, "express");
  assert.equal(exp.price, 210);
  const rateCalls = m.calls.filter((c) => c.url.endsWith("/ship/rate/"));
  assert.equal(rateCalls.length, 4);
  assert.equal(rateCalls[0].body.packages[0].weight, 0.55);
  assert.equal(rateCalls[0].body.destination.state, "CX");
  // Segunda cotización igual: sale de la caché (no repite llamadas)
  await server.quoteCheckoutShipping(admin, { zip: "06600", merchandise: 2000, pieces: 25, freeShippingFrom: 3000 }, m.opts);
  assert.equal(m.calls.filter((c) => c.url.endsWith("/ship/rate/")).length, 4);
  ok("checkout: Estándar y Exprés con margen, peso por pieza, estado del CP y caché de tarifas");

  const free = await server.quoteCheckoutShipping(admin, { zip: "06600", merchandise: 3200, pieces: 25, freeShippingFrom: 3000 }, m.opts);
  assert.equal(free.options[0].price, 0);
  assert.equal(free.options[0].free, true);
  assert.ok(free.options[1].price > 0, "el exprés se cobra aunque haya envío gratis");
  ok("envío gratis desde el monto: estándar en $0 (la tienda absorbe), exprés con su precio");

  server.__resetShippingCaches();
  const down = mockEnvia({ rates: {} });
  const fallback = await server.quoteCheckoutShipping(admin, { zip: "06600", merchandise: 2000, pieces: 5, freeShippingFrom: null }, down.opts);
  assert.deepEqual(fallback, { mode: "envia", ok: false, reason: "unavailable" });
  const badZip = await server.quoteCheckoutShipping(admin, { zip: "00000", merchandise: 2000, pieces: 5, freeShippingFrom: null }, m.opts);
  assert.deepEqual(badZip, { mode: "envia", ok: false, reason: "zip" });
  const geoDown = mockEnvia({ zip: () => new Response("x", { status: 500 }) });
  server.__resetShippingCaches();
  assert.deepEqual(await server.quoteCheckoutShipping(admin, { zip: "06601", merchandise: 2000, pieces: 5, freeShippingFrom: null }, geoDown.opts), {
    mode: "envia",
    ok: false,
    reason: "unavailable",
  });
  assert.deepEqual(await server.quoteCheckoutShipping(admin, { zip: "06600", merchandise: 2000, pieces: 5, freeShippingFrom: null }, { token: "" }), {
    mode: "envia",
    ok: false,
    reason: "not_configured",
  });
  ok("Envia caído, sin tarifas o sin token → ok:false (el checkout cae a la tarifa fija); CP inexistente → aviso");

  const before = m.calls.length;
  assert.deepEqual(await server.quoteCheckoutShipping(fakeAdmin({ has074: false }), { zip: "06600", merchandise: 1, pieces: 1, freeShippingFrom: null }, m.opts), { mode: "fijo" });
  assert.deepEqual(await server.quoteCheckoutShipping(fakeAdmin({ shipping: shippingRow({ mode: "fijo" }) }), { zip: "06600", merchandise: 1, pieces: 1, freeShippingFrom: null }, m.opts), { mode: "fijo" });
  assert.equal(m.calls.length, before, "en modo fijo o sin la 074 no se llama a Envia");
  ok("sin la migración 074 o en modo fijo: comportamiento anterior, sin llamadas a Envia");
}

// ===========================================================================
// 4. Pedido de broqueles con el precio del quoteToken
// ===========================================================================
{
  const mk = (code, price) => ({ code, name: `Modelo ${code}`, nameEn: null, photo: null, pricePerPair: price, status: "disponible" });
  globalThis.__catalog = {
    families: [{ key: "BR", disponibles: [mk("BR-1", 333), mk("BR-2", 377)], proximos: [] }],
    packages: BROQUEL_PACKAGES.map((p) => ({ ...p, price: Math.round(p.basePrice) })),
    counts: { disponibles: 2, proximos: 0 },
    pricesAvailable: true,
  };
  const customer = { name: "Ana Prueba", email: "ana@example.com", phone: "523312345678", street: "Av. Juárez 100", city: "Ciudad de México", state: "CDMX", zip: "06600" };
  const cart = { qty: { "BR-1": 2, "BR-2": 1 }, pack: 0, pkgs: {} };
  const merch = 2 * 333 + 377; // 1043, sin descuento
  const pieces = 3;

  server.__resetShippingCaches();
  const m = mockEnvia();
  const admin = fakeAdmin();
  const q = await server.quoteCheckoutShipping(admin, { zip: "06600", merchandise: merch, pieces, freeShippingFrom: 3000 }, m.opts);
  const std = q.options.find((o) => o.method === "estandar");
  const exp = q.options.find((o) => o.method === "express");

  const params = (over) => ({ cart, customer, method: "transfer", plan: 1, locale: "es", userId: null, expectedTotal: null, ...over });
  const { order } = await broquel.createBroquelOrder(admin, params({ shippingQuote: std.token, shippingMethod: "estandar", expectedTotal: merch + std.price }));
  assert.equal(order.shipping_cost, std.price);
  assert.equal(order.total, merch + std.price);
  assert.equal(order.envia_carrier, "fedex");
  assert.equal(order.envia_service, "ground");
  assert.equal(order.envia_quoted_cost, 155.5);
  assert.equal(order.shipping_charged, std.price);
  assert.equal(order.shipping_pending, false);

  const { order: o2 } = await broquel.createBroquelOrder(admin, params({ shippingQuote: exp.token, shippingMethod: "express" }));
  assert.equal(o2.shipping_cost, exp.price);
  assert.equal(o2.shipping_method, "express");
  ok("pedido: envío = precio firmado del token (estándar y exprés), con paquetería, servicio y costo de Envia guardados");

  const [body, sig] = std.token.split(".");
  const cheap = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), p: 1 })).toString("base64url");
  await assert.rejects(
    broquel.createBroquelOrder(admin, params({ shippingQuote: `${cheap}.${sig}`, shippingMethod: "estandar" })),
    (e) => e.code === "shipping_changed"
  );
  await assert.rejects(
    broquel.createBroquelOrder(admin, params({ shippingQuote: std.token, shippingMethod: "estandar", customer: { ...customer, zip: "44100" } })),
    (e) => e.code === "shipping_changed" && e.details.reason === "zip"
  );
  await assert.rejects(
    broquel.createBroquelOrder(admin, params({ shippingQuote: std.token, shippingMethod: "express" })),
    (e) => e.code === "shipping_changed" && e.details.reason === "method"
  );
  await assert.rejects(
    broquel.createBroquelOrder(admin, params({ shippingQuote: std.token, shippingMethod: "estandar", cart: { ...cart, qty: { "BR-1": 30 } } })),
    (e) => e.code === "shipping_changed" && e.details.reason === "weight"
  );
  ok("pedido: token alterado, otro CP, otro método u otro carrito (peso) → 409 shipping_changed");

  const { order: o3 } = await broquel.createBroquelOrder(admin, params({ shippingQuote: null }));
  assert.equal(o3.shipping_cost, 150);
  assert.equal(o3.envia_carrier, undefined);
  const fijo = fakeAdmin({ has074: false });
  const { order: o4 } = await broquel.createBroquelOrder(fijo, params({ shippingQuote: std.token }));
  assert.equal(o4.shipping_cost, 150, "sin la 074 el token se ignora y se cobra la tarifa fija");
  ok("sin token (Envia falló en el navegador) o sin la 074: tarifa fija, la venta no se bloquea");

  // Tarifa por zona (077): la decide el C. P., no lo que mande el navegador
  const adminQuote = await import("../src/lib/orders/admin-quote.ts");
  const settings = await import("../src/lib/shipping/settings.ts");
  const zones = { nearPrice: 600, farPrice: 900, nearStates: ["JA", "CL"] };
  const zonas = (over = {}) => fakeAdmin({
    shipping: shippingRow({ mode: "zonas", zones, ...over }),
    storeSettings: { free_shipping_from: null, standard_shipping_cost: 0, express_shipping_cost: 200, auto_hide_sold_out: false, delivery_time: "3-5" },
  });
  const at = (zip, over = {}) => params({ customer: { ...customer, zip }, ...over });
  const near = await broquel.createBroquelOrder(zonas(), at("44100", { expectedTotal: merch + 600 }));
  assert.equal(near.order.shipping_cost, 600);
  assert.equal(near.order.total, merch + 600);
  assert.equal(near.order.shipping_pending, false);
  const far = await broquel.createBroquelOrder(zonas(), at("64000", { shippingQuote: std.token }));
  assert.equal(far.order.shipping_cost, 900, "un token viejo de Envia no cambia la tarifa de la zona");
  await assert.rejects(broquel.createBroquelOrder(zonas(), at("64000", { expectedTotal: merch + 600 })), { code: "price_changed" });
  await assert.rejects(broquel.createBroquelOrder(zonas(), at("64000", { shippingMethod: "express" })), { code: "shipping_unavailable" });
  await assert.rejects(broquel.createBroquelOrder(zonas(), at("17000")), { code: "unknown_zip" });
  const sin077 = await broquel.createBroquelOrder(zonas({ zones: undefined, mode: "fijo" }), at("44100"));
  assert.equal(sin077.order.shipping_cost, 0, "fuera del modo zonas se cobra lo de store_settings");
  ok("zonas: cerca 600, lejos 900 según el C. P.; rechaza el total de otra zona, el exprés y un C. P. inexistente");

  const before = m.calls.length;
  const aq = await adminQuote.buildAdminQuote(zonas(), { cart, zip: "28000" }, m.opts);
  assert.equal(aq.shipping.source, "zonas");
  assert.equal(aq.shipping.place, "Colima");
  assert.deepEqual(aq.shipping.options.map((o) => o.price), [600]);
  assert.equal((await adminQuote.buildAdminQuote(zonas(), { cart, zip: "17000" }, m.opts)).shipping.source, "cp_desconocido");
  assert.equal(m.calls.length, before, "las zonas no consultan a Envia");
  const zpdf = await adminQuote.adminQuoteForPdf(zonas(), { cart, zip: "64000", place: "Nuevo León", carrier: null, method: "estandar", token: null, expectedTotal: merch + 900, customerName: "", locale: "es" });
  assert.equal(zpdf.order.shipping_cost, 900);
  ok("zonas: el cotizador y su PDF usan la misma tarifa, sin llamar a Envia");

  const zipOf = { AG: "20000", BC: "22000", BS: "23000", CM: "24000", CS: "29000", CH: "31000", CX: "06600", CO: "25000", CL: "28000", DG: "34000", EM: "50000", GT: "37000", GR: "39000", HG: "42000", JA: "44100", MI: "58000", MO: "62000", NA: "63000", NL: "64000", OA: "68000", PU: "72000", QT: "76000", QR: "77500", SL: "78000", SI: "80000", SO: "83000", TB: "86000", TM: "87000", TL: "90000", VE: "91000", YU: "97000", ZA: "98000" };
  for (const s of settings.MX_STATES) assert.equal(settings.stateFromZip(zipOf[s.code])?.code, s.code, s.name);
  assert.equal(settings.insuresShipments({ mode: "zonas", insure: false }), true);
  assert.equal("zones" in settings.configToRow(settings.DEFAULT_SHIPPING_CONFIG, false), false, "sin la 077 no se escribe la columna");
  ok("zonas: los 32 estados se reconocen por C. P. y las guías siempre llevan seguro");
}

// ===========================================================================
// 5. Guías: crear, costo cambiado, sin saldo, cancelar, recolección, rastreo
// ===========================================================================
const paidOrder = (over = {}) => ({
  id: "11111111-1111-4111-8111-111111111111",
  order_number: "ON-100",
  status: "Procesando",
  payment_status: "Pagado",
  payment_method: "Tarjeta",
  customer_name: "Ana Prueba",
  customer_email: "ana@example.com",
  customer_phone: "3312345678",
  shipping_address: "Av. Juárez 100 int 2",
  shipping_city: "Ciudad de México",
  shipping_state: "CDMX",
  shipping_zip_code: "06600",
  subtotal: 2000,
  total: 2156,
  total_pairs: 25,
  order_kind: "broquel",
  locale: "es",
  deleted_at: null,
  tracking_number: null,
  shipping_carrier: null,
  envia_carrier: "fedex",
  envia_service: "ground",
  envia_quoted_cost: 155.5,
  envia_shipment_id: null,
  envia_label_url: null,
  envia_track_url: null,
  tracking_events: null,
  ...over,
});
const DEST = { name: "Ana Prueba", phone: "3312345678", email: "ana@example.com", street: "Av. Juárez", number: "100", district: "Juárez", city: "Ciudad de México", state: "CX", postalCode: "06600", reference: "int 2" };
{
  const generated = [];
  const m = mockEnvia({
    generate: (body, json) => {
      generated.push(body);
      return json({ meta: "generate", data: [{ carrier: "fedex", service: "ground", trackingNumber: "794900000001", label: "https://s3.envia.com/labels/794900000001.pdf", trackUrl: "https://envia.com/rastreo?label=794900000001", shipmentId: 555, totalPrice: "155.50", currency: "MXN", currentBalance: 844.5 }] });
    },
    cancel: (body, json) => json({ meta: "cancel", data: { carrier: body.carrier, trackingNumber: body.trackingNumber, refundedAmount: "155.50", balanceReturned: true } }),
    pickup: (body, json) => json({ meta: "pickup", data: [{ carrier: "fedex", pickupNumber: "PRP-1", pickupDate: body.shipment.pickup.date }] }),
    track: (body, json) =>
      json({ meta: "generaltrack", data: [{ trackingNumber: body.trackingNumbers[0], status: "Delivered", trackUrl: "https://envia.com/rastreo?label=794900000001", eventHistory: [{ event: "Picked Up", description: "", location: "GDL", date: "2026-12-10 10:00:00" }, { event: "Delivered", description: "Recibió Ana", location: "CDMX", date: "2026-12-12 13:00:00" }] }] }),
  });
  const admin = fakeAdmin();
  admin.db.orders.push(paidOrder());
  const id = admin.db.orders[0].id;
  emails.length = 0;

  const rates = await actions.rateOrderLabel(admin, id, {}, deps(m));
  assert.equal(rates.ok, true);
  assert.deepEqual(rates.data.proposed, { carrier: "fedex", service: "ground" });
  assert.equal(rates.data.destination.number, "100");
  assert.equal(rates.data.destination.state, "CX");
  assert.equal(rates.data.pkg.weightKg, 0.55);
  assert.ok(rates.data.rates.find((r) => r.service === "ground_od" && !r.eligible));
  assert.equal(rates.data.insuredAmount, null);
  ok("crear guía: propone la paquetería del checkout, destino y paquete del pedido, marca las excluidas");

  // Con tarifa por zona se asegura el subtotal y cada tarifa trae el seguro aparte
  {
    const withIns = (r) => ({ ...r, totalPrice: Number(r.totalPrice) + 11.6, additionalServices: 10, taxes: ((Number(r.totalPrice) + 11.6) * 0.16) / 1.16 });
    const mz = mockEnvia({ rates: { fedex: [withIns(rate("fedex", "ground", 155.5, 4))], dhl: [rate("dhl", "express", 150, 1)] } });
    const az = fakeAdmin({ shipping: shippingRow({ mode: "zonas" }) });
    az.db.orders.push(paidOrder());
    const z = await actions.rateOrderLabel(az, id, {}, deps(mz));
    const subtotal = Math.round(Number(paidOrder().subtotal));
    assert.equal(z.data.insuredAmount, subtotal);
    assert.equal(mz.calls.find((c) => c.url.endsWith("/ship/rate/")).body.packages[0].additionalServices[0].data.amount, subtotal.toFixed(2));
    const fedex = z.data.rates.find((r) => r.carrier === "fedex");
    assert.equal(fedex.totalPrice, 167.1);
    assert.equal(fedex.insuranceCost, 11.6);
    const dhl = z.data.rates.find((r) => r.carrier === "dhl");
    assert.equal(dhl.insuranceCost, 0);
    assert.equal(dhl.eligible, false, "sin seguro no se propone");
    ok("crear guía por zona: asegura el subtotal y devuelve el seguro separado del envío");
  }

  const changed = await actions.createOrderLabel(admin, id, { carrier: "fedex", service: "ground", destination: DEST, pkg: rates.data.pkg, expectedCost: 120 }, deps(m));
  assert.equal(changed.ok, false);
  assert.equal(changed.code, "cost_changed");
  assert.equal(changed.details.cost, 155.5);
  assert.equal(generated.length, 0, "si el costo cambió no se genera (no se cobra)");
  const noNumber = await actions.createOrderLabel(admin, id, { carrier: "fedex", service: "ground", destination: { ...DEST, number: "" }, expectedCost: 155.5 }, deps(m));
  assert.equal(noNumber.ok, false);
  assert.match(noNumber.error, /número exterior/);
  ok("crear guía: con otro costo o sin número exterior no se cobra nada");

  const created = await actions.createOrderLabel(admin, id, { carrier: "fedex", service: "ground", destination: DEST, pkg: rates.data.pkg, expectedCost: 155.5 }, deps(m));
  assert.equal(created.ok, true, created.error);
  assert.equal(generated.length, 1);
  assert.equal(generated[0].shipment.service, "ground");
  assert.equal(generated[0].settings.printFormat, "PDF");
  assert.equal(generated[0].settings.printSize, "STOCK_4X6");
  assert.equal(generated[0].destination.number, "100");
  const saved = admin.db.orders[0];
  assert.equal(saved.status, "Enviado");
  assert.equal(saved.tracking_number, "794900000001");
  assert.equal(saved.shipping_carrier, "FedEx");
  assert.equal(saved.envia_label_url, "https://s3.envia.com/labels/794900000001.pdf");
  assert.equal(saved.envia_label_cost, 155.5);
  assert.equal(saved.envia_shipment_id, "555");
  assert.equal(emails.length, 1);
  assert.equal(emails[0].status, "Enviado");
  assert.equal(emails[0].tracking.url, "https://envia.com/rastreo?label=794900000001");
  assert.equal(orderTrackingUrl(saved), "https://envia.com/rastreo?label=794900000001");
  assert.match(orderTrackingUrl({ tracking_number: "123", shipping_carrier: "DHL" }), /dhl\.com/);
  ok("crear guía (generate simulado): guía y etiqueta guardadas, pedido a Enviado con correo y link de rastreo de Envia (DHL a mano de respaldo)");

  const again = await actions.createOrderLabel(admin, id, { carrier: "fedex", service: "ground", destination: DEST, expectedCost: 155.5 }, deps(m));
  assert.equal(again.ok, false);
  assert.equal(generated.length, 1, "no se generan dos guías para el mismo pedido");
  ok("crear guía: un pedido con guía activa no genera otra");

  const now = Date.UTC(2026, 11, 9, 18, 0, 0);
  const bad = await actions.scheduleOrderPickup(admin, id, { date: "2026-12-01" }, deps(m, now));
  assert.equal(bad.ok, false);
  const pk = await actions.scheduleOrderPickup(admin, id, { date: "2026-12-10", timeFrom: "10:00", timeTo: "14:00" }, deps(m, now));
  assert.equal(pk.ok, true, pk.error);
  assert.equal(pk.data.confirmation, "PRP-1");
  const pickupCall = m.calls.find((c) => c.url.endsWith("/ship/pickup/"));
  assert.equal(pickupCall.body.shipment.pickup.timeFrom, 10);
  assert.equal(pickupCall.body.shipment.pickup.timeTo, 14);
  assert.deepEqual(pickupCall.body.shipment.pickup.trackingNumbers, ["794900000001"]);
  assert.equal(admin.db.orders[0].pickup_confirmation, "PRP-1");
  ok("recolección (pickup simulado): horas enteras, guía incluida, confirmación guardada; fechas pasadas se rechazan");

  emails.length = 0;
  const tr = await actions.refreshOrderTracking(admin, id, deps(m));
  assert.equal(tr.ok, true, tr.error);
  assert.equal(tr.data.statusChanged, true);
  assert.equal(admin.db.orders[0].status, "Entregado");
  assert.equal(admin.db.orders[0].tracking_status, "Delivered");
  assert.equal(admin.db.orders[0].tracking_events.length, 2);
  assert.equal(emails.length, 1);
  assert.equal(emails[0].status, "Entregado");
  const tr2 = await actions.refreshOrderTracking(admin, id, deps(m));
  assert.equal(tr2.data.statusChanged, false);
  assert.equal(admin.db.orders[0].tracking_events.length, 2, "eventos sin duplicar");
  assert.equal(emails.length, 1, "el correo de entregado sale una sola vez");
  ok("actualizar rastreo (generaltrack simulado): Delivered → Entregado con correo, idempotente");

  // Cancelar: otro pedido Enviado
  const admin2 = fakeAdmin();
  admin2.db.orders.push(paidOrder({ status: "Enviado", tracking_number: "794900000001", shipping_carrier: "FedEx", envia_shipment_id: "555", envia_label_url: "https://x/l.pdf", envia_track_url: "https://x/t" }));
  emails.length = 0;
  const cx = await actions.cancelOrderLabel(admin2, id, deps(m));
  assert.equal(cx.ok, true, cx.error);
  assert.equal(cx.data.refundedAmount, 155.5);
  assert.equal(cx.data.balanceReturned, true);
  assert.equal(cx.data.statusReverted, true);
  const c = admin2.db.orders[0];
  assert.equal(c.status, "Procesando");
  assert.equal(c.tracking_number, null);
  assert.equal(c.envia_shipment_id, null);
  assert.equal(c.tracking_status, "Canceled");
  assert.equal(emails.length, 0, "cancelar no le escribe al cliente");
  const cancelCall = m.calls.find((x) => x.url.endsWith("/ship/cancel/"));
  assert.deepEqual(cancelCall.body, { carrier: "fedex", trackingNumber: "794900000001" });
  ok("cancelar guía (cancel simulado): reembolso informado, guía limpia y pedido de vuelta a Procesando sin correo");

  // Sin saldo
  const broke = mockEnvia({ generate: () => new Response(JSON.stringify({ meta: "error", error: { message: "Insufficient balance" } }), { status: 402 }) });
  const admin3 = fakeAdmin();
  admin3.db.orders.push(paidOrder());
  const nb = await actions.createOrderLabel(admin3, id, { carrier: "fedex", service: "ground", destination: DEST, expectedCost: 155.5 }, deps(broke));
  assert.equal(nb.ok, false);
  assert.equal(nb.httpStatus, 402);
  assert.equal(admin3.db.orders[0].status, "Procesando");
  const unpaid = fakeAdmin();
  unpaid.db.orders.push(paidOrder({ payment_status: "Pendiente" }));
  assert.equal((await actions.createOrderLabel(unpaid, id, { carrier: "fedex", service: "ground", destination: DEST, expectedCost: 155.5 }, deps(m))).ok, false);
  const no074 = fakeAdmin({ has074: false });
  no074.db.orders.push(paidOrder());
  const r074 = await actions.createOrderLabel(no074, id, { carrier: "fedex", service: "ground", destination: DEST, expectedCost: 155.5 }, deps(m));
  assert.equal(r074.code, "missing_074");
  ok("sin saldo (402) no cambia el pedido; sin pagar o sin la 074 no se crea guía");
}

// ===========================================================================
// 6. Webhook firmado
// ===========================================================================
{
  const SECRET = "a".repeat(64);
  const now = Date.UTC(2026, 11, 12, 19, 0, 0);
  const signed = (bodyObj, { ts = String(now), event = "tracking.simple", id = "shu-555-3", secret = SECRET } = {}) => {
    const rawBody = JSON.stringify(bodyObj);
    const sig = "v1=" + createHmac("sha256", secret).update(`${ts}.${event}.${rawBody}`).digest("hex");
    const h = new Map([
      ["x-webhook-event", event],
      ["x-webhook-timestamp", ts],
      ["x-webhook-signature", sig],
      ["x-webhook-id", id],
    ]);
    return { rawBody, headers: { get: (k) => h.get(k.toLowerCase()) ?? null } };
  };
  const delivered = { type: "tracking.simple", created_at: "2026-12-12T18:59:00Z", data: { shipment_id: 555, trackingNumber: "794900000001", carrier_name: "fedex", status: "Delivered", status_description: "Entregado a Ana", location: "CDMX" } };
  const m = mockEnvia();

  const noSecret = fakeAdmin();
  assert.equal((await actions.handleEnviaWebhook(noSecret, signed(delivered), deps(m, now))).status, 503);
  ok("webhook sin secreto configurado → 503 y no procesa");

  const admin = fakeAdmin({ privateSecret: SECRET });
  admin.db.orders.push(paidOrder({ status: "Enviado", tracking_number: "794900000001", shipping_carrier: "FedEx", envia_shipment_id: "555", envia_label_url: "https://x/l.pdf" }));
  emails.length = 0;

  const forged = signed(delivered, { secret: "b".repeat(64) });
  assert.equal((await actions.handleEnviaWebhook(admin, forged, deps(m, now))).status, 401);
  const tampered = signed(delivered);
  tampered.rawBody = tampered.rawBody.replace("Delivered", "Returned");
  assert.equal((await actions.handleEnviaWebhook(admin, tampered, deps(m, now))).status, 401);
  const stale = signed(delivered, { ts: String(now - 11 * 60_000) });
  assert.equal((await actions.handleEnviaWebhook(admin, stale, deps(m, now))).status, 401);
  assert.equal(admin.db.orders[0].status, "Enviado");
  assert.equal(admin.db.envia_webhook_events.length, 0);
  ok("webhook falsificado, alterado o con timestamp viejo (>10 min) → 401 sin tocar el pedido");

  const okRes = await actions.handleEnviaWebhook(admin, signed(delivered), deps(m, now));
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.delivered, true);
  assert.equal(admin.db.orders[0].status, "Entregado");
  assert.equal(admin.db.orders[0].tracking_status, "Delivered");
  assert.equal(admin.db.orders[0].tracking_events[0].description, "Entregado a Ana");
  assert.equal(emails.length, 1);
  assert.equal(emails[0].status, "Entregado");
  const dup = await actions.handleEnviaWebhook(admin, signed(delivered), deps(m, now));
  assert.equal(dup.status, 200);
  assert.equal(dup.body.duplicate, true);
  const otherId = await actions.handleEnviaWebhook(admin, signed(delivered, { id: "shu-555-4" }), deps(m, now));
  assert.equal(otherId.status, 200);
  assert.equal(emails.length, 1, "el correo de entregado sale una sola vez");
  ok("webhook firmado (secreto de admin_private_settings): Delivered → Entregado con correo; mismo X-Webhook-Id se ignora; idempotente");

  process.env.ENVIA_WEBHOOK_SECRET = "c".repeat(64);
  const envFirst = await actions.handleEnviaWebhook(admin, signed(delivered, { id: "shu-555-9" }), deps(m, now));
  assert.equal(envFirst.status, 401, "ENVIA_WEBHOOK_SECRET tiene prioridad sobre el guardado");
  const envOk = await actions.handleEnviaWebhook(admin, signed(delivered, { id: "shu-555-9", secret: "c".repeat(64) }), deps(m, now));
  assert.equal(envOk.status, 200);
  delete process.env.ENVIA_WEBHOOK_SECRET;
  const unknown = await actions.handleEnviaWebhook(admin, signed({ ...delivered, data: { ...delivered.data, trackingNumber: "999" } }, { id: "shu-1-1" }), deps(m, now));
  assert.equal(unknown.status, 200);
  assert.equal(unknown.body.reason, "unknown_tracking");
  ok("webhook: ENVIA_WEBHOOK_SECRET manda sobre la base; guía desconocida responde 200 sin hacer nada");

  // El timestamp en segundos también se acepta (por si Envia cambia)
  assert.equal(envia.verifyWebhookSignature({ secret: SECRET, timestamp: String(Math.floor(now / 1000)), event: "e", signature: "v1=" + createHmac("sha256", SECRET).update(`${Math.floor(now / 1000)}.e.{}`).digest("hex"), rawBody: "{}", now }).ok, true);
  ok("firma: timestamp en milisegundos o segundos");
}

// ===========================================================================
// Cotizador del panel: mismo total que la tienda, sin crear pedidos ni guías
// ===========================================================================
{
  const adminQuote = await import("../src/lib/orders/admin-quote.ts");
  const mk = (code, price) => ({ code, name: `Modelo ${code}`, nameEn: `Model ${code}`, photo: null, pricePerPair: price, status: "disponible" });
  globalThis.__catalog = {
    pricesAvailable: true,
    families: [{ key: "f", disponibles: [mk("BB-1", 100), mk("BB-2", 200)], proximos: [] }],
    packages: [{ pairs: 15, price: 1500, discount: 15, list: "Lista 5", photo: null, contents: { "BB-1": 15 } }],
    discountTiers: [{ minPairs: 10, percent: 15 }],
  };
  server.__resetShippingCaches();
  const m = mockEnvia();
  const admin = fakeAdmin({ shipping: shippingRow({ margin_fixed: 10 }), storeSettings: { free_shipping_from: null, standard_shipping_cost: 150, delivery_time: "3-5" } });
  const cart = { qty: { "BB-1": 6, "BB-2": 4 }, pkgs: { 15: 1 }, pack: 0 };
  // 1500 del paquete + (600 + 800) con 15 % = 2690
  const q = await adminQuote.buildAdminQuote(admin, { cart, zip: "06600" }, m.opts);
  assert.equal(q.merchandise, 2690);
  assert.equal(q.totalPairs, 25);
  assert.equal(q.shipping.source, "envia");
  const std = q.shipping.options[0];
  assert.equal(std.price, 166);
  assert.equal(std.cost, 155.5);
  assert.ok(m.calls.every((c) => c.url.endsWith("/ship/rate/") || c.url.includes("geocodes")), "solo consulta tarifas y C. P.");
  assert.equal(admin.db.orders.length, 0);
  ok("cotizador: paquete + modelos con descuento + envío; solo consulta tarifas y no crea pedidos");

  const pdf = { cart, zip: "06600", place: "Ciudad de México", carrier: "FedEx", method: "estandar", token: std.token, expectedTotal: 2856, customerName: "", locale: "en" };
  const { order } = await adminQuote.adminQuoteForPdf(admin, pdf);
  assert.equal(order.total, 2856);
  assert.equal(order.items.reduce((a, l) => a + l.subtotal, 0) + order.shipping_cost, 2856);
  await assert.rejects(adminQuote.adminQuoteForPdf(admin, { ...pdf, token: `${std.token}x` }), { code: "shipping_changed" });
  await assert.rejects(adminQuote.adminQuoteForPdf(admin, { ...pdf, expectedTotal: 2700 }), { code: "price_changed" });
  const noZip = await adminQuote.adminQuoteForPdf(admin, { ...pdf, zip: null, token: null, expectedTotal: 2690 });
  assert.equal(noZip.order.shipping_pending, true);
  assert.equal(noZip.order.total, 2690);
  ok("cotizador: el PDF suma igual que la pantalla y rechaza token alterado o total distinto; sin C. P. sale «por confirmar»");

  // Seguro: 1 % + IVA en additionalServices; dhl express no lo incluye y no se elige
  server.__resetShippingCaches();
  const ins = (r) => ({ ...r, totalPrice: Number(r.totalPrice) + 31.2, additionalServices: 26.9, taxes: ((Number(r.totalPrice) + 31.2) * 0.16) / 1.16 });
  const mi = mockEnvia({ rates: { estafeta: [ins(rate("estafeta", "express", 200, 1))], fedex: [ins(rate("fedex", "ground", 155.5, 4))], dhl: [rate("dhl", "express", 150, 1)] } });
  const qi = await adminQuote.buildAdminQuote(admin, { cart, zip: "06600", insure: true }, mi.opts);
  const [si, ei] = qi.shipping.options;
  assert.equal(mi.calls.find((c) => c.url.endsWith("/ship/rate/")).body.packages[0].additionalServices[0].data.amount, "2690.00");
  assert.equal(si.price, 197);
  assert.equal(si.insurance, 31);
  assert.equal(ei.carrier, "ESTAFETA", "no elige el servicio sin seguro aunque sea más barato");
  const pi = await adminQuote.adminQuoteForPdf(admin, { ...pdf, token: si.token, expectedTotal: 2690 + 197 });
  assert.equal(pi.insurance, 31);
  assert.equal(std.insurance, 0);
  ok("cotizador: seguro por el valor de la mercancía, desglosado en pantalla y PDF; descarta servicios que no aseguran");

  server.__resetShippingCaches();
  const down = await adminQuote.buildAdminQuote(admin, { cart, zip: "06600" }, mockEnvia({ rates: {} }).opts);
  assert.equal(down.shipping.source, "respaldo");
  assert.equal(down.shipping.options[0].price, 150);
  const badZip = await adminQuote.buildAdminQuote(admin, { cart, zip: "00000" }, m.opts);
  assert.equal(badZip.shipping.source, "cp_desconocido");
  ok("cotizador: si Envia no responde muestra la tarifa fija; C. P. inexistente → aviso");
}

console.log(`\n${n} pruebas correctas`);
