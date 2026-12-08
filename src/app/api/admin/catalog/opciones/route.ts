import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { generateBudgetOptions, loadBudgetContext } from "@/lib/broquel-catalog/budget-server";

export const dynamic = "force-dynamic";

/**
 * Paquetes con su precio del día para la pestaña «PDFs y paquetes» del panel.
 * Solo administradores.
 */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const ctx = await loadBudgetContext(guard.admin);
  return NextResponse.json({
    packages: ctx.catalog.packages,
    pricesAvailable: ctx.catalog.pricesAvailable,
    inventoryInUse: ctx.inventoryInUse,
    poolSize: ctx.pool.length,
  });
}

/**
 * «3 opciones por presupuesto»: { pairs, budget } → tres mezclas de modelos
 * cuyo total con el descuento del paquete ronda el presupuesto. Precios y
 * descuentos se calculan aquí, con los del día. Solo administradores.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const pairs = Number(body?.pairs);
  const budget = Math.round(Number(body?.budget));
  if (!Number.isFinite(budget) || budget <= 0 || budget > 10_000_000) {
    return NextResponse.json({ error: "Escribe un presupuesto mayor a $0." }, { status: 400 });
  }

  const ctx = await loadBudgetContext(guard.admin);
  const pkg = ctx.catalog.packages.find((p) => p.pairs === pairs);
  if (!pkg) return NextResponse.json({ error: "Paquete no válido" }, { status: 400 });
  if (!ctx.catalog.pricesAvailable) {
    return NextResponse.json({ error: "No se pudieron calcular los precios del día." }, { status: 503 });
  }

  const result = generateBudgetOptions(ctx, pkg, budget);
  if (!result.ok) {
    return NextResponse.json({ error: result.error, range: result.range ?? null }, { status: 422 });
  }
  return NextResponse.json({
    pairs: pkg.pairs,
    budget,
    discount: pkg.discount,
    storePrice: pkg.price,
    range: result.range,
    options: result.options,
  });
}
