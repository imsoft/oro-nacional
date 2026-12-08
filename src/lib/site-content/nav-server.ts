// Menú principal y columnas del pie editables (migración 068): lectura en el
// servidor. SOLO servidor. Lo publicado va en caché (unstable_cache) con la
// etiqueta SITE_NAV_TAG, que se invalida al publicar; los borradores se leen
// sin caché y solo en el modo edición (Draft Mode, que solo activa un admin).
// Si la tabla no existe o una ubicación no tiene enlaces, esa ubicación no
// aparece en el resultado y el sitio pinta los enlaces del código.
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabase as anonClient } from "@/lib/supabase/client";
import { isEditMode } from "./server";
import { isNavLocation, parseNavItem, type NavItemData, type NavLocation, type SiteNavValues } from "./nav";

if (typeof window !== "undefined") {
  throw new Error("site-content/nav-server solo puede usarse en el servidor");
}

export const SITE_NAV_TAG = "site-nav";

interface StoredNav {
  id: string;
  location: NavLocation;
  data: NavItemData;
}

/** Filas válidas, ordenadas por ubicación y orden (incluye las ocultas). */
function collect(rows: { id: string; location: string; value: unknown }[]): StoredNav[] {
  const out: StoredNav[] = [];
  for (const row of rows) {
    if (!isNavLocation(row.location)) continue;
    const data = parseNavItem(row.value);
    if (data) out.push({ id: row.id, location: row.location, data });
  }
  return out.sort((a, b) => a.data.sort - b.data.sort);
}

async function loadPublished(): Promise<StoredNav[]> {
  const client = createAdminClient() ?? anonClient;
  const { data, error } = await client.from("site_nav").select("id, location, published").not("published", "is", null);
  if (error) return [];
  return collect(((data ?? []) as { id: string; location: string; published: unknown }[]).map((r) => ({ ...r, value: r.published })));
}

const getPublished = unstable_cache(
  async () => {
    try {
      return await loadPublished();
    } catch {
      return [];
    }
  },
  ["site-nav-published-v1"],
  { tags: [SITE_NAV_TAG], revalidate: 600 }
);

/** Lo que ve el admin en el modo edición: borrador si lo hay, si no lo publicado. null = error. */
async function loadDraft(): Promise<StoredNav[] | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  try {
    const { data, error } = await admin.from("site_nav").select("id, location, published, draft, draft_pending");
    if (error) return error.code === "42P01" || error.code === "PGRST205" ? [] : null;
    return collect(
      ((data ?? []) as { id: string; location: string; published: unknown; draft: unknown; draft_pending: boolean }[]).map((r) => ({
        id: r.id,
        location: r.location,
        value: r.draft_pending ? r.draft : r.published,
      }))
    );
  } catch {
    return null;
  }
}

/**
 * Enlaces guardados por ubicación en un idioma (solo los visibles). Las
 * ubicaciones sin enlaces guardados no aparecen: se pintan las del código.
 */
export async function getSiteNav(locale: string): Promise<SiteNavValues> {
  let rows: StoredNav[] | null = null;
  if (await isEditMode()) rows = await loadDraft();
  if (!rows) {
    try {
      rows = await getPublished();
    } catch {
      rows = [];
    }
  }
  const out: SiteNavValues = {};
  for (const row of rows) {
    const list = (out[row.location] ??= []);
    if (row.data.visible) list.push({ id: row.id, label: locale === "en" ? row.data.en : row.data.es, href: row.data.href });
  }
  return out;
}
