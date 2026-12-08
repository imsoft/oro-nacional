import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { checkPricingPassword, getPricingLockState, setPricingPassword } from "@/lib/admin/pricing-lock";

export const dynamic = "force-dynamic";

/** Estado de la contraseña de Precios (sin el hash). Solo administradores. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const state = await getPricingLockState(guard.admin);
  return NextResponse.json({ has066: state.has066, custom: state.custom });
}

/** Comprueba la contraseña para desbloquear los parámetros de Precios. */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const body = await request.json().catch(() => null);
  if (!(await checkPricingPassword(guard.admin, body?.password))) {
    // Pausa corta para frenar intentos seguidos
    await new Promise((r) => setTimeout(r, 600));
    return NextResponse.json({ error: "Contraseña incorrecta" }, { status: 403 });
  }
  return NextResponse.json({ ok: true });
}

/** Cambia la contraseña de Precios (pide la actual). Requiere la migración 066. */
export async function PUT(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const body = await request.json().catch(() => null);
  const result = await setPricingPassword(guard.admin, {
    current: body?.current,
    next: body?.next,
    userId: guard.user.id,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
