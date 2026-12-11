// Ventas en línea en pausa (migración 075). SOLO servidor.
//
// Con la pausa activa el sitio muestra «Sin existencia» y las rutas que crean
// pedidos (/api/pedidos y /api/checkout) los rechazan, salvo a los
// administradores, que pueden comprar para probar.
import { NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/payment-links/server";

export const SALES_STATUS_TAG = "sales-status";

const anonClient = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
  });

/** Lee el interruptor sin caché. Sin la columna (falta la 075) o con error: ventas abiertas. */
export async function readSalesPaused(client?: SupabaseClient | null): Promise<boolean> {
  const db = client ?? createAdminClient() ?? anonClient();
  // select("*"): funciona antes y después de la 075
  const { data, error } = await db.from("store_settings").select("*").limit(1).maybeSingle();
  if (error) {
    console.error("[ventas] leer pausa:", error.message);
    return false;
  }
  return (data as { sales_paused?: unknown } | null)?.sales_paused === true;
}

/** Para las páginas (layout). Se invalida con SALES_STATUS_TAG al cambiar el interruptor. */
export const getCachedSalesPaused = unstable_cache(() => readSalesPaused(), ["sales-paused-v1"], {
  tags: [SALES_STATUS_TAG],
  revalidate: 300,
});

export const SALES_PAUSED_MESSAGE =
  "Por ahora no tenemos existencia para pedidos en línea. Escríbenos por WhatsApp y con gusto te ayudamos.";

/**
 * En las rutas que crean pedidos: si las ventas están en pausa y quien compra
 * no es administrador, regresa la respuesta 409 para devolver; si no, null.
 */
export async function salesPausedResponse(
  request: Request,
  admin: SupabaseClient | null
): Promise<NextResponse | null> {
  if (!(await readSalesPaused(admin))) return null;
  if (admin && (await requireAdmin(admin, request.headers.get("authorization")))) return null;
  return NextResponse.json({ error: SALES_PAUSED_MESSAGE, code: "sales_paused" }, { status: 409 });
}
