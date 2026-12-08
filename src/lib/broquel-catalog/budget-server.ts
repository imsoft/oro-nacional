// «3 opciones por presupuesto» en el servidor: precios del día (getBroquelCatalog),
// existencias del panel y descuento de cada paquete. SOLO servidor.
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBroquelCatalog } from "./server";
import { applyDiscount } from "./discounts";
import { BUDGET_MAX_PER_MODEL, buildBudgetOptions, type BudgetPoolModel } from "./budget-options";
import type { BroquelCatalog, BroquelPackage } from "./types";

if (typeof window !== "undefined") {
  throw new Error("broquel-catalog/budget-server solo puede usarse en el servidor");
}

/** Opción calculada, lista para el panel y para el PDF. */
export interface PricedBudgetOption {
  title: string;
  contents: Record<string, number>;
  pairs: number;
  models: number;
  /** Total con el descuento del paquete (MXN) */
  total: number;
}

export interface BudgetContext {
  catalog: BroquelCatalog;
  pool: BudgetPoolModel[];
  /** true si el inventario ya se captura (algún modelo con existencia) */
  inventoryInUse: boolean;
}

/**
 * Modelos que pueden entrar en las opciones: disponibles con precio. Si ya se
 * captura el inventario, solo los que tienen existencia y hasta lo que hay;
 * si no (todo en 0), hasta 3 pares por modelo como en el diseño.
 */
export async function loadBudgetContext(admin: SupabaseClient): Promise<BudgetContext> {
  const [catalog, stockRes] = await Promise.all([
    getBroquelCatalog(),
    admin.from("broquel_catalog").select("code, stock").eq("status", "disponible"),
  ]);
  if (stockRes.error) console.error("[budget] existencias:", stockRes.error);
  const stock = new Map(((stockRes.data ?? []) as { code: string; stock: number | null }[]).map((r) => [r.code, Number(r.stock) || 0]));
  const inventoryInUse = Array.from(stock.values()).some((s) => s > 0);
  const pool: BudgetPoolModel[] = catalog.families
    .flatMap((f) => f.disponibles)
    .filter((m) => m.pricePerPair != null && m.pricePerPair > 0)
    .map((m) => ({
      code: m.code,
      price: m.pricePerPair as number,
      family: m.family,
      cap: inventoryInUse ? Math.min(BUDGET_MAX_PER_MODEL, stock.get(m.code) ?? 0) : BUDGET_MAX_PER_MODEL,
    }))
    .filter((p) => p.cap > 0);
  return { catalog, pool, inventoryInUse };
}

export const familyNamer = (catalog: BroquelCatalog) => {
  const names = new Map(catalog.families.map((f) => [f.key, f.name]));
  return (key: string) => names.get(key) ?? key;
};

/** Total de una mezcla con los precios del día y el descuento del paquete. */
export function priceBudgetOption(
  ctx: BudgetContext,
  pkg: BroquelPackage,
  title: string,
  contents: Record<string, number>
): PricedBudgetOption {
  const price = new Map(ctx.pool.map((p) => [p.code, p.price]));
  let sum = 0;
  let pairs = 0;
  for (const [code, q] of Object.entries(contents)) {
    sum += (price.get(code) ?? 0) * q;
    pairs += q;
  }
  return { title, contents, pairs, models: Object.keys(contents).length, total: applyDiscount(sum, pkg.discount) };
}

/** Arma las 3 opciones de un paquete para un presupuesto. */
export function generateBudgetOptions(ctx: BudgetContext, pkg: BroquelPackage, budget: number) {
  const result = buildBudgetOptions(pkg.pairs, budget, pkg.discount, ctx.pool, familyNamer(ctx.catalog));
  if (!result.ok) return result;
  return {
    ok: true as const,
    range: result.range,
    options: result.options.map((o) => priceBudgetOption(ctx, pkg, o.title, o.contents)),
  };
}

/**
 * Revisa una mezcla que manda el panel (para el PDF): solo modelos del pool,
 * pares enteros y el total de pares del paquete. Devuelve null si no es válida.
 */
export function validateContents(ctx: BudgetContext, pkg: BroquelPackage, raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const allowed = new Set(ctx.pool.map((p) => p.code));
  const out: Record<string, number> = {};
  let pairs = 0;
  for (const [code, value] of Object.entries(raw as Record<string, unknown>)) {
    const q = Number(value);
    if (!allowed.has(code) || !Number.isInteger(q) || q < 1 || q > 99) return null;
    out[code] = q;
    pairs += q;
  }
  return pairs === pkg.pairs ? out : null;
}
