import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { guardAdmin } from "@/lib/admin/server";
import { parseReference, sameValue, type ReferenceData, type ReferenceRow } from "@/lib/site-content/media";

export const dynamic = "force-dynamic";

// Contenido → «Referencias» (Panel.dc.html, s_refs): capturas de clientes con
// estrellas que salen en Nosotros. Todo queda en borrador hasta «Publicar
// cambios» (POST /api/admin/site-content), como los textos y las fotos.
// Requiere la migración 065.

const MIGRATION_MSG = "Falta correr la migración 065_site_media.sql en Supabase para guardar referencias.";
const isMissing = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "PGRST205" || /site_references/.test(error.message ?? ""));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface DbRow {
  id: string;
  published: unknown;
  draft: unknown;
  draft_pending: boolean;
  created_at: string;
}

interface Working {
  row: DbRow;
  data: ReferenceData;
}

const fail = (error: { code?: string; message?: string } | null, fallback: string) =>
  isMissing(error)
    ? NextResponse.json({ error: MIGRATION_MSG }, { status: 503 })
    : NextResponse.json({ error: fallback }, { status: 500 });

/** Referencias como se ven en el panel (sin las que se van a quitar), en orden. */
async function readWorking(admin: SupabaseClient): Promise<{ list: Working[] } | { error: { code?: string; message?: string } }> {
  const { data, error } = await admin.from("site_references").select("id, published, draft, draft_pending, created_at");
  if (error) return { error };
  const list: Working[] = [];
  for (const row of (data ?? []) as DbRow[]) {
    const parsed = parseReference(row.draft_pending ? row.draft : row.published);
    if (parsed) list.push({ row, data: parsed });
  }
  list.sort((a, b) => a.data.sort - b.data.sort || a.row.created_at.localeCompare(b.row.created_at));
  return { list };
}

/** Guarda el borrador de una referencia; si queda igual a lo publicado, ya no hay cambio pendiente. */
async function saveDraft(admin: SupabaseClient, row: DbRow, data: ReferenceData, userId: string) {
  const published = row.published ? parseReference(row.published) : null;
  const pending = !published || !sameValue(data, published);
  return admin
    .from("site_references")
    .update({ draft: pending ? data : null, draft_pending: pending, updated_by: userId, updated_at: new Date().toISOString() })
    .eq("id", row.id);
}

const toRows = (list: Working[]): ReferenceRow[] =>
  list.map((w) => ({ id: w.row.id, data: w.data, published: w.row.published != null, pending: w.row.draft_pending }));

/** Lista del panel: { available, references, pending }. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const res = await readWorking(guard.admin);
  if ("error" in res) {
    if (isMissing(res.error)) return NextResponse.json({ available: false, references: [], pending: 0 });
    return NextResponse.json({ error: "No se pudieron leer las referencias" }, { status: 500 });
  }
  const { count } = await guard.admin
    .from("site_references")
    .select("id", { count: "exact", head: true })
    .eq("draft_pending", true);
  return NextResponse.json({ available: true, references: toRows(res.list), pending: count ?? 0 });
}

/**
 * - Nueva: { action: "create", img } (la foto ya subida a sitio/)
 * - Mover: { action: "move", id, dir: -1 | 1 }
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin, user } = guard;
  const body = await request.json().catch(() => null);

  const res = await readWorking(admin);
  if ("error" in res) return fail(res.error, "No se pudieron leer las referencias");
  const { list } = res;

  if (body?.action === "create") {
    const data = parseReference({
      img: body.img,
      y: 50,
      fit: false,
      stars: 5,
      visible: true,
      sort: (list.length ? Math.max(...list.map((w) => w.data.sort)) : 0) + 10,
      es: { tag: "Clienta", title: "Nueva referencia", text: "", alt: "Captura de una referencia de clienta" },
      en: { tag: "Customer", title: "New reference", text: "", alt: "Screenshot of a customer reference" },
    });
    if (!data) return NextResponse.json({ error: "La foto no es válida: súbela de nuevo" }, { status: 422 });
    const { data: created, error } = await admin
      .from("site_references")
      .insert({ draft: data, draft_pending: true, updated_by: user.id })
      .select("id")
      .single();
    if (error) return fail(error, "No se pudo agregar la referencia");
    return NextResponse.json({ success: true, id: created.id });
  }

  if (body?.action === "move") {
    const dir = body.dir === -1 ? -1 : body.dir === 1 ? 1 : 0;
    const i = list.findIndex((w) => w.row.id === body.id);
    const j = i + dir;
    if (!dir || i < 0 || j < 0 || j >= list.length) return NextResponse.json({ error: "No se puede mover" }, { status: 400 });
    const order = list.slice();
    [order[i], order[j]] = [order[j], order[i]];
    for (let k = 0; k < order.length; k++) {
      const w = order[k];
      const sort = (k + 1) * 10;
      if (w.data.sort === sort) continue;
      const { error } = await saveDraft(admin, w.row, { ...w.data, sort }, user.id);
      if (error) return fail(error, "No se pudo cambiar el orden");
    }
    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: "Solicitud no válida" }, { status: 400 });
}

/** Cambia una referencia: { id, data } con todos sus datos. */
export async function PUT(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin, user } = guard;
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string" || !UUID_RE.test(body.id)) {
    return NextResponse.json({ error: "Referencia no válida" }, { status: 400 });
  }
  const data = parseReference(body.data);
  if (!data) return NextResponse.json({ error: "La foto no es válida: elige otra" }, { status: 422 });
  if (!data.es.title) return NextResponse.json({ error: "Escribe el nombre o título de la referencia" }, { status: 422 });

  const { data: row, error: readError } = await admin
    .from("site_references")
    .select("id, published, draft, draft_pending, created_at")
    .eq("id", body.id)
    .maybeSingle();
  if (readError) return fail(readError, "No se pudo guardar la referencia");
  if (!row) return NextResponse.json({ error: "La referencia ya no existe" }, { status: 404 });

  const { error } = await saveDraft(admin, row as DbRow, data, user.id);
  if (error) return fail(error, "No se pudo guardar la referencia");
  return NextResponse.json({ success: true });
}

/** Quita una referencia (?id=). Si ya estaba publicada, se quita del sitio al publicar. */
export async function DELETE(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin, user } = guard;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Referencia no válida" }, { status: 400 });

  const { data: row, error: readError } = await admin.from("site_references").select("id, published").eq("id", id).maybeSingle();
  if (readError) return fail(readError, "No se pudo quitar la referencia");
  if (!row) return NextResponse.json({ success: true });

  const { error } = row.published
    ? await admin
        .from("site_references")
        .update({ draft: null, draft_pending: true, updated_by: user.id, updated_at: new Date().toISOString() })
        .eq("id", id)
    : await admin.from("site_references").delete().eq("id", id);
  if (error) return fail(error, "No se pudo quitar la referencia");
  return NextResponse.json({ success: true });
}
