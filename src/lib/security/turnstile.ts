// Cloudflare Turnstile (opcional) — SOLO servidor.
//
// Se exige solo si existen NEXT_PUBLIC_TURNSTILE_SITE_KEY (el navegador
// muestra el widget) y TURNSTILE_SECRET_KEY (aquí se verifica). Sin las dos,
// los formularios funcionan sin verificación, como antes.
//
// Token vacío o rechazado por Cloudflare → no pasa. Si Cloudflare no responde
// (caída o tiempo agotado) se deja pasar y se registra: el límite por IP y por
// correo sigue aplicando, y así una caída externa no detiene los pedidos.
if (typeof window !== "undefined") {
  throw new Error("turnstile solo puede usarse en el servidor");
}

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 4000;

export function isTurnstileEnabled(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() && process.env.TURNSTILE_SECRET_KEY?.trim());
}

/** ¿El token de Turnstile es válido? Siempre true si Turnstile no está configurado. */
export async function verifyTurnstile(token: unknown, ip?: string): Promise<boolean> {
  if (!isTurnstileEnabled()) return true;
  if (typeof token !== "string" || !token || token.length > 2048) return false;

  const form = new URLSearchParams();
  form.set("secret", process.env.TURNSTILE_SECRET_KEY!.trim());
  form.set("response", token);
  if (ip && ip !== "unknown") form.set("remoteip", ip);

  try {
    const res = await fetch(SITEVERIFY_URL, {
      method: "POST",
      body: form,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
    if (!data.success) {
      console.warn("[turnstile] token rechazado:", data["error-codes"]?.join(", ") || "sin código");
    }
    return data.success === true;
  } catch (error) {
    console.error("[turnstile] no se pudo verificar; se deja pasar:", error instanceof Error ? error.message : error);
    return true;
  }
}
