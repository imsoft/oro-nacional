// «Avísame» de la pestaña Próximos modelos: guarda nombre y WhatsApp del prospecto.
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClientIp, rateLimit, retryAfterHeaders } from "@/lib/security/rate-limit";
import { verifyTurnstile } from "@/lib/security/turnstile";

const MAX_BODY = 2_000;

// Límite por IP: 5 envíos cada 10 minutos (compartido entre instancias si
// Upstash está configurado; ver src/lib/security/rate-limit.ts).
const LIMIT_IP = { limit: 5, windowSec: 10 * 60 };
// Mismo número de WhatsApp: 3 por día
const LIMIT_PHONE = { limit: 3, windowSec: 24 * 60 * 60 };

/** Teléfono en dígitos; los números de México se guardan con sus 10 dígitos (sin 52 ni 521). */
function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("52")) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith("521")) return digits.slice(3);
  return digits;
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request.headers);
  const byIp = await rateLimit([{ key: `avisame:ip:${ip}`, ...LIMIT_IP }]);
  if (!byIp.ok) {
    return NextResponse.json({ ok: false, error: "rate" }, { status: 429, headers: retryAfterHeaders(byIp) });
  }

  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) {
      return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
    }
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
  }

  // Campo trampa para bots: si viene lleno se responde OK sin guardar
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return NextResponse.json({ ok: true });
  }

  const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
  const phone = typeof body.phone === "string" ? normalizePhone(body.phone) : "";
  const locale = body.locale === "en" ? "en" : "es";

  if (!name || name.length > 120) {
    return NextResponse.json({ ok: false, error: "name" }, { status: 400 });
  }
  if (phone.length < 10 || phone.length > 15) {
    return NextResponse.json({ ok: false, error: "phone" }, { status: 400 });
  }

  const byPhone = await rateLimit([{ key: `avisame:phone:${phone}`, ...LIMIT_PHONE }]);
  if (!byPhone.ok) {
    return NextResponse.json({ ok: false, error: "rate" }, { status: 429, headers: retryAfterHeaders(byPhone) });
  }
  if (!(await verifyTurnstile(body.turnstileToken, ip))) {
    return NextResponse.json({ ok: false, error: "captcha" }, { status: 403 });
  }

  const admin = createAdminClient();
  if (!admin) {
    console.error("[avisame] SUPABASE_SERVICE_ROLE_KEY no está configurada");
    return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503 });
  }

  const { error } = await admin.rpc("upsert_catalog_lead", {
    p_name: name,
    p_phone: phone,
    p_source: "proximos",
    p_locale: locale,
  });
  if (error) {
    console.error("[avisame] no se pudo guardar el prospecto:", error.message);
    return NextResponse.json({ ok: false, error: "unavailable" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
