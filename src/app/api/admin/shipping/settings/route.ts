import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { enviaEnv, isEnviaConfigured } from "@/lib/shipping/envia";
import { getShippingConfig, getWebhookSecret, MISSING_074, MISSING_077 } from "@/lib/shipping/server";
import { configToRow, normalizeShippingConfig, originComplete, ZONE_PRICE_MAX, zonePricesValid, type ShippingConfig } from "@/lib/shipping/settings";
import { webhookUrl } from "@/lib/shipping/webhook-url";

export const dynamic = "force-dynamic";

/** Sugerencia de origen con la dirección de Configuración (solo si el origen está vacío). */
async function suggestedOrigin(admin: import("@supabase/supabase-js").SupabaseClient, config: ShippingConfig) {
  if (config.origin.street || config.origin.postalCode) return null;
  const { data } = await admin.from("store_settings").select("address, phone, store_name").limit(1).maybeSingle();
  const address = typeof data?.address === "string" ? data.address : "";
  if (!address) return null;
  const zip = /\b(\d{5})\b/.exec(address)?.[1] ?? "";
  return {
    street: address.split(",").slice(0, 2).join(",").trim().slice(0, 120),
    postalCode: zip,
    phone: typeof data?.phone === "string" ? data.phone.replace(/\D/g, "").slice(-10) : "",
    name: typeof data?.store_name === "string" ? data.store_name : "",
  };
}

async function snapshot(admin: import("@supabase/supabase-js").SupabaseClient) {
  const state = await getShippingConfig(admin);
  const envSecret = !!process.env.ENVIA_WEBHOOK_SECRET?.trim();
  const secret = envSecret ? true : !!(await getWebhookSecret(admin));
  return {
    has074: state.has074,
    has077: state.has077,
    config: state.config,
    originComplete: originComplete(state.config.origin),
    tokenConfigured: isEnviaConfigured(),
    env: enviaEnv(),
    webhook: {
      expectedUrl: webhookUrl(),
      registeredUrl: state.webhookUrl,
      registeredAt: state.webhookRegisteredAt,
      secretConfigured: secret,
      secretSource: envSecret ? "env" : secret ? "db" : null,
    },
    suggestedOrigin: state.has074 ? await suggestedOrigin(admin, state.config) : null,
  };
}

/** Configuración de envíos con Envia (migración 074). Solo administradores. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  return NextResponse.json(await snapshot(guard.admin));
}

/** Guarda la configuración (valida y normaliza en el servidor). */
export async function PUT(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Datos no válidos" }, { status: 400 });

  const state = await getShippingConfig(guard.admin);
  if (!state.has074) return NextResponse.json({ error: MISSING_074 }, { status: 409 });

  const config = normalizeShippingConfig(body.config);
  if (config.mode === "zonas") {
    if (!state.has077) return NextResponse.json({ error: MISSING_077 }, { status: 409 });
    if (!zonePricesValid(body.config?.zones)) {
      return NextResponse.json(
        { error: `Escribe las dos tarifas por zona: un monto mayor a 0 y de hasta $${ZONE_PRICE_MAX.toLocaleString("es-MX")}.` },
        { status: 400 }
      );
    }
  }
  if (config.mode === "envia") {
    if (!isEnviaConfigured()) {
      return NextResponse.json({ error: "Falta ENVIA_API_TOKEN en Vercel: sin él no se puede cotizar en vivo." }, { status: 409 });
    }
    if (!originComplete(config.origin)) {
      return NextResponse.json(
        { error: "Para cotizar en vivo completa el origen: nombre, teléfono, calle, número, colonia, ciudad, estado y C. P." },
        { status: 400 }
      );
    }
  }

  const { error } = await guard.admin
    .from("shipping_settings")
    .upsert({ id: true, ...configToRow(config, state.has077), updated_at: new Date().toISOString(), updated_by: guard.user.id });
  if (error) {
    console.error("[admin/shipping] guardar:", error.message);
    return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
  }
  return NextResponse.json(await snapshot(guard.admin));
}
