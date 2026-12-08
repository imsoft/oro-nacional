import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import type { AdminBadges } from "@/lib/admin/types";

export const dynamic = "force-dynamic";

/**
 * Contadores del menú del panel. Cada consulta falla por separado (p. ej. si
 * una migración no se ha corrido) y en ese caso cuenta 0.
 */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const [toShip, toConfirm, leads, stock] = await Promise.all([
    // Pagados por enviar
    admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .is("deleted_at", null)
      .eq("status", "Procesando"),
    // Transferencias que esperan confirmación (tarjeta y link esperan al cliente)
    admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .is("deleted_at", null)
      .eq("status", "Pendiente")
      .eq("payment_method", "Transferencia")
      .neq("payment_status", "Pagado"),
    admin.from("catalog_leads").select("id", { count: "exact", head: true }).eq("status", "nuevo"),
    admin.from("broquel_catalog").select("stock, stock_min, status").neq("status", "oculto"),
  ]);

  const lowStock = ((stock.data ?? []) as { stock: number; stock_min: number }[]).filter(
    (m) => m.stock_min > 0 && m.stock <= m.stock_min
  ).length;

  const body: AdminBadges = {
    ordersToAttend: (toShip.count ?? 0) + (toConfirm.count ?? 0),
    newLeads: leads.count ?? 0,
    lowStock,
  };
  return NextResponse.json(body);
}
