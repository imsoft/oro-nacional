// «Avísame» de la pestaña Próximos modelos: guarda nombre y WhatsApp del prospecto.
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

const MAX_BODY = 2_000;

// Límite básico por IP: 5 envíos cada 10 minutos por instancia del servidor.
// No es infalible en serverless (cada instancia lleva su cuenta), pero frena
// el envío masivo desde un mismo origen.
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const hits = new Map<string, number[]>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5_000) {
    for (const [key, list] of hits) if (list.every((t) => now - t >= WINDOW_MS)) hits.delete(key);
  }
  return recent.length > MAX_PER_WINDOW;
}

/** Teléfono en dígitos; los números de México se guardan con sus 10 dígitos (sin 52 ni 521). */
function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("52")) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith("521")) return digits.slice(3);
  return digits;
}

export async function POST(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (rateLimited(ip)) {
    return NextResponse.json({ ok: false, error: "rate" }, { status: 429 });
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
