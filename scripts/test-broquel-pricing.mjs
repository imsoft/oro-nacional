// Prueba del cobro del catálogo de broqueles (etapa 2).
//
// Compara la cotización del servidor (src/lib/broquel-catalog/order.ts, la que
// usa /api/pedidos) contra:
//   1. el resumen del carrito (summarizeCart, el mismo que ve el cliente), y
//   2. una implementación independiente de las reglas del diseño
//      (tierD, descuento del paquete personalizado solo si está completo,
//      redondeo a pesos, paquetes sin escala, envío gratis desde un monto).
// También revisa que las líneas del pedido sumen la mercancía y la validación
// del carrito que manda el navegador. No toca la base de datos ni Stripe.
//
// Uso: node scripts/test-broquel-pricing.mjs   (Node 23.6+ o 22.18+, quita tipos solo)

import { registerHooks } from "node:module";
import assert from "node:assert/strict";

// Los módulos de src importan rutas relativas sin extensión (estilo bundler)
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".") && !/\.[cm]?[jt]s$/.test(specifier)) return next(`${specifier}.ts`, context);
      throw error;
    }
  },
});

const { buildCartContext, quoteOrder, buildOrderLines, parseCheckoutCart, shippingCost } = await import(
  "../src/lib/broquel-catalog/order.ts"
);
const { summarizeCart } = await import("../src/lib/broquel-catalog/cart.ts");
const { BROQUEL_PACKAGES, REFERENCE_PAIR_PRICES } = await import("../src/lib/broquel-catalog/packages.ts");
const { getFinancedTotal } = await import("../src/lib/payment-links/installments.ts");

// ---------- Catálogo de prueba ----------
// Precios por par de referencia con un ajuste para que no sean "redondos"
const codes = Object.keys(REFERENCE_PAIR_PRICES);
const model = (code, i) => ({
  code,
  name: `Modelo ${code}`,
  nameEn: `Model ${code}`,
  family: code.split("-")[0],
  status: "disponible",
  seasonLabel: null,
  measureLabel: null,
  measureMm: null,
  measureApprox: false,
  viewerShape: null,
  photo: `/rediseno/modelos/${code}.jpg`,
  photoFull: null,
  face: null,
  tags: [],
  sortOrder: i,
  pricePerPair: Math.round(REFERENCE_PAIR_PRICES[code] * 1.037),
});
const RATIO = 1.037;
const catalog = {
  families: [
    {
      key: "ALL",
      name: "Todos",
      nameEn: null,
      sortDisponibles: 1,
      sortProximos: null,
      viewerShape: null,
      viewerDefaultCode: null,
      measureUnit: "mm",
      disponibles: codes.map(model),
      proximos: [{ ...model("BX-9", 999), status: "proximo", pricePerPair: null }],
    },
  ],
  packages: BROQUEL_PACKAGES.map((p) => {
    const price = Math.round(p.basePrice * RATIO);
    return { ...p, price, pricePerPair: Math.round(price / p.pairs) };
  }),
  counts: { disponibles: codes.length, proximos: 1 },
  pricesAvailable: true,
};
const priceOf = Object.fromEntries(catalog.families[0].disponibles.map((m) => [m.code, m.pricePerPair]));
const pkgPrice = Object.fromEntries(catalog.packages.map((p) => [String(p.pairs), p.price]));
const PKDISC = { 15: 15, 20: 22, 30: 26, 60: 32, 90: 37 };

// ---------- Reglas del diseño, escritas aparte ----------
const tierD = (n) => (n >= 90 ? 37 : n >= 60 ? 32 : n >= 30 ? 26 : n >= 20 ? 22 : n >= 10 ? 15 : 0);
function oracle(cart, ship) {
  const pairs = Object.values(cart.qty).reduce((a, b) => a + b, 0);
  const sub = Object.entries(cart.qty).reduce((a, [c, q]) => a + priceOf[c] * q, 0);
  const dApl = cart.pack && pairs === cart.pack ? PKDISC[cart.pack] : tierD(pairs);
  const customTotal = Math.round(sub * (1 - dApl / 100));
  const pkgSub = Object.entries(cart.pkgs).reduce((a, [k, n]) => a + pkgPrice[k] * n, 0);
  const merch = pkgSub + customTotal;
  const charged = merch > 0 && !(ship.freeShippingFrom > 0 && merch >= ship.freeShippingFrom);
  const shipping = charged ? ship.standardCost ?? 0 : 0;
  const pending = charged && ship.standardCost == null;
  return { dApl, customTotal, pkgSub, merch, shipping, pending, total: merch + shipping };
}

// Contexto como lo arma la vista del catálogo (broquel-catalog-view.tsx)
function viewSummary(cart) {
  const models = new Map();
  for (const m of catalog.families[0].disponibles) models.set(m.code, { code: m.code, name: m.name, price: m.pricePerPair });
  const variants = new Map(catalog.packages.map((p) => [String(p.pairs), { key: String(p.pairs), pairs: p.pairs, option: 0, price: p.price }]));
  const byPairs = new Map(catalog.packages.map((p) => [p.pairs, p.discount]));
  return summarizeCart(cart, models, variants, (n) => byPairs.get(n) ?? 0);
}

const pick = (n, start = 0, per = 1) => {
  const qty = {};
  let left = n;
  for (let i = start; left > 0; i++) {
    const q = Math.min(per, left);
    qty[codes[i % codes.length]] = (qty[codes[i % codes.length]] || 0) + q;
    left -= q;
  }
  return qty;
};

const SHIP_STD = { freeShippingFrom: 3000, standardCost: 0, deliveryTime: "3-5" }; // valores actuales de producción
const SHIP_PAID = { freeShippingFrom: 3000, standardCost: 180, deliveryTime: "3-5" };
// Costo vacío en el panel = por confirmar: no se cobra y se marca
const SHIP_NULL = { freeShippingFrom: 3000, standardCost: null, deliveryTime: null };

const cases = [
  ["solo paquete 15", { qty: {}, pack: 0, pkgs: { 15: 1 } }],
  ["paquetes 20 + 90 x2", { qty: {}, pack: 0, pkgs: { 20: 1, 90: 2 } }],
  ["personalizado 15 completo", { qty: pick(15), pack: 15, pkgs: {} }],
  ["personalizado 20 completo", { qty: pick(20, 3, 2), pack: 20, pkgs: {} }],
  ["personalizado 30 completo", { qty: pick(30, 5, 3), pack: 30, pkgs: {} }],
  ["personalizado 60 completo", { qty: pick(60, 1, 4), pack: 60, pkgs: {} }],
  ["personalizado 90 completo", { qty: pick(90, 7, 5), pack: 90, pkgs: {} }],
  ["personalizado 30 incompleto (25 → escala 22 %)", { qty: pick(25), pack: 30, pkgs: {} }],
  ["personalizado 20 incompleto (9 → sin descuento)", { qty: pick(9), pack: 20, pkgs: {} }],
  ["pedido libre 1 par (envío con costo)", { qty: { "BR-2": 1 }, pack: 0, pkgs: {} }],
  ["pedido libre 9 pares (0 %)", { qty: pick(9), pack: 0, pkgs: {} }],
  ["pedido libre 10 pares (15 %)", { qty: pick(10), pack: 0, pkgs: {} }],
  ["pedido libre 19 pares (15 %)", { qty: pick(19, 2), pack: 0, pkgs: {} }],
  ["pedido libre 29 pares (22 %)", { qty: pick(29, 2, 3), pack: 0, pkgs: {} }],
  ["pedido libre 59 pares (26 %)", { qty: pick(59, 0, 2), pack: 0, pkgs: {} }],
  ["pedido libre 89 pares (32 %)", { qty: pick(89, 4, 7), pack: 0, pkgs: {} }],
  ["pedido libre 250 pares (37 %)", { qty: pick(250, 0, 9), pack: 0, pkgs: {} }],
  ["mixto: paquete 30 + libre 12", { qty: pick(12, 9), pack: 0, pkgs: { 30: 1 } }],
  ["mixto: paquetes 15 x3 + personalizado 60", { qty: pick(60, 2, 6), pack: 60, pkgs: { 15: 3 } }],
  ["mixto: paquete 60 + libre 5 (los paquetes no cuentan para la escala)", { qty: pick(5), pack: 0, pkgs: { 60: 1 } }],
];

let n = 0;
for (const ship of [SHIP_STD, SHIP_PAID, SHIP_NULL]) {
  for (const [name, cart] of cases) {
    const ctx = buildCartContext(catalog, "es");
    const q = quoteOrder(cart, ctx, ship);
    const o = oracle(cart, ship);
    const v = viewSummary(cart);
    const label = `${name} [envío ${ship.standardCost ?? "por confirmar"}]`;
    assert.deepEqual(q.summary, v, `${label}: el servidor no coincide con el carrito`);
    assert.equal(q.summary.discount, o.dApl, `${label}: descuento`);
    assert.equal(q.summary.customTotal, o.customTotal, `${label}: personalizado`);
    assert.equal(q.summary.packageSubtotal, o.pkgSub, `${label}: paquetes`);
    assert.equal(q.merchandise, o.merch, `${label}: mercancía`);
    assert.equal(q.shipping, o.shipping, `${label}: envío`);
    assert.equal(q.shippingPending, o.pending, `${label}: envío por confirmar`);
    assert.equal(q.total, o.total, `${label}: total`);
    assert.deepEqual(q.unavailable, [], `${label}: nada debe faltar`);
    const lines = buildOrderLines(q, ctx, cart.pack);
    const sum = lines.reduce((a, l) => a + l.subtotal, 0);
    assert.equal(Math.round(sum * 100), Math.round(q.merchandise * 100), `${label}: las líneas no suman la mercancía`);
    for (const l of lines) {
      if (l.line_kind === "descuento") assert.ok(l.subtotal < 0);
      else assert.equal(l.subtotal, l.unit_price * l.quantity, `${label}: línea ${l.product_name}`);
    }
    n++;
    console.log(`ok  ${label.padEnd(78)} total ${String(q.total).padStart(9)}  desc ${q.summary.discount}%`);
  }
}

// Modelos que ya no se venden o próximos: el servidor los marca y no cobra
{
  const ctx = buildCartContext(catalog, "es");
  const q = quoteOrder({ qty: { "BR-2": 3, "BX-9": 2, "NOPE-1": 1 }, pack: 0, pkgs: { 45: 1 } }, ctx, SHIP_STD);
  assert.deepEqual(q.unavailable.sort(), ["45", "BX-9", "NOPE-1"].sort());
  n++;
  console.log("ok  modelos próximos, inexistentes y paquetes desconocidos se rechazan");
}

// Envío: gratis desde el monto, costo estándar debajo
assert.equal(shippingCost(2999, SHIP_PAID), 180);
assert.equal(shippingCost(3000, SHIP_PAID), 0);
assert.equal(shippingCost(0, SHIP_PAID), 0);
assert.equal(shippingCost(500, { freeShippingFrom: null, standardCost: 99.5 }), 99.5);
n++;
console.log("ok  envío gratis desde el monto configurado");

// Validación del carrito del navegador
const bad = [
  null,
  { qty: { "BR-2": 1 }, pkgs: {}, pack: 25 },
  { qty: { "BR-2": -1 }, pkgs: {}, pack: 0 },
  { qty: { "BR-2": 1.5 }, pkgs: {}, pack: 0 },
  { qty: { "BR-2": 1000 }, pkgs: {}, pack: 0 },
  { qty: { "BR-2": "3" }, pkgs: {}, pack: 0 },
  { qty: { "<script>": 1 }, pkgs: {}, pack: 0 },
  { qty: {}, pkgs: { 15: 51 }, pack: 0 },
  { qty: [], pkgs: {}, pack: 0 },
];
for (const b of bad) assert.equal(parseCheckoutCart(b).ok, false, `debería rechazar ${JSON.stringify(b)}`);
assert.deepEqual(parseCheckoutCart({ qty: {}, pkgs: {}, pack: 0 }), { ok: false, error: "empty" });
assert.deepEqual(parseCheckoutCart({ qty: { "BR-2": 2, "BB-1": 0 }, pkgs: { 15: 1 }, pack: 15 }), {
  ok: true,
  cart: { qty: { "BR-2": 2 }, pkgs: { 15: 1 }, pack: 15 },
});
n++;
console.log("ok  validación del carrito que manda el navegador");

// Meses con intereses: mínimos $300 / $600 / $1,200 sobre el total financiado
assert.equal(getFinancedTotal(280, 3).meetsMinimum, false);
assert.equal(getFinancedTotal(290, 3).meetsMinimum, true); // 290 / (1 − 0.05 × 1.16) = 307.86
assert.equal(getFinancedTotal(540, 6).meetsMinimum, false); // 591.46
assert.equal(getFinancedTotal(1100, 12).meetsMinimum, true); // 1100 / (1 − 0.125 × 1.16) = 1286.55
assert.equal(getFinancedTotal(1000, 12).meetsMinimum, false);
n++;
console.log("ok  mínimos de meses con intereses");

console.log(`\n${n} pruebas correctas`);
