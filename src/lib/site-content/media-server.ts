// Fotos, enlaces y referencias editables (migración 065): lectura en el
// servidor. SOLO servidor. Lo publicado va en caché con la etiqueta
// SITE_CONTENT_TAG (se invalida al publicar); los borradores se leen sin caché
// y solo en el modo edición (Draft Mode, que solo activa un admin).
// Si las tablas aún no existen (migración sin correr), las fotos y enlaces son
// los del código y las referencias las de messages/*.json.
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabase as anonClient } from "@/lib/supabase/client";
import { isEditMode, SITE_CONTENT_TAG } from "./server";
import {
  EMPTY_MEDIA,
  isMediaSlot,
  localizeReference,
  parseImageValue,
  parseLinkValue,
  parseReference,
  parseSlotVideo,
  type PublicReference,
  type ReferenceData,
  type SiteMediaValues,
} from "./media";

if (typeof window !== "undefined") {
  throw new Error("site-content/media-server solo puede usarse en el servidor");
}

interface StoredRef {
  id: string;
  data: ReferenceData;
}

interface PublishedMedia {
  media: SiteMediaValues;
  /** null = la tabla de referencias no existe (se usan las del código) */
  refs: StoredRef[] | null;
}

const EMPTY: PublishedMedia = { media: EMPTY_MEDIA, refs: null };

function addValue(out: SiteMediaValues, slot: string, kind: string, raw: unknown) {
  if (kind === "image" && isMediaSlot(slot, "image")) {
    const v = parseImageValue(raw);
    if (v) out.images[slot] = v;
  } else if (kind === "link" && isMediaSlot(slot, "link")) {
    const v = parseLinkValue(raw);
    if (v) out.links[slot] = v;
  } else if (kind === "video" && isMediaSlot(slot, "video")) {
    const v = parseSlotVideo(raw);
    if (v) out.videos[slot] = v;
  }
}

const sortRefs = (refs: StoredRef[]) => refs.sort((a, b) => a.data.sort - b.data.sort);

async function loadPublished(): Promise<PublishedMedia> {
  const client = createAdminClient() ?? anonClient;
  const [media, refs] = await Promise.all([
    client.from("site_media").select("slot, kind, published").not("published", "is", null),
    client.from("site_references").select("id, published").not("published", "is", null),
  ]);
  const out: PublishedMedia = { media: { images: {}, links: {}, videos: {} }, refs: null };
  if (!media.error) {
    for (const row of (media.data ?? []) as { slot: string; kind: string; published: unknown }[]) {
      addValue(out.media, row.slot, row.kind, row.published);
    }
  }
  if (!refs.error) {
    const list: StoredRef[] = [];
    for (const row of (refs.data ?? []) as { id: string; published: unknown }[]) {
      const data = parseReference(row.published);
      if (data) list.push({ id: row.id, data });
    }
    out.refs = sortRefs(list);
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
  ["site-media-published-v2"],
  { tags: [SITE_CONTENT_TAG], revalidate: 600 }
);

async function safePublished(): Promise<PublishedMedia> {
  try {
    return await getPublished();
  } catch {
    return EMPTY;
  }
}

interface DraftRow {
  published: unknown;
  draft: unknown;
  draft_pending: boolean;
}

/** Lo que ve el admin en el modo edición: borrador si lo hay, si no lo publicado. */
const working = (row: DraftRow) => (row.draft_pending ? row.draft : row.published);

async function loadDraftMedia(): Promise<SiteMediaValues | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  try {
    const { data, error } = await admin.from("site_media").select("slot, kind, published, draft, draft_pending");
    if (error) return error.code === "42P01" || error.code === "PGRST205" ? EMPTY_MEDIA : null;
    const out: SiteMediaValues = { images: {}, links: {}, videos: {} };
    for (const row of (data ?? []) as (DraftRow & { slot: string; kind: string })[]) {
      const value = working(row);
      if (value != null) addValue(out, row.slot, row.kind, value);
    }
    return out;
  } catch {
    return null;
  }
}

/** Fotos y enlaces que pinta el sitio (borradores en el modo edición). */
export async function getSiteMedia(): Promise<SiteMediaValues> {
  if (await isEditMode()) {
    const draft = await loadDraftMedia();
    if (draft) return draft;
  }
  return (await safePublished()).media;
}

/** Referencias guardadas en el modo edición (incluye las ocultas), o null si falta la tabla. */
async function loadDraftRefs(): Promise<StoredRef[] | null | undefined> {
  const admin = createAdminClient();
  if (!admin) return undefined;
  try {
    const { data, error } = await admin.from("site_references").select("id, published, draft, draft_pending");
    if (error) return error.code === "42P01" || error.code === "PGRST205" ? null : undefined;
    const list: StoredRef[] = [];
    for (const row of (data ?? []) as (DraftRow & { id: string })[]) {
      const parsed = parseReference(working(row));
      if (parsed) list.push({ id: row.id, data: parsed });
    }
    return sortRefs(list);
  } catch {
    return undefined;
  }
}

/**
 * Referencias de Nosotros en un idioma, ya ordenadas y solo las visibles.
 * null = falta la migración 065: la vista usa las del código.
 */
export async function getSiteReferences(locale: string): Promise<PublicReference[] | null> {
  let refs: StoredRef[] | null | undefined;
  if (await isEditMode()) refs = await loadDraftRefs();
  if (refs === undefined) refs = (await safePublished()).refs;
  if (!refs) return null;
  return refs.filter((r) => r.data.visible).map((r) => localizeReference(r.id, r.data, locale));
}
