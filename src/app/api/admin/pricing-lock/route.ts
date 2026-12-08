import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { checkPricingPassword, getPricingLockState, setPricingPassword } from "@/lib/admin/pricing-lock";
import { peekRateLimit, rateLimit, retryAfterHeaders, type RateLimitCheck } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

// Intentos fallidos (desbloquear o cambiar): 5 cada 15 minutos por usuario.
const FAILED_ATTEMPTS = { limit: 5, windowSec: 15 * 60 };
const attemptsKey = (userId: string): RateLimitCheck[] => [{ key: `pricing-lock:user:${userId}`, ...FAILED_ATTEMPTS }];

/** Respuesta 429 si el usuario ya agotó sus intentos; null si puede intentar. */
async function blocked(userId: string) {
  const state = await peekRateLimit(attemptsKey(userId));
  if (state.ok) return null;
  return NextResponse.json(
    { error: "Demasiados intentos con la contraseña de precios. Espera 15 minutos e inténtalo de nuevo.", code: "rate_limited" },
    { status: 429, headers: retryAfterHeaders(state) }
  );
}

/** Estado de la contraseña de Precios (sin el hash). Solo administradores. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const state = await getPricingLockState(guard.admin);
  return NextResponse.json({ has066: state.has066, custom: state.custom, legacy: state.legacy });
}

/** Comprueba la contraseña para desbloquear los parámetros de Precios. */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const limited = await blocked(guard.user.id);
  if (limited) return limited;
  const body = await request.json().catch(() => null);
  if (!(await checkPricingPassword(guard.admin, body?.password))) {
    await rateLimit(attemptsKey(guard.user.id));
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
  const limited = await blocked(guard.user.id);
  if (limited) return limited;
  const body = await request.json().catch(() => null);
  const result = await setPricingPassword(guard.admin, {
    current: body?.current,
    next: body?.next,
    userId: guard.user.id,
  });
  if (!result.ok) {
    // 403 = la contraseña actual no es correcta: cuenta como intento fallido
    if (result.status === 403) await rateLimit(attemptsKey(guard.user.id));
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true });
}
