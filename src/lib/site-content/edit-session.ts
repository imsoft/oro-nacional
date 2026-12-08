// Sesión firmada del modo «Editar en la página» — SOLO servidor.
//
// Draft Mode de Next usa la cookie __prerender_bypass, que es igual para todos
// y vale hasta el siguiente deploy: si alguien la copia, vería los borradores.
// Por eso, al entrar al modo edición (ruta protegida con guardAdmin) se pone
// además esta cookie firmada con HMAC, con el id del admin y una expiración
// corta. Para leer borradores hacen falta las dos, la firma y la fecha deben
// ser válidas y el usuario debe seguir siendo admin. Si algo falla, el sitio
// se comporta como para un visitante (lo publicado), sin errores.
//
// Secreto: EDIT_MODE_SECRET si existe; si no, uno derivado de
// SUPABASE_SERVICE_ROLE_KEY con HMAC y una etiqueta (nunca se expone).
import { createHmac, timingSafeEqual } from "crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

if (typeof window !== "undefined") {
  throw new Error("site-content/edit-session solo puede usarse en el servidor");
}

export const EDIT_SESSION_COOKIE = "oro_edit_session";
/** Vigencia de la sesión de edición: 8 horas. */
export const EDIT_SESSION_TTL_SECONDS = 8 * 60 * 60;
/** Cuánto se recuerda que un usuario sigue siendo admin. */
const ADMIN_CHECK_TTL_MS = 30 * 1000;

function signingKey(): Buffer | null {
  const own = process.env.EDIT_MODE_SECRET?.trim();
  if (own && own.length >= 16) return Buffer.from(own, "utf8");
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceRole) return null;
  return createHmac("sha256", serviceRole).update("oro-nacional:edit-mode-session:v1").digest();
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");

function sign(payload: string, key: Buffer): string {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

/** Valor de la cookie para un admin; null si no hay secreto configurado. */
export function createEditSessionValue(userId: string, now = Date.now()): string | null {
  const key = signingKey();
  if (!key) return null;
  const payload = b64url(JSON.stringify({ u: userId, e: Math.floor(now / 1000) + EDIT_SESSION_TTL_SECONDS }));
  return `${payload}.${sign(payload, key)}`;
}

/** Verifica firma y vencimiento. Devuelve el id del usuario o null. */
export function verifyEditSessionValue(value: string | undefined | null, now = Date.now()): string | null {
  if (!value || value.length > 512) return null;
  const key = signingKey();
  if (!key) return null;
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra !== undefined) return null;

  const expected = Buffer.from(sign(payload, key));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u?: unknown; e?: unknown };
    const nowSeconds = Math.floor(now / 1000);
    if (typeof data.u !== "string" || !data.u || typeof data.e !== "number") return null;
    // Vencida, o con una fecha más lejana de la que este servidor emite
    if (data.e <= nowSeconds || data.e > nowSeconds + EDIT_SESSION_TTL_SECONDS + 60) return null;
    return data.u;
  } catch {
    return null;
  }
}

/** Opciones de la cookie (también para borrarla con los mismos atributos). */
export const editSessionCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: EDIT_SESSION_TTL_SECONDS,
};

// Resultado reciente de «¿sigue siendo admin?» por usuario (por instancia)
const adminChecks = new Map<string, { ok: boolean; at: number }>();

async function isStillAdmin(userId: string): Promise<boolean> {
  const cached = adminChecks.get(userId);
  if (cached && Date.now() - cached.at < ADMIN_CHECK_TTL_MS) return cached.ok;

  const admin = createAdminClient();
  if (!admin) return false;
  let ok = false;
  try {
    const { data, error } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
    ok = !error && data?.role === "admin";
  } catch {
    ok = false;
  }
  if (adminChecks.size > 100) adminChecks.clear();
  adminChecks.set(userId, { ok, at: Date.now() });
  return ok;
}

/**
 * Id del admin con sesión de edición válida en esta petición, o null.
 * Se calcula una vez por petición (React cache).
 */
export const getEditSessionUser = cache(async (): Promise<string | null> => {
  try {
    const store = await cookies();
    const userId = verifyEditSessionValue(store.get(EDIT_SESSION_COOKIE)?.value);
    if (!userId) return null;
    return (await isStillAdmin(userId)) ? userId : null;
  } catch {
    return null;
  }
});
