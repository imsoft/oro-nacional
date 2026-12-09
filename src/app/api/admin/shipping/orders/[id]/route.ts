import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import {
  cancelOrderLabel,
  createOrderLabel,
  rateOrderLabel,
  refreshOrderTracking,
  scheduleOrderPickup,
  type ActionResult,
} from "@/lib/shipping/order-actions";
import { shippingDeps } from "@/lib/shipping/deps";

export const dynamic = "force-dynamic";
// Generar la guía puede tardar (Envia consulta a la paquetería)
export const maxDuration = 30;

/**
 * Guías de Envia del pedido (Pedidos › detalle). Solo administradores.
 * Cuerpo: { action: "rates" | "create" | "cancel" | "pickup" | "track", ... }.
 * «create» cobra del saldo de Envia: exige el costo que confirmó el admin
 * (expectedCost) y recotiza antes de cobrar.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const action = typeof body?.action === "string" ? body.action : "";
  const deps = shippingDeps();

  let result: ActionResult<unknown>;
  switch (action) {
    case "rates":
      result = await rateOrderLabel(guard.admin, id, { pkg: body.pkg, destination: body.destination }, deps);
      break;
    case "create":
      result = await createOrderLabel(
        guard.admin,
        id,
        {
          carrier: body.carrier,
          service: body.service,
          pkg: body.pkg,
          destination: body.destination,
          expectedCost: body.expectedCost,
        },
        deps
      );
      break;
    case "cancel":
      result = await cancelOrderLabel(guard.admin, id, deps);
      break;
    case "pickup":
      result = await scheduleOrderPickup(guard.admin, id, { date: body.date, timeFrom: body.timeFrom, timeTo: body.timeTo }, deps);
      break;
    case "track":
      result = await refreshOrderTracking(guard.admin, id, deps);
      break;
    default:
      return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
  }

  if (!result.ok) {
    return NextResponse.json({ error: result.error, code: result.code, ...result.details }, { status: result.httpStatus });
  }
  return NextResponse.json(result.data);
}
