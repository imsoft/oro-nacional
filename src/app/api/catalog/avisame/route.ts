// «Avísame» de la pestaña Próximos modelos: guarda nombre y WhatsApp del prospecto.
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

const MAX_BODY = 2_000;

export async function POST(request: NextRequest) {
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
  const phone = typeof body.phone === "string" ? body.phone.replace(/\D/g, "") : "";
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
