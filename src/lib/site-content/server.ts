// Textos y secciones administrables (migración 063): lectura en el servidor.
// SOLO servidor. Lo publicado se guarda en caché con la etiqueta
// SITE_CONTENT_TAG (se invalida al publicar); los borradores se leen sin caché
// y solo en el modo edición: Draft Mode más la sesión firmada de un admin
// vigente (ver edit-session.ts); con solo la cookie de Draft Mode no basta.
// Si la tabla aún no existe (migración sin correr), todo devuelve vacío y el
// sitio se ve igual que con messages/*.json.
import { unstable_cache } from "next/cache";
import { draftMode } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { getEditSessionUser } from "./edit-session";
import { supabase as anonClient } from "@/lib/supabase/client";
import type { TextOverrides } from "./messages";
import { normalizeSections, toSlots, type SectionSlot, type SitePage, type StoredSections } from "./sections";

if (typeof window !== "undefined") {
  throw new Error("site-content/server solo puede usarse en el servidor");
}

export const SITE_CONTENT_TAG = "site-content";

type Locale = "es" | "en";

interface PublishedContent {
  texts: Record<Locale, TextOverrides>;
  sections: Partial<Record<SitePage, unknown>>;
}

const EMPTY: PublishedContent = { texts: { es: {}, en: {} }, sections: {} };

/** ¿Cookie de Draft Mode presente? (no basta para ver borradores). */
export async function isDraftModeCookieOn(): Promise<boolean> {
  try {
    return (await draftMode()).isEnabled;
  } catch {
    return false;
  }
}

/**
 * ¿Modo edición activo? Draft Mode + sesión de edición firmada, vigente y de
 * un usuario que sigue siendo admin. Todo lo que lee borradores (textos,
 * secciones, fotos, menú, referencias) pasa por aquí. Fuera de una petición
 * o ante cualquier fallo devuelve false (se ve lo publicado).
 */
export async function isEditMode(): Promise<boolean> {
  if (!(await isDraftModeCookieOn())) return false;
  return (await getEditSessionUser()) !== null;
}

async function loadPublished(): Promise<PublishedContent> {
  const client = createAdminClient() ?? anonClient;
  const [texts, sections] = await Promise.all([
    client.from("site_content").select("key, locale, published_value").not("published_value", "is", null),
    client.from("site_sections").select("page, published").not("published", "is", null),
  ]);
  const out: PublishedContent = { texts: { es: {}, en: {} }, sections: {} };
  if (!texts.error) {
    for (const row of (texts.data ?? []) as { key: string; locale: Locale; published_value: string }[]) {
      if (row.locale === "es" || row.locale === "en") out.texts[row.locale][row.key] = row.published_value;
    }
  }
  if (!sections.error) {
    for (const row of (sections.data ?? []) as { page: SitePage; published: unknown }[]) {
      out.sections[row.page] = row.published;
    }
  }
  return out;
}

const getPublished = unstable_cache(
  async () => {
    try {
      return await loadPublished();
    } catch {
      return EMPTY;
    }
  },
  ["site-content-published-v1"],
  { tags: [SITE_CONTENT_TAG], revalidate: 600 }
);

/** Textos publicados de un idioma (para src/i18n/request.ts). */
export async function getPublishedTexts(locale: Locale): Promise<TextOverrides> {
  try {
    return (await getPublished()).texts[locale] ?? {};
  } catch {
    return {};
  }
}

interface DraftRow {
  key: string;
  locale: string;
  published_value: string | null;
  draft_value: string | null;
  draft_pending: boolean;
}

/** Textos que ve el admin en el modo edición: borrador si lo hay, si no el publicado. */
export async function getDraftTexts(locale: Locale): Promise<TextOverrides> {
  if (!(await isEditMode())) return getPublishedTexts(locale);
  const admin = createAdminClient();
  if (!admin) return getPublishedTexts(locale);
  try {
    const { data, error } = await admin
      .from("site_content")
      .select("key, locale, published_value, draft_value, draft_pending")
      .eq("locale", locale);
    if (error) return {};
    const out: TextOverrides = {};
    for (const row of (data ?? []) as DraftRow[]) {
      const value = row.draft_pending ? row.draft_value : row.published_value;
      if (value != null) out[row.key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

/** Orden y visibilidad guardados (borrador en el modo edición). */
async function getStoredSections(page: SitePage, editing: boolean): Promise<StoredSections> {
  if (editing) {
    const admin = createAdminClient();
    if (admin) {
      try {
        const { data, error } = await admin.from("site_sections").select("published, draft").eq("page", page).maybeSingle();
        if (!error) return normalizeSections(page, data?.draft ?? data?.published ?? null);
      } catch {
        /* se usa lo publicado */
      }
    }
  }
  let published: unknown = null;
  try {
    published = (await getPublished()).sections[page] ?? null;
  } catch {
    published = null;
  }
  return normalizeSections(page, published);
}

/**
 * Secciones de una página para pintarlas en orden. En el modo edición incluye
 * las ocultas (marcadas) para que el admin las vea atenuadas.
 */
export async function getSectionSlots(page: SitePage): Promise<SectionSlot[]> {
  const editing = await isEditMode();
  return toSlots(await getStoredSections(page, editing), editing);
}
