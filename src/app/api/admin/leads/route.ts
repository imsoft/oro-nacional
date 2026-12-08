import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { LEAD_STATUSES, type CatalogLead } from "@/lib/admin/types";

export const dynamic = "force-dynamic";

/** Prospectos «Avísame» (catalog_leads), del más reciente al más antiguo. Solo administradores. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;

  const { data, error } = await guard.admin
    .from("catalog_leads")
    .select("*")
    .order("updated_at", { ascending: false })
    .limit(2000);

  if (error) {
    console.error("[admin/leads] lectura:", error);
    return NextResponse.json(
      { error: "No se pudieron leer los prospectos. ¿Ya se corrió la migración 061?" },
      { status: 500 }
    );
  }
  return NextResponse.json({ leads: (data ?? []) as CatalogLead[] });
}

/** Cambia el estado o las notas de un prospecto. */
export async function PATCH(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  const update: Partial<Pick<CatalogLead, "status" | "notes">> & { updated_at?: string } = {};
  if (body && "status" in body) {
    if (!LEAD_STATUSES.includes(body.status)) {
      return NextResponse.json({ error: "Estado no válido" }, { status: 400 });
    }
    update.status = body.status;
  }
  if (body && "notes" in body) {
    if (body.notes != null && typeof body.notes !== "string") {
      return NextResponse.json({ error: "Notas no válidas" }, { status: 400 });
    }
    update.notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) || null : null;
  }
  if (!id || Object.keys(update).length === 0) {
    return NextResponse.json({ error: "Datos no válidos" }, { status: 400 });
  }
  update.updated_at = new Date().toISOString();

  const { data, error } = await guard.admin
    .from("catalog_leads")
    .update(update)
    .eq("id", id)
    .select("*")
    .maybeSingle();
  if (error || !data) {
    console.error("[admin/leads] cambio:", error);
    return NextResponse.json({ error: "No se pudo guardar el prospecto" }, { status: error ? 500 : 404 });
  }
  return NextResponse.json({ success: true, lead: data as CatalogLead });
}

/** Borra un prospecto (un duplicado o alguien que pidió no ser contactado). */
export async function DELETE(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Datos no válidos" }, { status: 400 });

  const { data, error } = await guard.admin.from("catalog_leads").delete().eq("id", id).select("id");
  if (error) {
    console.error("[admin/leads] borrar:", error);
    return NextResponse.json({ error: "No se pudo borrar el prospecto" }, { status: 500 });
  }
  if (!data || data.length === 0) {
    return NextResponse.json({ error: "El prospecto ya no existe" }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}
