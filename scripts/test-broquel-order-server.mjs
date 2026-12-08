// Prueba de la creación de pedidos y del cobro con tarjeta (src/lib/orders/broquel.ts)
// con Supabase y Stripe simulados: no toca la base de datos, Stripe ni Resend.
//
// Uso: node --no-warnings scripts/test-broquel-order-server.mjs

import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Módulos de servidor que se reemplazan por dobles de prueba
const STUBS = {
  "@/lib/broquel-catalog/server": "export const getBroquelCatalog = async () => globalThis.__catalog;",
  "@/lib/orders/server": "export const getOrderWithItems = async (admin, id) => admin.__getOrder(id);",
  "@/lib/payment-links/server": "export const INSTALLMENT_LINK_TTL_SECONDS = 7 * 24 * 60 * 60;",
  // Regenerar páginas (next/cache) no existe fuera de Next: se anota la llamada
  "@/lib/admin/server":
    "export const CATALOG_PATHS = ['/', '/catalog']; export const revalidateLocalized = (p) => { (globalThis.__revalidated ??= []).push(p); }; export const revalidateCatalogPdfs = () => { (globalThis.__revalidated ??= []).push('pdfs'); };",
};

// Clientes reales de Supabase: nunca se cargan (server.ts del catálogo se prueba con un cliente simulado)
STUBS["@/lib/supabase/admin"] = "export const createAdminClient = () => null;";
STUBS["@/lib/supabase/client"] = "export const supabase = null;";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "./client" && context.parentURL?.endsWith("/src/lib/supabase/pricing.ts")) {
      return { url: `data:text/javascript,${encodeURIComponent(STUBS["@/lib/supabase/client"])}`, shortCircuit: true };
    }
    if (STUBS[specifier]) {
      return { url: `data:text/javascript,${encodeURIComponent(STUBS[specifier])}`, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const base = path.join(root, "src", specifier.slice(2));
      for (const ext of [".ts", ".tsx", "/index.ts"]) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
    }
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".") && !/\.[cm]?[jt]s$/.test(specifier)) return next(`${specifier}.ts`, context);
      throw error;
    }
  },
});

const broquel = await import("../src/lib/orders/broquel.ts");
const { BROQUEL_PACKAGES } = await import("../src/lib/broquel-catalog/packages.ts");
const { getFinancedTotal } = await import("../src/lib/payment-links/installments.ts");

// ---------- Catálogo simulado ----------
const mk = (code, price, status = "disponible") => ({ code, name: `Modelo ${code}`, nameEn: null, photo: `/rediseno/modelos/${code}.jpg`, pricePerPair: price, status });
globalThis.__catalog = {
  families: [{ key: "BR", disponibles: [mk("BR-1", 333), mk("BR-2", 377), mk("BB-4", 511)], proximos: [] }],
  packages: BROQUEL_PACKAGES.map((p) => ({ ...p, price: Math.round(p.basePrice) })),
  counts: { disponibles: 3, proximos: 0 },
  pricesAvailable: true,
};

// ---------- Supabase simulado ----------
function fakeAdmin({ settings = { free_shipping_from: 3000, standard_shipping_cost: 150, delivery_time: "3-5" }, rpcs = {} } = {}) {
  const db = { orders: [], order_items: [] };
  const log = [];
  let seq = 0;
  const admin = {
    db,
    log,
    rpc: async (name, args) => {
      log.push({ rpc: name, args });
      if (name === "generate_order_number") return { data: `ON-TEST-${++seq}`, error: null };
      if (rpcs[name]) return rpcs[name](args);
      return { data: null, error: { message: `Could not find the function public.${name}` } };
    },
    from(table) {
      const q = { table, op: "select", filters: [], payload: null };
      const exec = async () => {
        log.push({ ...q });
        if (table === "store_settings") return { data: settings, error: null };
        if (q.op === "insert") {
          const rows = Array.isArray(q.payload) ? q.payload : [q.payload];
          const saved = rows.map((r) => ({ id: r.id ?? `00000000-0000-4000-8000-${String(db[table].length + 1).padStart(12, "0")}`, created_at: "2026-12-07T12:00:00Z", payment_status: "Pendiente", status: "Pendiente", deleted_at: null, stripe_payment_intent_id: null, ...r }));
          db[table].push(...saved);
          return { data: Array.isArray(q.payload) ? saved : saved[0], error: null };
        }
        const match = (r) =>
          q.filters.every(([k, v, kind]) =>
            kind === "neq" ? r[k] !== v : kind === "in" ? v.includes(r[k]) : kind === "lt" ? r[k] < v : kind === "is" ? (r[k] ?? null) === v : r[k] === v
          );
        if (q.op === "update") {
          // Como PostgREST: devuelve las filas que coincidían, ya actualizadas
          const hit = db[table].filter(match);
          hit.forEach((r) => Object.assign(r, q.payload));
          return { data: hit, error: null };
        }
        if (q.op === "delete") {
          db[table] = db[table].filter((r) => !match(r));
          return { data: null, error: null };
        }
        return { data: db[table].filter(match), error: null };
      };
      const chain = {
        select: () => chain,
        insert: (p) => ((q.op = "insert"), (q.payload = p), chain),
        update: (p) => ((q.op = "update"), (q.payload = p), chain),
        delete: () => ((q.op = "delete"), chain),
        eq: (k, v) => (q.filters.push([k, v, "eq"]), chain),
        neq: (k, v) => (q.filters.push([k, v, "neq"]), chain),
        in: (k, v) => (q.filters.push([k, v, "in"]), chain),
        lt: (k, v) => (q.filters.push([k, v, "lt"]), chain),
        is: (k, v) => (q.filters.push([k, v, "is"]), chain),
        order: () => chain,
        limit: () => chain,
        single: () => exec(),
        maybeSingle: () => exec(),
        then: (res, rej) => exec().then(res, rej),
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

const customer = { name: "Ana Prueba", email: "ana@example.com", phone: "523312345678", street: "Av. Juárez 100", city: "Guadalajara", state: "Jalisco", zip: "44100" };
const base = (over) => ({ customer, locale: "es", userId: null, expectedTotal: null, plan: 1, ...over });
let n = 0;
const ok = (msg) => {
  n++;
  console.log(`ok  ${msg}`);
};

// 1. Tarjeta: libre 10 pares (15 %) + paquete 15; envío gratis (> $3,000)
{
  const admin = fakeAdmin();
  const cart = { qty: { "BR-1": 4, "BR-2": 3, "BB-4": 3 }, pack: 0, pkgs: { 15: 1 } };
  const { order } = await broquel.createBroquelOrder(admin, base({ cart, method: "card" }));
  const custom = 4 * 333 + 3 * 377 + 3 * 511; // 3996
  const customTotal = Math.round(custom * 0.85); // 3397
  const merch = Math.round(BROQUEL_PACKAGES[0].basePrice) + customTotal;
  assert.equal(order.total, merch);
  assert.equal(order.total_charged, merch);
  assert.equal(order.shipping_cost, 0);
  assert.equal(order.subtotal, merch);
  assert.equal(order.payment_method, "Tarjeta");
  assert.equal(order.source, "web");
  assert.equal(order.order_kind, "broquel");
  assert.equal(order.discount_percent, 15);
  assert.equal(order.discount_amount, custom - customTotal);
  assert.equal(order.total_pairs, 25);
  assert.equal(order.currency, "MXN");
  assert.ok(order.access_token && order.access_token.length >= 30);
  const sum = order.items.reduce((a, i) => a + i.subtotal, 0);
  assert.equal(sum, order.subtotal);
  assert.deepEqual(order.items.map((i) => i.line_kind).sort(), ["descuento", "modelo", "modelo", "modelo", "paquete"]);
  ok(`tarjeta: total ${order.total} = paquete + personalizado con 15 %, líneas suman el subtotal`);

  // Stripe simulado: el monto sale del pedido, en centavos, solo tarjeta
  const created = [];
  const stripe = {
    paymentIntents: {
      create: async (params, opts) => {
        created.push({ params, opts });
        return { id: `pi_${created.length}`, client_secret: `pi_${created.length}_secret`, status: "requires_payment_method", amount: params.amount, currency: params.currency };
      },
      retrieve: async (id) => ({ id, client_secret: `${id}_secret`, status: "requires_payment_method", amount: Math.round(order.total * 100), currency: "mxn" }),
      cancel: async () => ({}),
    },
  };
  const r1 = await broquel.ensureOrderPaymentIntent(stripe, admin, order);
  assert.equal(created.length, 1);
  assert.equal(created[0].params.amount, Math.round(merch * 100));
  assert.equal(created[0].params.currency, "mxn");
  assert.deepEqual(created[0].params.payment_method_types, ["card"]);
  assert.equal(created[0].params.metadata.orderId, order.id);
  assert.equal(created[0].opts.idempotencyKey, `broquel-${order.id}-first`);
  assert.equal(r1.clientSecret, "pi_1_secret");
  // Segunda llamada: reutiliza el PaymentIntent abierto
  const again = admin.__getOrder(order.id);
  const r2 = await broquel.ensureOrderPaymentIntent(stripe, admin, again);
  assert.equal(created.length, 1);
  assert.equal(r2.clientSecret, "pi_1_secret");
  // Pagado: no se crea otro cobro
  const r3 = await broquel.ensureOrderPaymentIntent(stripe, admin, { ...again, payment_status: "Pagado" });
  assert.equal(r3.status, "paid");
  assert.equal(created.length, 1);
  ok(`tarjeta: PaymentIntent de ${created[0].params.amount} centavos MXN, se reutiliza y no se duplica`);

  // Token
  assert.equal(broquel.tokenMatches(order, order.access_token), true);
  assert.equal(broquel.tokenMatches(order, order.access_token.slice(1)), false);
  assert.equal(broquel.tokenMatches(order, null), false);
  assert.equal(await broquel.loadBroquelOrder(admin, order.id, "x"), null);
  ok("el pedido solo se lee con su token");

  // PDF del pedido (fotos de public/rediseno)
  const { buildBroquelOrderPdf } = await import("../src/lib/orders/broquel-pdf.ts");
  const bank = { bankName: "Banco de Prueba", holder: "Oro Nacional S.A. de C.V.", clabe: "000000000000000000", accountNumber: null };
  const pdf = await buildBroquelOrderPdf({ ...again, payment_method: "Transferencia" }, bank, null);
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString(), "%PDF-");
  assert.ok(pdf.length > 20_000, "el PDF debe traer las fotos");
  if (process.env.PDF_OUT) {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(process.env.PDF_OUT, pdf);
  }
  ok(`PDF del pedido (${Math.round(pdf.length / 1024)} KB)`);
}

// 2. Transferencia con envío (< $3,000): $150 sobre la mercancía
{
  const admin = fakeAdmin();
  const { order } = await broquel.createBroquelOrder(admin, base({ cart: { qty: { "BR-2": 2 }, pack: 0, pkgs: {} }, method: "transfer" }));
  assert.equal(order.shipping_cost, 150);
  assert.equal(order.subtotal, 754);
  assert.equal(order.total, 904);
  assert.equal(order.payment_method, "Transferencia");
  assert.equal(order.discount_percent, 0);
  globalThis.__lastOrder = order;
  assert.equal(order.payment_link_url, undefined);
  await assert.rejects(
    broquel.ensureOrderPaymentIntent({ paymentIntents: {} }, admin, order),
    (e) => e.code === "not_payable"
  );
  ok("transferencia: envío $150 debajo de $3,000 y no se puede cobrar con tarjeta");

  // Costo de envío vacío en el panel: por confirmar, no se cobra
  const pendingAdmin = fakeAdmin({ settings: { free_shipping_from: 3000, standard_shipping_cost: null, delivery_time: null } });
  const { order: p } = await broquel.createBroquelOrder(pendingAdmin, base({ cart: { qty: { "BR-2": 2 }, pack: 0, pkgs: {} }, method: "transfer" }));
  assert.equal(p.shipping_cost, 0);
  assert.equal(p.shipping_pending, true);
  assert.equal(p.total, 754);
  ok("envío por confirmar (costo null): no se cobra y queda marcado");
}

// 3. Link a 6 meses con intereses
{
  const admin = fakeAdmin();
  const cart = { qty: {}, pack: 0, pkgs: { 20: 1 } };
  const { order } = await broquel.createBroquelOrder(admin, base({ cart, method: "link", plan: 6 }));
  const baseTotal = Math.round(BROQUEL_PACKAGES[1].basePrice);
  const f = getFinancedTotal(baseTotal, 6);
  assert.equal(order.total, f.total);
  assert.equal(order.total_charged, f.total);
  assert.equal(order.base_amount, baseTotal);
  assert.equal(order.installments_plan, 6);
  assert.equal(order.source, "payment_link");
  assert.equal(order.payment_method, "Link de pago");
  assert.match(order.payment_link_url, new RegExp(`/pago/${order.id}$`));
  assert.ok(order.items.some((i) => i.line_kind === "financiamiento" && i.subtotal === f.financing));
  assert.equal(Math.round(order.items.reduce((a, i) => a + i.subtotal, 0) * 100), Math.round(order.subtotal * 100));
  await assert.rejects(
    broquel.ensureOrderPaymentIntent({ paymentIntents: {} }, admin, order),
    (e) => e.code === "not_payable"
  );
  ok(`link a 6 meses: ${baseTotal} → ${f.total} (financiamiento ${f.financing}), se paga en /pago/[id]`);
}

// 4. Link de un solo pago: la página del pedido sirve de link
{
  const admin = fakeAdmin();
  const { order } = await broquel.createBroquelOrder(admin, base({ cart: { qty: { "BR-1": 1 }, pack: 0, pkgs: {} }, method: "link", plan: 1 }));
  assert.equal(order.installments_plan, null);
  assert.equal(order.source, "web");
  assert.match(order.payment_link_url, new RegExp(`/checkout/pedido/${order.id}\\?t=`));
  assert.equal(broquel.isCardPayable(order), true);
  ok("link de un solo pago: apunta a la página del pedido y se cobra con tarjeta");
}

// 5. Errores: plazo sin mínimo, precio cambiado, modelos no disponibles, carrito vacío
{
  const admin = fakeAdmin();
  await assert.rejects(
    broquel.createBroquelOrder(admin, base({ cart: { qty: { "BR-1": 1 }, pack: 0, pkgs: {} }, method: "link", plan: 12 })),
    (e) => e.code === "plan_unavailable"
  );
  await assert.rejects(
    broquel.createBroquelOrder(admin, base({ cart: { qty: { "BR-1": 1 }, pack: 0, pkgs: {} }, method: "card", expectedTotal: 100 })),
    (e) => e.code === "price_changed" && e.details.total === 483
  );
  await assert.rejects(
    broquel.createBroquelOrder(admin, base({ cart: { qty: { "BR-1": 1, "ZZ-9": 1 }, pack: 0, pkgs: {} }, method: "card" })),
    (e) => e.code === "unavailable" && e.details.unavailable.includes("ZZ-9")
  );
  await assert.rejects(
    broquel.createBroquelOrder(admin, base({ cart: { qty: {}, pack: 0, pkgs: {} }, method: "card" })),
    (e) => e.code === "empty"
  );
  assert.equal(admin.db.orders.length, 0);
  ok("errores (plazo, precio cambiado, no disponibles, vacío) no crean pedidos");
}

// 6. Sin precios del servidor no se vende
{
  const saved = globalThis.__catalog;
  globalThis.__catalog = { ...saved, pricesAvailable: false };
  await assert.rejects(
    broquel.createBroquelOrder(fakeAdmin(), base({ cart: { qty: { "BR-1": 1 }, pack: 0, pkgs: {} }, method: "card" })),
    (e) => e.code === "prices_unavailable"
  );
  globalThis.__catalog = saved;
  ok("sin precios del servidor no se crea el pedido");
}

// ---------- Reglas de la tienda (migración 064) ----------
// Ajustes con la 064 corrida (la columna auto_hide_sold_out existe)
const S064 = { free_shipping_from: 3000, standard_shipping_cost: 150, express_shipping_cost: 320, delivery_time: "3-5", auto_hide_sold_out: false, pending_order_days: 7, pair_discount_tiers: null };

// 7. Envío exprés: se cobra aunque aplique el envío gratis y se guarda el método
{
  const admin = fakeAdmin({ settings: S064 });
  const cart = { qty: { "BR-1": 4, "BR-2": 3, "BB-4": 3 }, pack: 0, pkgs: { 15: 1 } }; // > $3,000
  const { order } = await broquel.createBroquelOrder(admin, base({ cart, method: "transfer", shippingMethod: "express" }));
  assert.equal(order.shipping_method, "express");
  assert.equal(order.shipping_cost, 320);
  assert.equal(order.total, order.subtotal + 320);
  assert.equal(order.shipping_pending, false);
  const pub = broquel.toPublicOrder(order, null);
  assert.equal(pub.shippingMethod, "express");
  assert.equal(pub.tracking, null);
  // Estándar con la 064: no escribe la columna (queda el valor por omisión)
  const { order: std } = await broquel.createBroquelOrder(admin, base({ cart, method: "transfer" }));
  assert.equal(std.shipping_cost, 0);
  assert.equal("shipping_method" in std, false);
  assert.equal(broquel.toPublicOrder(std, null).shippingMethod, "estandar");
  ok("envío exprés: $320 aunque el pedido pase de $3,000, guardado en el pedido");

  // Sin la 064 (no hay auto_hide_sold_out) el exprés no se ofrece aunque tenga costo
  const old = fakeAdmin({ settings: { free_shipping_from: 3000, standard_shipping_cost: 150, express_shipping_cost: 320, delivery_time: null } });
  const ship = await broquel.getShippingSettings(old);
  assert.equal(ship.expressCost, null);
  await assert.rejects(
    broquel.createBroquelOrder(old, base({ cart: { qty: { "BR-2": 2 }, pack: 0, pkgs: {} }, method: "transfer", shippingMethod: "express" })),
    (e) => e.code === "shipping_unavailable"
  );
  // Con la 064 pero sin costo exprés (vacío o 0): tampoco
  const noExp = fakeAdmin({ settings: { ...S064, express_shipping_cost: 0 } });
  assert.equal((await broquel.getShippingSettings(noExp)).expressCost, null);
  const { order: o2 } = await broquel.createBroquelOrder(old, base({ cart: { qty: { "BR-2": 2 }, pack: 0, pkgs: {} }, method: "transfer" }));
  assert.equal(o2.shipping_cost, 150);
  assert.equal("shipping_method" in o2, false);
  ok("sin la 064 o sin costo exprés: el exprés se rechaza y el estándar sigue igual");
}

// 8. Escala de descuento del servidor
{
  const saved = globalThis.__catalog;
  globalThis.__catalog = { ...saved, discountTiers: [{ minPairs: 2, percent: 10 }] };
  const admin = fakeAdmin({ settings: S064 });
  const { order } = await broquel.createBroquelOrder(admin, base({ cart: { qty: { "BR-2": 2 }, pack: 0, pkgs: {} }, method: "transfer" }));
  assert.equal(order.discount_percent, 10);
  assert.equal(order.subtotal, Math.round(754 * 0.9));
  // El total que vio el cliente con la escala anterior ya no coincide: 409
  await assert.rejects(
    broquel.createBroquelOrder(admin, base({ cart: { qty: { "BR-2": 2 }, pack: 0, pkgs: {} }, method: "transfer", expectedTotal: 904 })),
    (e) => e.code === "price_changed"
  );
  globalThis.__catalog = saved;
  ok("el cobro usa la escala de descuento del servidor (2 pares → 10 %)");
}

// 9. Existencia: se descuenta una vez por pedido y se ocultan los agotados
{
  const { applyBroquelOrderStock } = await import("../src/lib/orders/stock.ts");
  globalThis.__revalidated = [];
  let calls = 0;
  const admin = fakeAdmin({
    rpcs: {
      apply_broquel_order_stock: ({ p_order_id }) => {
        calls++;
        assert.equal(p_order_id, "o-1");
        // Segunda llamada: el pedido ya descontó (stock_applied_at), no regresa filas
        return calls === 1
          ? { data: [{ r_code: "BR-1", r_stock: 0, r_hidden: true }, { r_code: "BR-2", r_stock: 7, r_hidden: false }], error: null }
          : { data: [], error: null };
      },
    },
  });
  const first = await applyBroquelOrderStock(admin, "o-1");
  assert.deepEqual(first, [{ code: "BR-1", stock: 0, hidden: true }, { code: "BR-2", stock: 7, hidden: false }]);
  assert.deepEqual(globalThis.__revalidated, [["/", "/catalog"], "pdfs"]);
  const second = await applyBroquelOrderStock(admin, "o-1");
  assert.deepEqual(second, []);
  assert.equal(globalThis.__revalidated.length, 2);
  // Sin la 064 la función no existe: no truena, no descuenta
  globalThis.__revalidated = [];
  const missing = await applyBroquelOrderStock(fakeAdmin(), "o-1");
  assert.deepEqual(missing, []);
  assert.deepEqual(globalThis.__revalidated, []);
  ok("existencia: se descuenta una sola vez, regenera el catálogo si se ocultó algo y sin la 064 no hace nada");
}

// 10. Pedidos con tarjeta sin pagar: se cancelan (no se borran) después de N días
{
  const { cancelStaleCardOrders, staleCutoff } = await import("../src/lib/orders/cleanup.ts");
  const now = new Date("2026-12-08T12:00:00Z");
  const daysAgo = (d) => new Date(now.getTime() - d * 86400000).toISOString();
  const admin = fakeAdmin();
  const row = (id, over) => ({ id, order_number: `ON-${id}`, status: "Pendiente", payment_method: "Tarjeta", payment_status: "Pendiente", source: "web", deleted_at: null, stripe_payment_intent_id: null, created_at: daysAgo(10), ...over });
  admin.db.orders.push(
    row("a"), // vencido, sin PaymentIntent
    row("b", { stripe_payment_intent_id: "pi_open" }), // vencido, PI abierto: se cancela en Stripe
    row("c", { stripe_payment_intent_id: "pi_paid" }), // Stripe dice que ya se pagó: no se toca
    row("d", { created_at: daysAgo(3) }), // reciente
    row("e", { payment_method: "Transferencia" }), // transferencia: no
    row("f", { source: "payment_link" }), // enlace del admin: no
    row("g", { payment_status: "Pagado", status: "Procesando" }), // pagado: no
    row("h", { payment_status: "Fallido" }) // tarjeta rechazada y abandonada: sí
  );
  const canceledPis = [];
  const stripe = {
    paymentIntents: {
      retrieve: async (id) => ({ id, status: id === "pi_paid" ? "succeeded" : "requires_payment_method" }),
      cancel: async (id) => (canceledPis.push(id), { id, status: "canceled" }),
    },
  };
  const res = await cancelStaleCardOrders(admin, stripe, 7, now);
  assert.deepEqual(res.cancelled.sort(), ["ON-a", "ON-b", "ON-h"]);
  assert.deepEqual(res.skipped, ["ON-c"]);
  assert.deepEqual(canceledPis, ["pi_open"]);
  const st = Object.fromEntries(admin.db.orders.map((o) => [o.id, o.status]));
  assert.deepEqual(st, { a: "Cancelado", b: "Cancelado", c: "Pendiente", d: "Pendiente", e: "Pendiente", f: "Pendiente", g: "Procesando", h: "Cancelado" });
  assert.equal(admin.db.orders.length, 8, "no se borra nada");
  assert.ok(!admin.log.some((q) => q.op === "delete"), "no hay borrados");
  assert.equal(staleCutoff(7, now), daysAgo(7));
  // «Nunca» y valores raros no hacen nada; sin Stripe, los que tienen PaymentIntent se saltan
  assert.deepEqual(await cancelStaleCardOrders(fakeAdmin(), stripe, 0, now), { cancelled: [], skipped: [] });
  assert.deepEqual(await cancelStaleCardOrders(fakeAdmin(), stripe, 5, now), { cancelled: [], skipped: [] });
  const noStripe = fakeAdmin();
  noStripe.db.orders.push(row("x", { stripe_payment_intent_id: "pi_x" }));
  assert.deepEqual(await cancelStaleCardOrders(noStripe, null, 3, now), { cancelled: [], skipped: ["ON-x"] });
  ok("pedidos con tarjeta sin pagar: solo se cancelan los vencidos de la tienda; nada se borra");
}

// 11. Guía de envío (DHL)
{
  const { trackingUrl, normalizeTrackingNumber, normalizeCarrier } = await import("../src/lib/orders/tracking.ts");
  assert.equal(trackingUrl("DHL", "1234 567 890"), "https://www.dhl.com/mx-es/home/rastreo.html?tracking-id=1234567890");
  assert.equal(trackingUrl(null, "JD0146"), "https://www.dhl.com/mx-es/home/rastreo.html?tracking-id=JD0146");
  assert.equal(trackingUrl("Estafeta", "123"), null);
  assert.equal(trackingUrl("DHL", ""), null);
  assert.equal(normalizeTrackingNumber("  <b>12-34</b> "), "b12-34b");
  assert.equal(normalizeTrackingNumber(42), null);
  assert.equal(normalizeCarrier(""), "DHL");
  const pub = broquel.toPublicOrder({ ...globalThis.__lastOrder, tracking_number: "99887766", shipping_carrier: "DHL" }, null);
  assert.deepEqual(pub.tracking, { number: "99887766", carrier: "DHL", url: "https://www.dhl.com/mx-es/home/rastreo.html?tracking-id=99887766" });
  const { buildBroquelOrderPdf } = await import("../src/lib/orders/broquel-pdf.ts");
  const pdf = await buildBroquelOrderPdf({ ...globalThis.__lastOrder, shipping_method: "express", tracking_number: "99887766", shipping_carrier: "DHL" }, null, null);
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString(), "%PDF-");
  ok("guía DHL: número limpio y link de rastreo (también en el PDF con envío exprés)");
}

// 12. Getters del servidor: escala y paquetes, con y sin la 064
{
  const catalogServer = await import("../src/lib/broquel-catalog/server.ts");
  const { DEFAULT_PAIR_DISCOUNT_TIERS } = await import("../src/lib/broquel-catalog/discounts.ts");
  const client = ({ settings = {}, packages = null, packagesError = null } = {}) => ({
    from(table) {
      const q = {
        select: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: settings, error: null }),
        then: (resolve) =>
          resolve(table === "broquel_packages" ? { data: packages, error: packagesError } : { data: null, error: null }),
      };
      return q;
    },
  });
  const missing = { code: "PGRST205", message: "Could not find the table 'public.broquel_packages'" };

  // Sin la 064: escala y paquetes del diseño
  assert.deepEqual(await catalogServer.getPairDiscountTiers(client()), DEFAULT_PAIR_DISCOUNT_TIERS);
  const sin064 = await catalogServer.readBroquelPackages(client({ packagesError: missing }));
  assert.equal(sin064.hasTable, false);
  assert.deepEqual(
    sin064.packages.map((p) => [p.pairs, p.basePrice, p.active]),
    BROQUEL_PACKAGES.map((p) => [p.pairs, p.basePrice, true])
  );
  assert.equal((await catalogServer.getBroquelPackages(client({ packagesError: missing }))).length, 5);

  // Con la 064: escala guardada (ordenada) y paquetes editados; uno no válido cae al del diseño
  const tiers = await catalogServer.getPairDiscountTiers(
    client({ settings: { pair_discount_tiers: [{ minPairs: 50, percent: 30 }, { minPairs: 5, percent: 10 }] } })
  );
  assert.deepEqual(tiers, [{ minPairs: 5, percent: 10 }, { minPairs: 50, percent: 30 }]);
  const rows = [
    { pairs: 15, list_label: "Lista A", discount: "18.00", base_price: null, contents: { "BR-1": 10, "BR-2": 5 }, with_box: false, active: false, photo_path: null, pdf_path: null, pdf_file_name: null, sort_order: 1 },
    { pairs: 20, list_label: "Lista 4", discount: "22.00", base_price: "5774.14", contents: { "BR-1": 3 }, with_box: true, active: true, photo_path: null, pdf_path: null, pdf_file_name: null, sort_order: 2 },
  ];
  const con064 = await catalogServer.readBroquelPackages(client({ packages: rows }));
  assert.equal(con064.hasTable, true);
  const p15 = con064.packages.find((p) => p.pairs === 15);
  assert.deepEqual(
    { list: p15.list, discount: p15.discount, basePrice: p15.basePrice, models: p15.models, active: p15.active, withBox: p15.withBox, photo: p15.photo },
    { list: "Lista A", discount: 18, basePrice: null, models: 2, active: false, withBox: false, photo: BROQUEL_PACKAGES[0].photo }
  );
  const p20 = con064.packages.find((p) => p.pairs === 20);
  assert.deepEqual(p20.contents, BROQUEL_PACKAGES[1].contents, "contenido que no suma 20: el del diseño");
  assert.deepEqual(con064.packages.map((p) => p.pairs), [15, 20, 30, 60, 90]);
  ok("getPairDiscountTiers y getBroquelPackages: respaldo sin la 064 y datos guardados con ella");
}

console.log(`\n${n} pruebas correctas`);
