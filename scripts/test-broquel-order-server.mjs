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
};

registerHooks({
  resolve(specifier, context, next) {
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
function fakeAdmin({ settings = { free_shipping_from: 3000, standard_shipping_cost: 150, delivery_time: "3-5" } } = {}) {
  const db = { orders: [], order_items: [] };
  const log = [];
  let seq = 0;
  const admin = {
    db,
    log,
    rpc: async (name) => (name === "generate_order_number" ? { data: `ON-TEST-${++seq}`, error: null } : { data: null, error: { message: "rpc" } }),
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
        const match = (r) => q.filters.every(([k, v, kind]) => (kind === "neq" ? r[k] !== v : kind === "in" ? v.includes(r[k]) : r[k] === v));
        if (q.op === "update") {
          db[table].filter(match).forEach((r) => Object.assign(r, q.payload));
          return { data: db[table].filter(match), error: null };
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

console.log(`\n${n} pruebas correctas`);
