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

const { buildCartContext, quoteOrder, buildOrderLines, parseCheckoutCart, shippingCost, toCheckoutCatalog } = await import(
  "../src/lib/broquel-catalog/order.ts"
);
const { summarizeCart } = await import("../src/lib/broquel-catalog/cart.ts");
const { validateDiscountTiers, resolveDiscountTiers, pairDiscountPercent, DEFAULT_PAIR_DISCOUNT_TIERS, firstDiscountPairs } =
  await import("../src/lib/broquel-catalog/discounts.ts");
const {
  BROQUEL_PACKAGES,
  REFERENCE_PAIR_PRICES,
  validatePackageContents,
  isDesignContents,
  contentsPackagePrice,
  storePackagePrice,
  defaultStorePackages,
} = await import("../src/lib/broquel-catalog/packages.ts");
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
function oracle(cart, ship, tierFn = tierD) {
  const pairs = Object.values(cart.qty).reduce((a, b) => a + b, 0);
  const sub = Object.entries(cart.qty).reduce((a, [c, q]) => a + priceOf[c] * q, 0);
  const dApl = cart.pack && pairs === cart.pack ? PKDISC[cart.pack] : tierFn(pairs);
  const customTotal = Math.round(sub * (1 - dApl / 100));
  const pkgSub = Object.entries(cart.pkgs).reduce((a, [k, n]) => a + pkgPrice[k] * n, 0);
  const merch = pkgSub + customTotal;
  const charged = merch > 0 && !(ship.freeShippingFrom > 0 && merch >= ship.freeShippingFrom);
  const shipping = charged ? ship.standardCost ?? 0 : 0;
  const pending = charged && ship.standardCost == null;
  return { dApl, customTotal, pkgSub, merch, shipping, pending, total: merch + shipping };
}

// Contexto como lo arma la vista del catálogo (broquel-catalog-view.tsx)
function viewSummary(cart, tiers) {
  const models = new Map();
  for (const m of catalog.families[0].disponibles) models.set(m.code, { code: m.code, name: m.name, price: m.pricePerPair });
  const variants = new Map(catalog.packages.map((p) => [String(p.pairs), { key: String(p.pairs), pairs: p.pairs, option: 0, price: p.price, withBox: p.withBox ?? true }]));
  const byPairs = new Map(catalog.packages.map((p) => [p.pairs, p.discount]));
  return summarizeCart(cart, models, variants, (n) => byPairs.get(n) ?? 0, tiers);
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

// ---------- Escala de descuento editable (migración 064) ----------
// La escala del catálogo (store_settings.pair_discount_tiers) es la que cobra el
// servidor y la misma que ve el carrito. Una escala distinta a la del diseño:
const CUSTOM_TIERS = [
  { minPairs: 5, percent: 10 },
  { minPairs: 12, percent: 18.5 },
  { minPairs: 40, percent: 30 },
];
const customTier = (n) => (n >= 40 ? 30 : n >= 12 ? 18.5 : n >= 5 ? 10 : 0);
{
  const custom = { ...catalog, discountTiers: CUSTOM_TIERS };
  for (const ship of [SHIP_STD, SHIP_PAID, SHIP_NULL]) {
    for (const [name, cart] of cases) {
      const ctx = buildCartContext(custom, "es");
      const q = quoteOrder(cart, ctx, ship);
      const o = oracle(cart, ship, customTier);
      const label = `escala propia: ${name} [envío ${ship.standardCost ?? "por confirmar"}]`;
      assert.deepEqual(q.summary, viewSummary(cart, CUSTOM_TIERS), `${label}: el servidor no coincide con el carrito`);
      assert.equal(q.summary.discount, o.dApl, `${label}: descuento`);
      assert.equal(q.summary.customTotal, o.customTotal, `${label}: personalizado`);
      assert.equal(q.total, o.total, `${label}: total`);
      const lines = buildOrderLines(q, ctx, cart.pack);
      assert.equal(Math.round(lines.reduce((a, l) => a + l.subtotal, 0) * 100), Math.round(q.merchandise * 100), label);
    }
  }
  // Catálogo sin escala (sin la 064): la del diseño
  const ctx = buildCartContext({ ...catalog, discountTiers: undefined }, "es");
  assert.equal(quoteOrder({ qty: pick(30), pack: 0, pkgs: {} }, ctx, SHIP_STD).summary.discount, 26);
  // La página de pago recibe la escala del servidor en el catálogo compacto
  const compact = buildCartContext(catalog, "es");
  assert.deepEqual([...compact.tiers], [...DEFAULT_PAIR_DISCOUNT_TIERS]);
  n++;
  console.log("ok  escala de descuento propia: servidor, carrito y reglas independientes coinciden");
}

// Validación de la escala que guarda el panel
{
  const good = validateDiscountTiers([{ minPairs: 30, percent: 26 }, { minPairs: 10, percent: 15.555 }]);
  assert.equal(good.ok, true);
  assert.deepEqual(good.tiers, [{ minPairs: 10, percent: 15.56 }, { minPairs: 30, percent: 26 }], "se ordena y redondea");
  const badTiers = [
    [],
    null,
    "10:15",
    [{ minPairs: 10, percent: 15 }, { minPairs: 10, percent: 20 }],
    [{ minPairs: 0, percent: 15 }],
    [{ minPairs: 1001, percent: 15 }],
    [{ minPairs: 10.5, percent: 15 }],
    [{ minPairs: 10, percent: -1 }],
    [{ minPairs: 10, percent: 91 }],
    [{ minPairs: "10", percent: 15 }],
    [{ minPairs: 10, percent: NaN }],
    Array.from({ length: 11 }, (_, i) => ({ minPairs: i + 1, percent: 1 })),
  ];
  for (const b of badTiers) assert.equal(validateDiscountTiers(b).ok, false, `debería rechazar ${JSON.stringify(b)}`);
  assert.equal(validateDiscountTiers([{ minPairs: 1, percent: 0 }, { minPairs: 1000, percent: 90 }]).ok, true);
  // Respaldo: columna vacía o con basura = escala del diseño
  assert.deepEqual(resolveDiscountTiers(null), DEFAULT_PAIR_DISCOUNT_TIERS.map((t) => ({ ...t })));
  assert.deepEqual(resolveDiscountTiers([{ minPairs: 10, percent: 200 }]), DEFAULT_PAIR_DISCOUNT_TIERS.map((t) => ({ ...t })));
  // Escala del diseño: tierD
  for (let p = 0; p <= 120; p++) assert.equal(pairDiscountPercent(p), tierD(p), `tierD(${p})`);
  assert.equal(firstDiscountPairs(DEFAULT_PAIR_DISCOUNT_TIERS), 10);
  assert.equal(firstDiscountPairs([{ minPairs: 1, percent: 0 }, { minPairs: 8, percent: 5 }]), 8);
  assert.equal(firstDiscountPairs([{ minPairs: 5, percent: 0 }]), null);
  n++;
  console.log("ok  validación de la escala (orden, repetidos, 0–90 %, 1–1000 pares, máximo 10)");
}

// ---------- Envío exprés ----------
{
  const SHIP_EXP = { freeShippingFrom: 3000, standardCost: 180, expressCost: 350, deliveryTime: "3-5" };
  assert.equal(shippingCost(2999, SHIP_EXP, "express"), 350);
  assert.equal(shippingCost(9999, SHIP_EXP, "express"), 350, "el envío gratis no aplica al exprés");
  assert.equal(shippingCost(9999, SHIP_EXP, "estandar"), 0);
  assert.equal(shippingCost(0, SHIP_EXP, "express"), 0);
  // Exprés sin costo (no se ofrece): se cotiza como estándar
  assert.equal(shippingCost(2999, { ...SHIP_EXP, expressCost: null }, "express"), 180);
  assert.equal(shippingCost(2999, { ...SHIP_EXP, expressCost: 0 }, "express"), 180);
  const ctx = buildCartContext(catalog, "es");
  const cart = { qty: { "BR-2": 2 }, pack: 0, pkgs: {} };
  const qe = quoteOrder(cart, ctx, SHIP_EXP, "express");
  assert.equal(qe.shippingMethod, "express");
  assert.equal(qe.shipping, 350);
  assert.equal(qe.total, qe.merchandise + 350);
  // Estándar por confirmar, exprés con costo: el exprés no queda por confirmar
  const SHIP_PEND_EXP = { ...SHIP_NULL, expressCost: 299 };
  const qp = quoteOrder(cart, ctx, SHIP_PEND_EXP, "express");
  assert.equal(qp.shippingPending, false);
  assert.equal(qp.shipping, 299);
  const qs = quoteOrder(cart, ctx, SHIP_PEND_EXP, "estandar");
  assert.equal(qs.shippingPending, true);
  assert.equal(qs.shippingMethod, "estandar");
  // Exprés pedido sin que se ofrezca
  const qn = quoteOrder(cart, ctx, SHIP_PAID, "express");
  assert.equal(qn.shippingMethod, "estandar");
  assert.equal(qn.shipping, 180);
  n++;
  console.log("ok  envío exprés: siempre su costo, sin envío gratis; sin costo no se ofrece");
}

// ---------- Paquetes editables (migración 064) ----------
{
  // Contenido: claves, enteros, suma exacta
  const known = new Set(codes);
  assert.deepEqual(validatePackageContents(15, BROQUEL_PACKAGES[0].contents, known), {
    ok: true,
    contents: BROQUEL_PACKAGES[0].contents,
  });
  for (const p of BROQUEL_PACKAGES) {
    assert.equal(validatePackageContents(p.pairs, p.contents, known).ok, true, `paquete del diseño de ${p.pairs}`);
    assert.equal(isDesignContents(p.pairs, p.contents), true);
  }
  assert.deepEqual(validatePackageContents(3, { "BR-1": 2, "BR-2": 1, "BB-1": 0 }), {
    ok: true,
    contents: { "BR-1": 2, "BR-2": 1 },
  });
  for (const [pairs, raw, why] of [
    [3, { "BR-1": 2 }, "no suma"],
    [3, { "BR-1": 1.5, "BR-2": 1.5 }, "decimales"],
    [3, { "br-1": 3 }, "minúsculas"],
    [3, { "BR-1": -1, "BR-2": 4 }, "negativo"],
    [100, { "BR-1": 100 }, "más de 99 de un modelo"],
    [3, { "BR-1": "3" }, "texto"],
    [3, [3], "arreglo"],
    [3, null, "vacío"],
    [3, { "ZZ-404": 3 }, "clave que no existe"],
  ]) {
    assert.equal(validatePackageContents(pairs, raw, known).ok, false, why);
  }
  assert.equal(isDesignContents(15, { ...BROQUEL_PACKAGES[0].contents, "BB-2": 2 }), false);

  // Precio: el del diseño reescalado o, con contenido propio, sus modelos menos el descuento
  const price = (code) => priceOf[code] ?? null;
  assert.equal(storePackagePrice({ ...BROQUEL_PACKAGES[2] }, RATIO, price), Math.round(BROQUEL_PACKAGES[2].basePrice * RATIO));
  const own = { "BR-1": 10, "BR-2": 5 };
  const expected = Math.round((priceOf["BR-1"] * 10 + priceOf["BR-2"] * 5) * (1 - 15 / 100));
  assert.equal(contentsPackagePrice(own, 15, price), expected);
  assert.equal(storePackagePrice({ basePrice: null, contents: own, discount: 15 }, RATIO, price), expected);
  assert.equal(contentsPackagePrice({ "BX-9": 15 }, 15, price), null, "modelo sin precio: no se vende");

  // Respaldo sin la 064: los paquetes del diseño, activos y con caja
  const defaults = defaultStorePackages();
  assert.deepEqual(
    defaults.map((p) => [p.pairs, p.basePrice, p.active, p.withBox]),
    BROQUEL_PACKAGES.map((p) => [p.pairs, p.basePrice, true, true])
  );
  defaults[0].contents["BR-1"] = 99;
  assert.notEqual(BROQUEL_PACKAGES[0].contents["BR-1"], 99, "copia, no la constante");

  // Paquete quitado de la tienda: no se vende, pero su descuento sigue en el personalizado
  const sin15 = {
    ...catalog,
    packages: catalog.packages.filter((p) => p.pairs !== 15),
    packDiscounts: { ...PKDISC },
  };
  const ctx = buildCartContext(sin15, "es");
  assert.equal(ctx.variants.has("15"), false);
  assert.equal(ctx.packDiscount(15), 15);
  const full = quoteOrder({ qty: { "BR-1": 10, "BR-2": 5 }, pack: 15, pkgs: {} }, ctx, SHIP_PAID);
  assert.equal(full.summary.discount, 15);
  assert.deepEqual(quoteOrder({ qty: {}, pack: 0, pkgs: { 15: 1 } }, ctx, SHIP_PAID).unavailable, ["15"]);
  // También por toCheckoutCatalog (lo que recibe /checkout)
  const ctx2 = buildCartContext(toCheckoutCatalog(sin15), "es");
  assert.equal(ctx2.packDiscount(15), 15);
  // Paquete sin caja: el nombre de la línea no dice «con caja»
  const sinCaja = { ...catalog, packages: catalog.packages.map((p) => ({ ...p, withBox: p.pairs !== 20 })) };
  const ctx3 = buildCartContext(sinCaja, "es");
  const q3 = quoteOrder({ qty: {}, pack: 0, pkgs: { 15: 1, 20: 1 } }, ctx3, SHIP_PAID);
  const names = buildOrderLines(q3, ctx3, 0).map((l) => l.product_name);
  assert.ok(names.some((s) => /^Paquete de 15 pares .* con caja$/.test(s)), names.join(" | "));
  assert.ok(names.some((s) => /^Paquete de 20 pares/.test(s) && !/con caja/.test(s)), names.join(" | "));
  n++;
  console.log("ok  paquetes editables: contenido, precio, respaldo, quitados de la tienda y caja");
}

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
