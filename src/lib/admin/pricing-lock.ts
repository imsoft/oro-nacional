// Contraseña de Precios (Panel.dc.html: «Contraseña de precios», distinta a
// la de entrada al panel) — SOLO servidor.
//
// Desbloquea los parámetros de las calculadoras. Se guarda solo el hash
// (scrypt) en admin_private_settings (migración 066), tabla que únicamente
// lee el service role. Sin la 066, o mientras no se cambie, vale el código
// inicial: PRICING_UNLOCK_CODE del servidor y, solo si tampoco existe, el que
// ya usaba el panel (LEGACY_CODE). En ese último caso Configuración avisa que
// conviene cambiarla. Los intentos fallidos tienen límite por usuario
// (/api/admin/pricing-lock).
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

if (typeof window !== "undefined") {
  throw new Error("pricing-lock solo puede usarse en el servidor");
}

/** Código del panel anterior (estaba escrito en el navegador); ahora solo vive aquí. */
const LEGACY_CODE = "2487";

export const PASSWORD_LIMITS = { min: 6, max: 100 } as const;

const envCode = () => process.env.PRICING_UNLOCK_CODE?.trim() || "";
const initialCode = () => envCode() || LEGACY_CODE;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [kind, salt64, hash64] = stored.split("$");
  if (kind !== "scrypt" || !salt64 || !hash64) return false;
  const expected = Buffer.from(hash64, "base64");
  const actual = scryptSync(password, Buffer.from(salt64, "base64"), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Compara textos en tiempo constante (código inicial). Se comparan sus SHA-256
 * para que ni el largo del código se filtre por el tiempo de respuesta.
 */
function sameText(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

export interface PricingLockState {
  /** ¿Ya existe admin_private_settings (migración 066)? */
  has066: boolean;
  /** ¿Se cambió el código inicial por una contraseña propia? */
  custom: boolean;
  hash: string | null;
  /** ¿Desbloquea el código de fábrica (sin contraseña propia ni PRICING_UNLOCK_CODE)? */
  legacy: boolean;
}

export async function getPricingLockState(admin: SupabaseClient): Promise<PricingLockState> {
  const { data, error } = await admin
    .from("admin_private_settings")
    .select("pricing_password_hash")
    .eq("id", true)
    .maybeSingle();
  if (error) return { has066: false, custom: false, hash: null, legacy: !envCode() };
  const hash = (data as { pricing_password_hash?: string | null } | null)?.pricing_password_hash ?? null;
  return { has066: true, custom: !!hash, hash, legacy: !hash && !envCode() };
}

/** ¿La contraseña desbloquea Precios? */
export async function checkPricingPassword(admin: SupabaseClient, password: unknown): Promise<boolean> {
  if (typeof password !== "string" || !password || password.length > PASSWORD_LIMITS.max) return false;
  const state = await getPricingLockState(admin);
  return state.hash ? verifyPassword(password, state.hash) : sameText(password, initialCode());
}

export type SetPasswordResult = { ok: true } | { ok: false; status: number; error: string };

/** Cambia la contraseña de Precios; pide la actual. Requiere la migración 066. */
export async function setPricingPassword(
  admin: SupabaseClient,
  input: { current: unknown; next: unknown; userId: string }
): Promise<SetPasswordResult> {
  const state = await getPricingLockState(admin);
  if (!state.has066) {
    return { ok: false, status: 409, error: "Falta correr la migración 066 para cambiar la contraseña." };
  }
  if (!(await checkPricingPassword(admin, input.current))) {
    return { ok: false, status: 403, error: "La contraseña actual no es correcta." };
  }
  const next = typeof input.next === "string" ? input.next : "";
  if (next.length < PASSWORD_LIMITS.min || next.length > PASSWORD_LIMITS.max) {
    return {
      ok: false,
      status: 400,
      error: `La contraseña nueva debe tener de ${PASSWORD_LIMITS.min} a ${PASSWORD_LIMITS.max} caracteres.`,
    };
  }
  const { error } = await admin
    .from("admin_private_settings")
    .upsert({ id: true, pricing_password_hash: hashPassword(next), updated_at: new Date().toISOString(), updated_by: input.userId });
  if (error) {
    console.error("[pricing-lock] guardar:", error.message);
    return { ok: false, status: 500, error: "No se pudo guardar la contraseña." };
  }
  return { ok: true };
}
