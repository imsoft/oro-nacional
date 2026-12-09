import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleEnviaWebhook } from "@/lib/shipping/order-actions";
import { shippingDeps } from "@/lib/shipping/deps";

export const dynamic = "force-dynamic";

/**
 * Webhook de rastreo de Envia (tracking.simple, registrado desde Configuración).
 * Firma obligatoria (X-Webhook-Signature con ENVIA_WEBHOOK_SECRET o el secreto
 * guardado en admin_private_settings). Sin secreto responde 503 y no procesa.
 * Envia reintenta si no recibe 2xx en 8 s: se responde en cuanto se guarda.
 */
export async function POST(request: Request) {
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "No disponible" }, { status: 503 });
  const rawBody = await request.text();
  if (rawBody.length > 100_000) return NextResponse.json({ error: "Demasiado grande" }, { status: 413 });
  const result = await handleEnviaWebhook(admin, { rawBody, headers: request.headers }, shippingDeps());
  return NextResponse.json(result.body, { status: result.status });
}
