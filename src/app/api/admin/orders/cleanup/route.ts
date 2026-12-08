import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { getStoreRules } from "@/lib/admin/store-rules";
import { cancelStaleCardOrders } from "@/lib/orders/cleanup";
import { getStripe } from "@/lib/stripe/config";

export const dynamic = "force-dynamic";

/**
 * Cancela (no borra) los pedidos con tarjeta sin pagar más viejos que los
 * días de Configuración. La llama el panel al abrir Pedidos y con el botón
 * «Cancelar vencidos». Sin la migración 064 o con «Nunca» no hace nada.
 * Solo administradores.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const rules = await getStoreRules(admin);
  if (!rules.has064 || rules.pendingOrderDays === 0) {
    return NextResponse.json({ days: rules.pendingOrderDays, has064: rules.has064, cancelled: [], skipped: [] });
  }

  const result = await cancelStaleCardOrders(admin, getStripe(), rules.pendingOrderDays);
  if (result.cancelled.length > 0) {
    console.log(`[Cleanup] ${result.cancelled.length} pedidos sin pagar cancelados:`, result.cancelled.join(", "));
  }
  return NextResponse.json({ days: rules.pendingOrderDays, has064: true, ...result });
}
