import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { guardAdmin } from "@/lib/admin/server";
import { getMessageAt, type Messages } from "@/lib/site-content/messages";
import { getPublishedTexts } from "@/lib/site-content/server";
import {
  isNavLocation,
  MAX_NAV_ITEMS,
  NAV_DEFAULTS,
  NAV_LOCATIONS,
  parseNavItem,
  type NavEditItem,
  type NavEditLocation,
  type NavEditState,
  type NavItemData,
  type NavLocation,
} from "@/lib/site-content/nav";
import { sameValue } from "@/lib/site-content/media";
import es from "../../../../../../messages/es.json";
import en from "../../../../../../messages/en.json";

export const dynamic = "force-dynamic";

// Contenido → «Menú y pie»: enlaces del menú principal y de las columnas del
// pie. Todo queda en borrador hasta «Publicar cambios» (POST
// /api/admin/site-content), como los textos, fotos y referencias.
// Requiere la migración 068.

const MIGRATION_MSG = "Falta correr la migración 068_site_nav.sql en Supabase para cambiar el menú y el pie.";
const isMissing = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "PGRST205" || /site_nav/.test(error.message ?? ""));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BASE: Record<"es" | "en", Messages> = { es, en };

interface DbRow {
  id: string;
  location: string;
  published: unknown;
  draft: unknown;
  draft_pending: boolean;
  created_at: string;
}

const fail = (error: { code?: string; message?: string } | null, fallback: string) => {
  if (!isMissing(error)) console.error("[admin/site-content/nav]", error);
  return isMissing(error)
    ? NextResponse.json({ error: MIGRATION_MSG }, { status: 503 })
    : NextResponse.json({ error: fallback }, { status: 500 });
};

/** Enlaces del código con los textos publicados (los que se ven hoy en el sitio). */
async function defaultItems(location: NavLocation): Promise<NavEditItem[]> {
  const [esTexts, enTexts] = await Promise.all([getPublishedTexts("es"), getPublishedTexts("en")]);
  const label = (locale: "es" | "en", key: string) =>
    (locale === "es" ? esTexts : enTexts)[`site.${key}`] ?? getMessageAt(BASE[locale], `site.${key}`) ?? key;
  return NAV_DEFAULTS[location].map((d) => ({
    id: null,
    es: label("es", d.key),
    en: label("en", d.key),
    href: d.href,
    visible: true,
  }));
}

/** Filas como se ven en el panel (sin las que se van a quitar), en orden. */
function working(rows: DbRow[]): { row: DbRow; data: NavItemData }[] {
  const list: { row: DbRow; data: NavItemData }[] = [];
  for (const row of rows) {
    const data = parseNavItem(row.draft_pending ? row.draft : row.published);
    if (data) list.push({ row, data });
  }
  return list.sort((a, b) => a.data.sort - b.data.sort || a.row.created_at.localeCompare(b.row.created_at));
}

async function readRows(admin: SupabaseClient, location?: NavLocation) {
  let query = admin.from("site_nav").select("id, location, published, draft, draft_pending, created_at");
  if (location) query = query.eq("location", location);
  const { data, error } = await query;
  return { rows: ((data ?? []) as DbRow[]).filter((r) => isNavLocation(r.location)), error };
}

async function buildState(admin: SupabaseClient): Promise<NavEditState | { error: { code?: string; message?: string } }> {
  const { rows, error } = await readRows(admin);
  if (error) return { error };
  const locations: NavEditLocation[] = [];
  for (const location of NAV_LOCATIONS) {
    const own = rows.filter((r) => r.location === location);
    const list = working(own);
    const custom = list.length > 0;
    locations.push({
      location,
      custom,
      pending: own.some((r) => r.draft_pending),
      items: custom
        ? list.map(({ row, data }) => ({ id: row.id, es: data.es, en: data.en, href: data.href, visible: data.visible }))
        : await defaultItems(location),
    });
  }
  return { available: true, locations, pending: rows.filter((r) => r.draft_pending).length };
}

/** Estado del panel: { available, locations, pending }. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const state = await buildState(guard.admin);
  if ("error" in state) {
    if (isMissing(state.error)) {
      const empty: NavEditState = {
        available: false,
        locations: await Promise.all(
          NAV_LOCATIONS.map(async (location) => ({ location, custom: false, pending: false, items: await defaultItems(location) }))
        ),
        pending: 0,
      };
      return NextResponse.json(empty);
    }
    return fail(state.error, "No se pudo leer el menú");
  }
  return NextResponse.json(state);
}

const now = () => new Date().toISOString();

/**
 * Guarda en borrador todos los enlaces de una ubicación, en el orden recibido:
 * { location, items: [{ id?, es, en, href, visible }] }. Los enlaces que ya
 * no vienen quedan por quitar al publicar.
 */
export async function PUT(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin, user } = guard;
  const body = await request.json().catch(() => null);

  if (!isNavLocation(body?.location)) return NextResponse.json({ error: "Ubicación no válida" }, { status: 400 });
  const location: NavLocation = body.location;
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json({ error: "Deja al menos un enlace (puedes ocultarlo)." }, { status: 422 });
  }
  if (body.items.length > MAX_NAV_ITEMS) {
    return NextResponse.json({ error: `Máximo ${MAX_NAV_ITEMS} enlaces por lugar.` }, { status: 422 });
  }

  const items: { id: string | null; data: NavItemData }[] = [];
  for (let i = 0; i < body.items.length; i++) {
    const raw = body.items[i] as Record<string, unknown> | null;
    const data = parseNavItem({ ...(raw ?? {}), sort: (i + 1) * 10 });
    if (!data) {
      return NextResponse.json(
        {
          error: `El enlace ${i + 1} no es válido: escribe el nombre en español e inglés (máximo 80 caracteres) y un destino que empiece con /, https://, mailto: o tel:.`,
        },
        { status: 422 }
      );
    }
    const id = typeof raw?.id === "string" && UUID_RE.test(raw.id) ? raw.id : null;
    items.push({ id, data });
  }

  const { rows, error } = await readRows(admin, location);
  if (error) return fail(error, "No se pudo guardar el menú");

  // Sin enlaces guardados y sin cambios respecto a los del código: nada que hacer
  if (rows.length === 0) {
    const defaults = await defaultItems(location);
    const same =
      defaults.length === items.length &&
      defaults.every((d, i) => {
        const it = items[i].data;
        return d.es === it.es && d.en === it.en && d.href === it.href && it.visible;
      });
    if (same) return NextResponse.json({ success: true, pending: false });
  }

  const byId = new Map(rows.map((r) => [r.id, r]));
  const kept = new Set<string>();
  const inserts: Record<string, unknown>[] = [];

  for (const { id, data } of items) {
    const row = id ? byId.get(id) : undefined;
    if (!row || kept.has(row.id)) {
      inserts.push({ location, published: null, draft: data, draft_pending: true, updated_by: user.id, updated_at: now() });
      continue;
    }
    kept.add(row.id);
    const published = parseNavItem(row.published);
    const pending = !published || !sameValue(data, published);
    if (pending === row.draft_pending && (!pending || sameValue(data, parseNavItem(row.draft)))) continue;
    const { error: upError } = await admin
      .from("site_nav")
      .update({ draft: pending ? data : null, draft_pending: pending, updated_by: user.id, updated_at: now() })
      .eq("id", row.id);
    if (upError) return fail(upError, "No se pudo guardar el menú");
  }

  // Enlaces quitados: los nunca publicados se borran; los publicados quedan por quitar
  for (const row of rows) {
    if (kept.has(row.id)) continue;
    const { error: rmError } =
      row.published == null
        ? await admin.from("site_nav").delete().eq("id", row.id)
        : await admin
            .from("site_nav")
            .update({ draft: null, draft_pending: true, updated_by: user.id, updated_at: now() })
            .eq("id", row.id);
    if (rmError) return fail(rmError, "No se pudo guardar el menú");
  }

  if (inserts.length) {
    const { error: insError } = await admin.from("site_nav").insert(inserts);
    if (insError) return fail(insError, "No se pudo guardar el menú");
  }
  return NextResponse.json({ success: true, pending: true });
}

/**
 * Vuelve una ubicación a los enlaces del código: { location, action: "reset" }.
 * Queda en borrador hasta publicar.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin, user } = guard;
  const body = await request.json().catch(() => null);
  if (body?.action !== "reset" || !isNavLocation(body?.location)) {
    return NextResponse.json({ error: "Solicitud no válida" }, { status: 400 });
  }
  const location: NavLocation = body.location;

  const del = await admin.from("site_nav").delete().eq("location", location).is("published", null);
  if (del.error) return fail(del.error, "No se pudo volver al original");
  const upd = await admin
    .from("site_nav")
    .update({ draft: null, draft_pending: true, updated_by: user.id, updated_at: now() })
    .eq("location", location)
    .not("published", "is", null);
  if (upd.error) return fail(upd.error, "No se pudo volver al original");
  return NextResponse.json({ success: true });
}
