// Prueba de la creación de pedidos y del cobro con tarjeta (src/lib/orders/broquel.ts)
// con Supabase y Stripe simulados: no toca la base de datos, Stripe ni Resend.
//
// Uso: node --no-warnings scripts/test-broquel-order-server.mjs

import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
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

// Las plantillas de correo (.tsx) y catalog-pdf.ts se transpilan con TypeScript
// (Node solo quita tipos: no convierte JSX ni propiedades en el constructor)
const ts = (await import("typescript")).default;

registerHooks({
  load(url, context, next) {
    // Textos (messages/*.json) importados sin atributo de tipo: se envuelven como módulo
    if (url.startsWith(pathToFileURL(path.join(root, "messages")).href) && url.endsWith(".json")) {
      const source = readFileSync(fileURLToPath(url), "utf8");
      return { format: "module", source: `export default ${source};`, shortCircuit: true };
    }
    // catalog-pdf.ts usa propiedades en el constructor, que Node no sabe quitar: también se transpila
    if (url.startsWith("file:") && (url.endsWith(".tsx") || url.endsWith("/catalog-pdf.ts"))) {
      const source = readFileSync(fileURLToPath(url), "utf8");
      const out = ts.transpileModule(source, {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        fileName: fileURLToPath(url),
      });
      return { format: "module", source: out.outputText, shortCircuit: true };
    }
    return next(url, context);
  },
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
      if (specifier.startsWith(".") && !/\.[cm]?[jt]sx?$/.test(specifier)) {
        try {
          return next(`${specifier}.ts`, context);
        } catch {
          return next(`${specifier}.tsx`, context);
        }
      }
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
  const db = { orders: [], order_items: [], shipping_settings: [] };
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
  // El link a meses lleva el token del pedido (sin él, /pago/[id] responde 404)
  assert.ok(order.access_token && order.access_token.length >= 32);
  assert.ok(order.payment_link_url.endsWith(`/pago/${order.id}?t=${encodeURIComponent(order.access_token)}`));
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
  assert.equal(con064.stored, true);
  const p15 = con064.packages.find((p) => p.pairs === 15);
  assert.deepEqual(
    { list: p15.list, discount: p15.discount, basePrice: p15.basePrice, models: p15.models, active: p15.active, withBox: p15.withBox, photo: p15.photo },
    { list: "Lista A", discount: 18, basePrice: null, models: 2, active: false, withBox: false, photo: BROQUEL_PACKAGES[0].photo }
  );
  const p20 = con064.packages.find((p) => p.pairs === 20);
  assert.deepEqual(p20.contents, BROQUEL_PACKAGES[1].contents, "contenido que no suma 20: el del diseño");
  // Desde la 067 las filas guardadas son la lista: un tamaño sin fila (borrado) ya no aparece
  assert.deepEqual(con064.packages.map((p) => p.pairs), [15, 20]);

  // Tabla vacía: los 5 del diseño (y el panel sabe que todavía no hay filas)
  const vacia = await catalogServer.readBroquelPackages(client({ packages: [] }));
  assert.equal(vacia.stored, false);
  assert.deepEqual(vacia.packages.map((p) => p.pairs), [15, 20, 30, 60, 90]);

  // Paquete de tamaño libre (45): ordenado por pares, sin foto ni PDF fijo y sin precio de diseño;
  // una fila no válida de otro tamaño se omite
  const extra = [
    ...rows,
    { pairs: 45, list_label: "Especial", discount: "28.00", base_price: null, contents: { "BR-1": 20, "BR-2": 25 }, with_box: true, active: true, photo_path: null, pdf_path: null, pdf_file_name: null, sort_order: 45 },
    { pairs: 7, list_label: "Mal", discount: "10.00", base_price: null, contents: { "BR-1": 6 }, with_box: true, active: true, photo_path: null, pdf_path: null, pdf_file_name: null, sort_order: 7 },
    { pairs: 1, list_label: "Mal", discount: "10.00", base_price: null, contents: { "BR-1": 1 }, with_box: true, active: true, photo_path: null, pdf_path: null, pdf_file_name: null, sort_order: 1 },
  ];
  const libres = await catalogServer.readBroquelPackages(client({ packages: [extra[2], ...extra.slice(0, 2), ...extra.slice(3)] }));
  assert.deepEqual(libres.packages.map((p) => p.pairs), [15, 20, 45]);
  const p45 = libres.packages.find((p) => p.pairs === 45);
  assert.deepEqual(
    { list: p45.list, discount: p45.discount, basePrice: p45.basePrice, models: p45.models, photo: p45.photo, pdf: p45.pdf, pdfFileName: p45.pdfFileName },
    { list: "Especial", discount: 28, basePrice: null, models: 2, photo: null, pdf: "", pdfFileName: "Paquete_45_pares_Oro_Nacional.pdf" }
  );
  ok("getPairDiscountTiers y getBroquelPackages: respaldo sin la 064 o con la tabla vacía, datos guardados y tamaño libre");
}

// 13. Pedido con un paquete de tamaño libre (45 pares) y paquete personalizado de 45
{
  const saved = globalThis.__catalog;
  const pk45 = { pairs: 45, list: "Especial", discount: 28, models: 2, photo: null, pdf: "", pdfFileName: "Paquete_45_pares_Oro_Nacional.pdf", price: 12000, pricePerPair: 267, contents: { "BR-1": 20, "BR-2": 25 }, withBox: true };
  globalThis.__catalog = { ...saved, packages: [...saved.packages, pk45], packDiscounts: { 15: 15, 20: 22, 30: 26, 45: 28, 60: 32, 90: 37 } };
  try {
    const admin = fakeAdmin();
    const cart = { qty: { "BR-1": 20, "BR-2": 15, "BB-4": 10 }, pack: 45, pkgs: { 45: 1 } };
    const { order } = await broquel.createBroquelOrder(admin, base({ cart, method: "transfer" }));
    const custom = 20 * 333 + 15 * 377 + 10 * 511; // 17425
    const customTotal = Math.round(custom * 0.72);
    assert.equal(order.total, 12000 + customTotal);
    assert.equal(order.custom_pack, 45);
    assert.equal(order.discount_percent, 28);
    assert.equal(order.total_pairs, 90);
    const pkLine = admin.db.order_items.find((i) => i.line_kind === "paquete");
    assert.deepEqual(
      { pairs: pkLine.package_pairs, qty: pkLine.quantity, price: pkLine.unit_price, sku: pkLine.product_sku, name: pkLine.product_name, image: pkLine.product_image },
      { pairs: 45, qty: 1, price: 12000, sku: "PAQ-45", name: "Paquete de 45 pares (Especial) con caja", image: null }
    );
    assert.equal(admin.db.order_items.reduce((a, i) => a + i.subtotal, 0), order.total);

    // El navegador no decide el precio: un total esperado distinto se rechaza
    await assert.rejects(
      broquel.createBroquelOrder(fakeAdmin(), base({ cart: { qty: {}, pack: 0, pkgs: { 45: 1 } }, method: "transfer", expectedTotal: 100 })),
      (e) => e.code === "price_changed"
    );

    // Paquete de 45 borrado: el paquete ya no se vende y el personalizado de 45 se cobra como libre (escala)
    globalThis.__catalog = saved;
    await assert.rejects(
      broquel.createBroquelOrder(fakeAdmin(), base({ cart, method: "transfer" })),
      (e) => e.code === "unavailable" && e.details?.unavailable?.includes("45")
    );
    const admin2 = fakeAdmin();
    const { order: libre } = await broquel.createBroquelOrder(admin2, base({ cart: { ...cart, pkgs: {} }, method: "transfer" }));
    assert.equal(libre.custom_pack, 0);
    assert.equal(libre.discount_percent, 26);
  } finally {
    globalThis.__catalog = saved;
  }
  ok("pedido con paquete de 45 pares: precio del servidor, línea PAQ-45, personalizado de 45 y paquete borrado");
}

// 14. PDF de un paquete de tamaño libre sin foto y catálogo digital con muchos paquetes
{
  const { buildPackagePdf, buildDigitalCatalogPdf } = await import("../src/lib/broquel-catalog/catalog-pdf.ts");
  const { DEFAULT_SITE_CONTACT } = await import("../src/lib/site-contact-settings.ts");
  const fam = { key: "BR", name: "Redondos", nameEn: "Round", sortDisponibles: 1, sortProximos: null, viewerShape: null, viewerDefaultCode: null, measureUnit: "mm", disponibles: [], proximos: [] };
  const mkModel = (code, price) => ({ code, name: `Modelo ${code}`, nameEn: null, family: "BR", status: "disponible", seasonLabel: null, measureLabel: "3 mm", measureMm: 3, measureApprox: false, viewerShape: null, photo: null, photoFull: null, face: null, tags: [], sortOrder: 1, pricePerPair: price });
  fam.disponibles = [mkModel("BR-1", 333), mkModel("BR-2", 377)];
  const pk = (pairs, photo = null) => ({ pairs, list: "Especial", discount: 28, models: 2, photo, pdf: "", pdfFileName: "", price: pairs * 300, pricePerPair: 300, contents: { "BR-1": pairs - 10, "BR-2": 10 }, withBox: true });
  const packages = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90].map((n) => pk(n));
  const catalog = { families: [fam], packages, counts: { disponibles: 2, proximos: 0 }, pricesAvailable: true, discountTiers: [{ minPairs: 10, percent: 15 }] };
  const models = new Map(fam.disponibles.map((m) => [m.code, { code: m.code, name: m.name, nameEn: null, family: "BR", measureLabel: m.measureLabel, photo: null, pricePerPair: m.pricePerPair }]));
  const data = { catalog, models, families: new Map([["BR", { name: "Redondos", nameEn: "Round", sort: 1 }]]), date: new Date("2026-12-08T12:00:00Z"), contact: DEFAULT_SITE_CONTACT };
  for (const locale of ["es", "en"]) {
    const bytes = await buildPackagePdf(data, locale, 45);
    assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), "%PDF-");
    const digital = await buildDigitalCatalogPdf(data, locale);
    assert.equal(Buffer.from(digital.slice(0, 5)).toString(), "%PDF-");
  }
  assert.equal(await buildPackagePdf(data, "es", 46), null, "paquete que no existe: sin PDF (la ruta responde 404)");
  ok("PDF: paquete de 45 pares sin foto (recuadro con los pares) y catálogo digital con 12 paquetes");
}

// ---------- Panel (migración 066): confirmar pago, link por correo, contraseña de Precios, contacto ----------

/** Supabase mínimo para las acciones del panel: filtros eq/neq/is y una fila por maybeSingle. */
function panelAdmin(tables) {
  const db = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.map((r) => ({ ...r }))]));
  const log = [];
  return {
    db,
    log,
    from(table) {
      const q = { table, op: "select", filters: [], payload: null, cols: "*" };
      const match = (r) =>
        q.filters.every(([k, v, kind]) => (kind === "neq" ? r[k] !== v : kind === "is" ? (r[k] ?? null) === v : r[k] === v));
      const exec = async (single) => {
        log.push({ table, op: q.op, payload: q.payload, filters: q.filters });
        if (!db[table]) return { data: null, error: { code: "PGRST205", message: `Could not find the table 'public.${table}'` } };
        if (q.op === "upsert") {
          const row = db[table].find((r) => r.id === q.payload.id);
          if (row) Object.assign(row, q.payload);
          else db[table].push({ ...q.payload });
          return { data: null, error: null };
        }
        let rows = db[table].filter(match);
        if (q.op === "update") rows.forEach((r) => Object.assign(r, q.payload));
        rows = rows.map((r) => (table === "orders" && q.cols.includes("items:order_items") ? { ...r, items: (db.order_items ?? []).filter((i) => i.order_id === r.id) } : { ...r }));
        return { data: single ? rows[0] ?? null : rows, error: null };
      };
      const chain = {
        select: (cols = "*") => ((q.cols = cols), chain),
        update: (p) => ((q.op = "update"), (q.payload = p), chain),
        upsert: (p) => ((q.op = "upsert"), (q.payload = p), exec(true)),
        eq: (k, v) => (q.filters.push([k, v, "eq"]), chain),
        neq: (k, v) => (q.filters.push([k, v, "neq"]), chain),
        is: (k, v) => (q.filters.push([k, v, "is"]), chain),
        order: () => chain,
        limit: () => chain,
        maybeSingle: () => exec(true),
        single: () => exec(true),
        then: (res, rej) => exec(false).then(res, rej),
      };
      return chain;
    },
  };
}

const ORDER_ID = "11111111-2222-4333-8444-555555555555";

// 13. «Confirmar pago» de una transferencia (Pedidos): misma lógica que el cambio de estado
{
  const { changeOrderStatus } = await import("../src/lib/orders/admin-status.ts");
  const transfer = {
    id: ORDER_ID,
    order_number: "ON-T-1",
    status: "Pendiente",
    payment_method: "Transferencia",
    payment_status: "Pendiente",
    order_kind: "broquel",
    customer_email: "ana@example.com",
    customer_name: "Ana",
    locale: "es",
    currency: "MXN",
    deleted_at: null,
  };
  const deps = () => {
    const calls = { emails: [], stock: [] };
    return {
      calls,
      deps: {
        sendStatusEmail: async (order, status, locale, note, tracking) => {
          calls.emails.push({ to: order.customer_email, status, locale, note, tracking });
          return { success: true };
        },
        applyStock: async (_admin, id) => calls.stock.push(id),
        placeholderEmail: "hola@oronacional.com",
      },
    };
  };

  // Transferencia pendiente: Procesando + Pagado, existencias y correo
  let admin = panelAdmin({ orders: [transfer] });
  let d = deps();
  let res = await changeOrderStatus(admin, { orderId: ORDER_ID, status: "Procesando", confirmPayment: true }, d.deps);
  assert.equal(res.ok, true);
  assert.equal(res.paymentConfirmed, true);
  assert.equal(admin.db.orders[0].status, "Procesando");
  assert.equal(admin.db.orders[0].payment_status, "Pagado");
  assert.deepEqual(d.calls.stock, [ORDER_ID]);
  assert.equal(d.calls.emails.length, 1);
  assert.equal(d.calls.emails[0].status, "Procesando");

  // Otra vez: ya está pagado → 409 y nada cambia
  d = deps();
  res = await changeOrderStatus(admin, { orderId: ORDER_ID, confirmPayment: true }, d.deps);
  assert.equal(res.ok, false);
  assert.equal(res.httpStatus, 409);
  assert.equal(d.calls.emails.length + d.calls.stock.length, 0);

  // Tarjeta pendiente: no se confirma a mano
  admin = panelAdmin({ orders: [{ ...transfer, payment_method: "Tarjeta" }] });
  res = await changeOrderStatus(admin, { orderId: ORDER_ID, confirmPayment: true }, deps().deps);
  assert.equal(res.httpStatus, 409);
  assert.equal(admin.db.orders[0].payment_status, "Pendiente");

  // Cancelado: hay que reabrirlo antes
  admin = panelAdmin({ orders: [{ ...transfer, status: "Cancelado" }] });
  res = await changeOrderStatus(admin, { orderId: ORDER_ID, confirmPayment: true }, deps().deps);
  assert.equal(res.httpStatus, 409);

  // Ya enviado sin cobro marcado: se marca el cobro y el estado se queda
  admin = panelAdmin({ orders: [{ ...transfer, status: "Enviado" }] });
  res = await changeOrderStatus(admin, { orderId: ORDER_ID, confirmPayment: true }, deps().deps);
  assert.equal(res.ok, true);
  assert.equal(admin.db.orders[0].status, "Enviado");
  assert.equal(admin.db.orders[0].payment_status, "Pagado");

  // Selector de estado (sin confirmPayment) sigue igual: Procesando marca pagada la transferencia
  admin = panelAdmin({ orders: [transfer] });
  d = deps();
  res = await changeOrderStatus(admin, { orderId: ORDER_ID, status: "Procesando" }, d.deps);
  assert.equal(res.paymentConfirmed, true);
  assert.equal(admin.db.orders[0].payment_status, "Pagado");

  // Correo provisional de un link: no se avisa
  admin = panelAdmin({ orders: [{ ...transfer, customer_email: "HOLA@oronacional.com" }] });
  d = deps();
  await changeOrderStatus(admin, { orderId: ORDER_ID, confirmPayment: true }, d.deps);
  assert.equal(d.calls.emails.length, 0);

  // Datos no válidos y pedido inexistente
  assert.equal((await changeOrderStatus(panelAdmin({ orders: [] }), { orderId: ORDER_ID, status: "Otro" }, deps().deps)).httpStatus, 400);
  assert.equal((await changeOrderStatus(panelAdmin({ orders: [] }), { orderId: ORDER_ID, confirmPayment: true }, deps().deps)).httpStatus, 404);
  ok("Confirmar pago: transferencia pendiente → Pagado/Procesando con existencias y correo; tarjeta, pagado y cancelado → 409");
}

// 14. Link de pago por correo y cancelación
{
  const { emailPaymentLink, cancelPaymentLink } = await import("../src/lib/payment-links/share.ts");
  const { getFinancedTotal } = await import("../src/lib/payment-links/installments.ts");
  const financed = getFinancedTotal(6000, 6);
  const now = Date.parse("2026-12-08T12:00:00Z");
  const link = {
    id: ORDER_ID,
    order_number: "ON-L-1",
    source: "payment_link",
    deleted_at: null,
    customer_name: "Por confirmar",
    customer_email: "hola@oronacional.com",
    payment_link_url: `https://www.oronacional.com/pago/${ORDER_ID}`,
    payment_link_expires_at: "2026-12-15T12:00:00Z",
    payment_link_description: "",
    stripe_checkout_session_id: null,
    total: financed.total,
    total_charged: financed.total,
    base_amount: 6000,
    currency: "MXN",
    installments_plan: 6,
    payment_status: "Pendiente",
    status: "Pendiente",
  };
  const items = [
    { order_id: ORDER_ID, product_name: "Paquete de 30 pares", quantity: 1 },
    { order_id: ORDER_ID, product_name: "Costo de financiamiento a 6 meses", quantity: 1 },
  ];
  const sent = [];
  const deps = { send: async (to, data) => (sent.push({ to, data }), { success: true }), placeholderEmail: "hola@oronacional.com", now };

  // Sin correo del cliente (provisional) y sin escribir uno: 400
  let admin = panelAdmin({ orders: [link], order_items: items });
  let res = await emailPaymentLink(admin, { orderId: ORDER_ID }, deps);
  assert.equal(res.status, 400);
  assert.equal(sent.length, 0);
  // Correo mal escrito
  assert.equal((await emailPaymentLink(admin, { orderId: ORDER_ID, email: "ana@" }, deps)).status, 400);

  // Con correo escrito: se manda con el concepto (sin el financiamiento) y el plazo
  res = await emailPaymentLink(admin, { orderId: ORDER_ID, email: " Ana@Example.com " }, deps);
  assert.deepEqual(res, { ok: true, to: "ana@example.com" });
  const mail = sent[0].data;
  assert.equal(mail.orderNumber, "ON-L-1");
  assert.equal(mail.customerName, null);
  assert.equal(mail.concept, "Paquete de 30 pares");
  assert.equal(mail.months, 6);
  assert.match(mail.totalText, /MXN$/);
  assert.equal(mail.url, link.payment_link_url);
  assert.ok(mail.monthlyText && mail.expiresText);

  // La plantilla: «meses con intereses», nunca «sin intereses»
  const { render } = await import("react-email");
  const { PaymentLinkEmail } = await import("../emails/payment-link-email.tsx");
  const html = await render(PaymentLinkEmail(mail));
  assert.match(html, /meses con intereses/);
  assert.doesNotMatch(html, /sin intereses/i);
  assert.ok(html.includes(link.payment_link_url));
  assert.ok(html.includes("33 1608 3664"), "pie con el teléfono de respaldo");

  // Correo del pedido (cliente real) sin escribir otro
  admin = panelAdmin({ orders: [{ ...link, customer_name: "Ana", customer_email: "ana@example.com" }], order_items: items });
  res = await emailPaymentLink(admin, { orderId: ORDER_ID }, deps);
  assert.equal(res.to, "ana@example.com");
  assert.equal(sent.at(-1).data.customerName, "Ana");

  // Pagado, cancelado o vencido: 409; otro id: 404; si Resend falla: 502
  for (const over of [{ payment_status: "Pagado" }, { status: "Cancelado" }, { payment_link_expires_at: "2026-12-01T00:00:00Z" }]) {
    const r = await emailPaymentLink(panelAdmin({ orders: [{ ...link, ...over }], order_items: items }), { orderId: ORDER_ID, email: "ana@example.com" }, deps);
    assert.equal(r.status, 409, JSON.stringify(over));
  }
  assert.equal((await emailPaymentLink(panelAdmin({ orders: [{ ...link, source: "web" }] }), { orderId: ORDER_ID, email: "a@b.mx" }, deps)).status, 404);
  assert.equal((await emailPaymentLink(admin, { orderId: "no-es-uuid", email: "a@b.mx" }, deps)).status, 404);
  const failing = { ...deps, send: async () => ({ success: false, error: "x" }) };
  assert.equal((await emailPaymentLink(admin, { orderId: ORDER_ID }, failing)).status, 502);

  // Cancelar: link de contado vence la sesión de Stripe y el pedido queda Cancelado
  const expired = [];
  const stripeDeps = (answer) => ({ expireCheckoutSession: async (id) => (expired.push(id), answer) });
  admin = panelAdmin({ orders: [{ ...link, stripe_checkout_session_id: "cs_test_1", installments_plan: null }] });
  res = await cancelPaymentLink(admin, { orderId: ORDER_ID }, stripeDeps("expired"));
  assert.deepEqual(res, { ok: true });
  assert.deepEqual(expired, ["cs_test_1"]);
  assert.equal(admin.db.orders[0].status, "Cancelado");
  // Ya cancelado → 409
  assert.equal((await cancelPaymentLink(admin, { orderId: ORDER_ID }, stripeDeps("expired"))).status, 409);
  // El cliente ya pagó en Stripe: no se cancela
  admin = panelAdmin({ orders: [{ ...link, stripe_checkout_session_id: "cs_test_2" }] });
  res = await cancelPaymentLink(admin, { orderId: ORDER_ID }, stripeDeps("paid"));
  assert.equal(res.status, 409);
  assert.equal(admin.db.orders[0].status, "Pendiente");
  // Link a meses (sin sesión de Checkout): solo el pedido
  admin = panelAdmin({ orders: [link] });
  expired.length = 0;
  assert.deepEqual(await cancelPaymentLink(admin, { orderId: ORDER_ID }, stripeDeps("expired")), { ok: true });
  assert.equal(expired.length, 0);
  assert.equal(admin.db.orders[0].status, "Cancelado");
  // Pagado → 409
  assert.equal((await cancelPaymentLink(panelAdmin({ orders: [{ ...link, payment_status: "Pagado" }] }), { orderId: ORDER_ID }, stripeDeps("expired"))).status, 409);
  ok("Link de pago: correo con Resend simulado (meses con intereses, destinatario, estados) y cancelación con Stripe simulado");
}

// 15. Contraseña de Precios
{
  const lock = await import("../src/lib/admin/pricing-lock.ts");
  const stored = lock.hashPassword("oro-2026");
  assert.ok(stored.startsWith("scrypt$"));
  assert.equal(lock.verifyPassword("oro-2026", stored), true);
  assert.equal(lock.verifyPassword("oro-2027", stored), false);
  assert.notEqual(lock.hashPassword("oro-2026"), stored, "sal distinta cada vez");

  // Sin la 066: vale el código inicial y no se puede cambiar
  let admin = panelAdmin({});
  assert.equal(await lock.checkPricingPassword(admin, "2487"), true);
  assert.equal(await lock.checkPricingPassword(admin, "0000"), false);
  assert.equal((await lock.setPricingPassword(admin, { current: "2487", next: "nueva-123", userId: "u1" })).status, 409);

  // Con la 066: se cambia pidiendo la actual; después el código inicial ya no sirve
  admin = panelAdmin({ admin_private_settings: [{ id: true, pricing_password_hash: null }] });
  assert.equal((await lock.getPricingLockState(admin)).custom, false);
  assert.equal((await lock.setPricingPassword(admin, { current: "mal", next: "nueva-123", userId: "u1" })).status, 403);
  assert.equal((await lock.setPricingPassword(admin, { current: "2487", next: "corta", userId: "u1" })).status, 400);
  assert.deepEqual(await lock.setPricingPassword(admin, { current: "2487", next: "nueva-123", userId: "u1" }), { ok: true });
  assert.equal((await lock.getPricingLockState(admin)).custom, true);
  assert.equal(await lock.checkPricingPassword(admin, "nueva-123"), true);
  assert.equal(await lock.checkPricingPassword(admin, "2487"), false);
  assert.equal(await lock.checkPricingPassword(admin, 2487), false);
  assert.ok(!JSON.stringify(admin.db).includes("nueva-123"), "solo se guarda el hash");
  assert.equal((await lock.getPricingLockState(admin)).legacy, false);

  // Aviso de Configuración: código de fábrica solo sin hash NI PRICING_UNLOCK_CODE
  admin = panelAdmin({ admin_private_settings: [{ id: true, pricing_password_hash: null }] });
  assert.equal((await lock.getPricingLockState(admin)).legacy, true);
  process.env.PRICING_UNLOCK_CODE = "clave-del-servidor";
  try {
    assert.equal((await lock.getPricingLockState(admin)).legacy, false);
    assert.equal(await lock.checkPricingPassword(admin, "2487"), false, "con PRICING_UNLOCK_CODE el 2487 ya no sirve");
    assert.equal(await lock.checkPricingPassword(admin, "clave-del-servidor"), true);
  } finally {
    delete process.env.PRICING_UNLOCK_CODE;
  }
  ok("contraseña de Precios: código inicial sin la 066, cambio con la actual y solo el hash guardado");
}

// 16. Datos de contacto: Configuración encima de site-contact.ts
{
  const c = await import("../src/lib/site-contact-settings.ts");
  const { SITE_CONTACT } = await import("../src/lib/site-contact.ts");
  // Sin la 066 (fila sin instagram_url): siempre los de respaldo, aunque la fila traiga otro teléfono
  assert.equal(c.resolveSiteContact({ phone: "33 9999 0000", contact_email: "x@y.mx" }), c.DEFAULT_SITE_CONTACT);
  assert.equal(c.resolveSiteContact(null), c.DEFAULT_SITE_CONTACT);
  // Con la 066 y los mismos datos de producción: nada cambia
  const same = c.resolveSiteContact({
    instagram_url: null,
    phone: "+52 33 1608 3664",
    contact_email: "hola@oronacional.com",
    address: SITE_CONTACT.fullAddress,
  });
  assert.deepEqual(same, c.DEFAULT_SITE_CONTACT);
  assert.equal(c.footerAddress(same), `${SITE_CONTACT.streetAddress}, ${SITE_CONTACT.city}, ${SITE_CONTACT.state}`);
  // Con datos nuevos
  const v = c.resolveSiteContact({
    instagram_url: "@oro.nuevo",
    facebook_url: "https://facebook.com/oronacionalgdl",
    tiktok_url: "https://evil.example.com/@x",
    phone: "33 1234 5678",
    contact_email: "ventas@oronacional.com",
    address: "Calle Nueva 1, Guadalajara",
    opening_hours: "Lunes a sábado, 10:00 a 18:00",
    opening_hours_en: "",
  });
  assert.equal(v.phone, "3312345678");
  assert.equal(v.phoneIntlDisplay, "+52 33 1234 5678");
  assert.equal(v.phoneHref, "tel:+523312345678");
  assert.equal(v.email, "ventas@oronacional.com");
  assert.equal(v.fullAddress, "Calle Nueva 1, Guadalajara");
  assert.equal(c.footerAddress(v), "Calle Nueva 1, Guadalajara");
  assert.equal(v.instagramUrl, "https://www.instagram.com/oro.nuevo/");
  assert.equal(v.instagramHandle, "@oro.nuevo");
  assert.equal(v.facebookUrl, "https://facebook.com/oronacionalgdl");
  assert.equal(v.tiktokUrl, SITE_CONTACT.tiktokUrl, "enlace de otro dominio: se queda el de respaldo");
  assert.deepEqual(v.hours, { es: "Lunes a sábado, 10:00 a 18:00", en: null });
  // Teléfono que no es de 10 dígitos: el de respaldo
  assert.equal(c.resolveSiteContact({ instagram_url: null, phone: "123" }).phone, SITE_CONTACT.phone);
  assert.equal(c.socialUrl("tiktok", "@oro.nacional0"), "https://www.tiktok.com/@oro.nacional0");
  assert.equal(c.socialUrl("instagram", "javascript:alert(1)"), null);
  ok("contacto: respaldo sin la 066, mismos datos sin cambios y redes, teléfono, correo y horario de Configuración");
}

// 17. Seguridad: límite por clave, formulario de contacto
{
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  const rl = await import("../src/lib/security/rate-limit.ts");
  rl.__resetMemoryRateLimits();
  const rule = { key: "test:ip:1.2.3.4", limit: 3, windowSec: 600 };
  for (let i = 1; i <= 3; i++) {
    const r = await rl.rateLimit([rule]);
    assert.equal(r.ok, true, `intento ${i} permitido`);
    assert.equal(r.store, "memory");
  }
  const over = await rl.rateLimit([rule]);
  assert.equal(over.ok, false, "el cuarto se rechaza");
  assert.ok(over.retryAfterSec > 0 && over.retryAfterSec <= 600);
  assert.equal(rl.retryAfterHeaders(over)["Retry-After"], String(over.retryAfterSec));
  // Otra clave no se ve afectada; con varias claves manda la que se excede
  assert.equal((await rl.rateLimit([{ ...rule, key: "test:ip:5.6.7.8" }])).ok, true);
  assert.equal((await rl.rateLimit([{ ...rule, key: "test:ip:9.9.9.9" }, rule])).ok, false);
  // peek no cuenta
  const failKey = [{ key: "test:pricing:u1", limit: 2, windowSec: 900 }];
  assert.equal((await rl.peekRateLimit(failKey)).ok, true);
  await rl.rateLimit(failKey);
  assert.equal((await rl.peekRateLimit(failKey)).ok, true);
  await rl.rateLimit(failKey);
  assert.equal((await rl.peekRateLimit(failKey)).ok, false, "tras 2 fallos queda bloqueado");

  // IP del cliente
  assert.equal(rl.getClientIp(new Headers({ "x-forwarded-for": "8.8.8.8, 10.0.0.1" })), "8.8.8.8");
  assert.equal(rl.getClientIp(new Headers({ "x-real-ip": "1.1.1.1" })), "1.1.1.1");
  assert.equal(rl.getClientIp(new Headers()), "unknown");

  // Upstash configurado: un solo pipeline INCR + EXPIRE, claves con hash; si falla, memoria
  process.env.UPSTASH_REDIS_REST_URL = "https://upstash.test/";
  process.env.UPSTASH_REDIS_REST_TOKEN = "token-de-prueba";
  const realFetch = globalThis.fetch;
  const calls = [];
  try {
    globalThis.fetch = async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return new Response(JSON.stringify([{ result: 7 }, { result: 1 }]), { status: 200 });
    };
    const r = await rl.rateLimit([{ key: "contact:email:alguien@correo.com", limit: 3, windowSec: 3600 }]);
    assert.equal(r.store, "redis");
    assert.equal(r.ok, false, "7 > 3");
    assert.equal(calls[0].url, "https://upstash.test/pipeline");
    assert.equal(calls[0].init.headers.Authorization, "Bearer token-de-prueba");
    assert.equal(calls[0].body[0][0], "INCR");
    assert.equal(calls[0].body[1][0], "EXPIRE");
    assert.ok(!JSON.stringify(calls[0].body).includes("alguien@correo.com"), "en Redis no queda el correo");

    globalThis.fetch = async () => {
      throw new Error("sin red");
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
      const fallback = await rl.rateLimit([{ key: "test:fallback", limit: 1, windowSec: 60 }]);
      assert.equal(fallback.ok, true);
      assert.equal(fallback.store, "memory", "Upstash falla: se usa memoria sin tumbar la petición");
      assert.equal((await rl.rateLimit([{ key: "test:fallback", limit: 1, windowSec: 60 }])).ok, false);
    } finally {
      console.warn = warn;
    }
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }

  // Turnstile: sin variables no se exige
  const turnstile = await import("../src/lib/security/turnstile.ts");
  assert.equal(turnstile.isTurnstileEnabled(), false);
  assert.equal(await turnstile.verifyTurnstile(undefined), true);

  // Formulario de contacto
  const contact = await import("../src/lib/contact/submission.ts");
  const base = { name: "Ana López", email: "Ana@Correo.com", phone: "33 1234 5678", topic: "topicShipping", message: "Hola", locale: "es", website: "", elapsedMs: 8000 };
  const good = contact.validateContactBody(base);
  assert.equal(good.ok, true);
  assert.equal(good.value.email, "ana@correo.com");
  assert.equal(good.value.subject, "Envíos", "el asunto sale del tema, no de texto libre");
  assert.equal(contact.validateContactBody({ ...base, topic: "Compra en evil.com" }).value.subject, "Otro tema");
  assert.equal(contact.validateContactBody({ ...base, locale: "en", topic: "topicPairs" }).value.subject.length > 0, true);
  assert.deepEqual(contact.validateContactBody({ ...base, website: "http://spam" }), { ok: false, bot: true });
  assert.deepEqual(contact.validateContactBody({ ...base, elapsedMs: 500 }), { ok: false, bot: true });
  assert.deepEqual(contact.validateContactBody({ ...base, elapsedMs: undefined }), { ok: false, bot: true });
  const bad = contact.validateContactBody({ ...base, name: "x".repeat(121), email: "no-es-correo", phone: "1".repeat(31), message: "" });
  assert.deepEqual(bad.fields, ["name", "email", "phone", "message"]);
  assert.equal(contact.validateContactBody({ ...base, message: "m".repeat(5001) }).fields[0], "message");
  assert.equal(contact.validateContactBody({ ...base, email: `${"a".repeat(250)}@b.co` }).fields[0], "email");
  // Saludo del correo de confirmación
  assert.equal(contact.greetingName("Ana López"), "Ana López");
  assert.equal(contact.greetingName("Gana dinero en https://evil.example"), "");
  assert.equal(contact.greetingName("visita www.evil.com"), "");
  assert.equal(contact.greetingName("evil.com/promo"), "");
  assert.equal(contact.greetingName("<b>hola</b>"), "");

  // El correo de confirmación escapa el nombre (react-email / React)
  const { render } = await import("react-email");
  const { ContactConfirmationEmail } = await import("../emails/contact-confirmation-email.tsx");
  const { DEFAULT_SITE_CONTACT } = await import("../src/lib/site-contact-settings.ts");
  const html = await render(ContactConfirmationEmail({ contact: DEFAULT_SITE_CONTACT, name: '<script>alert(1)</script>', locale: "es" }));
  assert.ok(!html.includes("<script>alert(1)</script>") && html.includes("&lt;script&gt;"), "el nombre va escapado");
  const noName = await render(ContactConfirmationEmail({ contact: DEFAULT_SITE_CONTACT, name: "", locale: "es" }));
  assert.ok(noName.includes("Hola,"));
  ok("seguridad: límite en memoria y Upstash (con caída a memoria), IP, Turnstile opcional, validación y trampa del contacto y correo escapado");
}

console.log(`\n${n} pruebas correctas`);
