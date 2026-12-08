import { NextResponse } from "next/server";
import { guardAdmin, revalidateLocalized, revalidateCatalogPdfs, CATALOG_PATHS } from "@/lib/admin/server";
import { getStoreRules, MISSING_064 } from "@/lib/admin/store-rules";
import { isPendingOrderDays } from "@/lib/orders/cleanup";

export const dynamic = "force-dynamic";

/** Reglas de la tienda (migración 064). Solo administradores. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const rules = await getStoreRules(guard.admin);
  return NextResponse.json({
    has064: rules.has064,
    autoHideSoldOut: rules.autoHideSoldOut,
    pendingOrderDays: rules.pendingOrderDays,
  });
}

/**
 * Cambia «Desactivar solo los modelos que se agoten» (Productos › Inventario)
 * o los días para cancelar pedidos sin pagar (Pedidos). Al activar la primera,
 * los modelos disponibles ya agotados (existencia 0 con mínimo capturado) se
 * ocultan, como en el diseño; vuelven al capturar existencia.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Datos no válidos" }, { status: 400 });
  }

  const rules = await getStoreRules(admin);
  if (!rules.has064 || !rules.settingsId) {
    return NextResponse.json({ error: MISSING_064 }, { status: 409 });
  }

  const patch: Record<string, unknown> = {};
  if ("autoHideSoldOut" in body) {
    if (typeof body.autoHideSoldOut !== "boolean") {
      return NextResponse.json({ error: "Valor no válido" }, { status: 400 });
    }
    patch.auto_hide_sold_out = body.autoHideSoldOut;
  }
  if ("pendingOrderDays" in body) {
    if (!isPendingOrderDays(body.pendingOrderDays)) {
      return NextResponse.json({ error: "Elige 3, 7, 15, 30 días o Nunca" }, { status: 400 });
    }
    patch.pending_order_days = body.pendingOrderDays;
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "No hay cambios" }, { status: 400 });
  }

  const { error } = await admin.from("store_settings").update(patch).eq("id", rules.settingsId);
  if (error) {
    console.error("[admin/store-rules] guardar:", error);
    return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
  }

  let hidden: string[] = [];
  if (patch.auto_hide_sold_out === true && !rules.autoHideSoldOut) {
    const { data, error: hideError } = await admin
      .from("broquel_catalog")
      .update({ status: "oculto", sold_out_hidden_at: new Date().toISOString() })
      .eq("status", "disponible")
      .eq("stock", 0)
      .gt("stock_min", 0)
      .select("code");
    if (hideError) console.error("[admin/store-rules] ocultar agotados:", hideError);
    hidden = ((data ?? []) as { code: string }[]).map((r) => r.code);
    if (hidden.length > 0) {
      revalidateLocalized(CATALOG_PATHS);
      revalidateCatalogPdfs();
    }
  }

  const next = await getStoreRules(admin);
  return NextResponse.json({
    has064: next.has064,
    autoHideSoldOut: next.autoHideSoldOut,
    pendingOrderDays: next.pendingOrderDays,
    hidden,
  });
}
