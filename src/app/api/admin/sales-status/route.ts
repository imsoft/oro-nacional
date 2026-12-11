import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { guardAdmin } from "@/lib/admin/server";
import { SALES_STATUS_TAG } from "@/lib/sales/status";

export const dynamic = "force-dynamic";

const MISSING_075 = "Falta correr la migración 075 en el SQL Editor de Supabase.";

async function readRow(admin: SupabaseClient) {
  // '*' para no romper la consulta si la columna aún no existe
  const { data, error } = await admin.from("store_settings").select("*").limit(1).maybeSingle();
  if (error) console.error("[admin/sales-status] leer:", error.message);
  const row = (data ?? null) as Record<string, unknown> | null;
  return {
    id: typeof row?.id === "string" ? row.id : null,
    has075: !!row && "sales_paused" in row,
    paused: row?.sales_paused === true,
  };
}

/** Estado de «Pausar ventas en línea» (migración 075). Solo administradores. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const row = await readRow(guard.admin);
  return NextResponse.json({ has075: row.has075, paused: row.paused });
}

/** Activa o quita la pausa y regenera el sitio para que se vea de inmediato. */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;

  const body = (await request.json().catch(() => null)) as { paused?: unknown } | null;
  if (!body || typeof body.paused !== "boolean") {
    return NextResponse.json({ error: "Datos no válidos" }, { status: 400 });
  }

  const row = await readRow(guard.admin);
  if (!row.has075 || !row.id) return NextResponse.json({ error: MISSING_075 }, { status: 409 });

  const { error } = await guard.admin.from("store_settings").update({ sales_paused: body.paused }).eq("id", row.id);
  if (error) {
    console.error("[admin/sales-status] guardar:", error);
    return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
  }

  revalidateTag(SALES_STATUS_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  return NextResponse.json({ has075: true, paused: body.paused });
}
