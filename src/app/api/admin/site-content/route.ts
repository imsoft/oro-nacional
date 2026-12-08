import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { guardAdmin } from "@/lib/admin/server";
import { getMessageAt, MARK_CHARS_RE, type Messages } from "@/lib/site-content/messages";
import { validateEdit } from "@/lib/site-content/icu";
import { SITE_CONTENT_TAG } from "@/lib/site-content/server";
import { SITE_NAV_TAG } from "@/lib/site-content/nav-server";
import {
  defaultSections,
  isSitePage,
  normalizeSections,
  sameSections,
  SITE_PAGES,
  type SitePage,
} from "@/lib/site-content/sections";
import type { SiteContentState, SiteMediaRow, SiteSectionsRow, SiteTextRow } from "@/lib/site-content/types";
import {
  isMediaSlot,
  MEDIA_SLOTS,
  parseImageValue,
  parseLinkValue,
  parseSlotVideo,
  sameValue,
  type ImageValue,
  type LinkValue,
  type VideoValue,
} from "@/lib/site-content/media";
import es from "../../../../../messages/es.json";
import en from "../../../../../messages/en.json";

export const dynamic = "force-dynamic";

const BASE: Record<"es" | "en", Messages> = { es, en };

/** La migración 063 no se ha corrido (tabla inexistente). */
const isMissingTable = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "PGRST205" || /site_(content|sections)/.test(error.message ?? ""));

const MIGRATION_MSG = "Falta correr la migración 063_site_content.sql en Supabase para guardar cambios.";

/** La migración 065 no se ha corrido (tablas o funciones inexistentes). */
const isMissingMedia = (error: { code?: string; message?: string } | null) =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.code === "PGRST202" ||
    error.code === "42883" ||
    /site_(media|references)|publish_site_media|discard_site_media/.test(error.message ?? ""));

const MEDIA_MIGRATION_MSG = "Falta correr la migración 065_site_media.sql en Supabase para cambiar fotos, enlaces y referencias.";

const VIDEO_MIGRATION_MSG = "Falta correr la migración 069_media_library.sql en Supabase para poner videos en las páginas.";

/** Parser del valor guardado según el tipo de espacio. */
const parserFor = (kind: "image" | "link" | "video") =>
  kind === "image" ? parseImageValue : kind === "link" ? parseLinkValue : parseSlotVideo;

interface MediaState {
  available: boolean;
  /** Migración 069 (videos y biblioteca de medios) */
  videoAvailable: boolean;
  rows: SiteMediaRow[];
  referencesPending: number;
}

/** Fotos y enlaces guardados y referencias pendientes (migración 065). */
async function readMedia(admin: SupabaseClient): Promise<MediaState> {
  const [media, refs, library] = await Promise.all([
    admin.from("site_media").select("slot, kind, published, draft, draft_pending"),
    admin.from("site_references").select("id", { count: "exact", head: true }).eq("draft_pending", true),
    admin.from("media_assets").select("id", { count: "exact", head: true }),
  ]);
  const videoAvailable = !library.error;
  if (media.error || refs.error) return { available: false, videoAvailable, rows: [], referencesPending: 0 };
  const rows = ((media.data ?? []) as { slot: string; kind: "image" | "link" | "video"; published: unknown; draft: unknown; draft_pending: boolean }[])
    .filter((r) => isMediaSlot(r.slot, r.kind))
    .map((r) => {
      const parse = parserFor(r.kind);
      return {
        slot: r.slot,
        kind: r.kind,
        published: parse(r.published),
        draft: parse(r.draft),
        pending: r.draft_pending,
      };
    });
  return { available: true, videoAvailable, rows, referencesPending: refs.count ?? 0 };
}

/** La migración 068 (menú y pie) no se ha corrido. */
const isMissingNav = (error: { code?: string; message?: string } | null) =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.code === "PGRST202" ||
    error.code === "42883" ||
    /site_nav|publish_site_nav|discard_site_nav/.test(error.message ?? ""));

/** Enlaces del menú y del pie con cambios sin publicar (null = falta la migración 068). */
async function readNavPending(admin: SupabaseClient): Promise<number | null> {
  const { count, error } = await admin
    .from("site_nav")
    .select("id", { count: "exact", head: true })
    .eq("draft_pending", true);
  return error ? null : (count ?? 0);
}

/** Regenera todas las páginas públicas (los textos salen en el encabezado y el pie). */
function revalidateSite() {
  revalidateTag(SITE_CONTENT_TAG, { expire: 0 });
  revalidateTag(SITE_NAV_TAG, { expire: 0 });
  revalidatePath("/[locale]", "layout");
}

/** Estado de textos y secciones: borradores, publicados y cuántos cambios faltan por publicar. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const [texts, sections, media, navPending] = await Promise.all([
    admin.from("site_content").select("key, locale, published_value, draft_value, draft_pending, updated_at"),
    admin.from("site_sections").select("page, published, draft, updated_at"),
    readMedia(admin),
    readNavPending(admin),
  ]);
  const mediaPending = media.rows.filter((r) => r.pending).length + media.referencesPending + (navPending ?? 0);
  if (texts.error || sections.error) {
    const error = texts.error ?? sections.error;
    if (isMissingTable(error)) {
      const empty: SiteContentState = {
        available: false,
        mediaAvailable: media.available,
        videoAvailable: media.videoAvailable,
        texts: [],
        sections: SITE_PAGES.map((page) => ({ page, published: defaultSections(page), draft: null })),
        media: media.rows,
        referencesPending: media.referencesPending,
        navAvailable: navPending !== null,
        navPending: navPending ?? 0,
        pending: mediaPending,
      };
      return NextResponse.json(empty);
    }
    return NextResponse.json({ error: "No se pudieron leer los textos del sitio" }, { status: 500 });
  }

  const textRows: SiteTextRow[] = ((texts.data ?? []) as {
    key: string;
    locale: "es" | "en";
    published_value: string | null;
    draft_value: string | null;
    draft_pending: boolean;
  }[]).map((r) => ({
    key: r.key,
    locale: r.locale,
    published: r.published_value,
    draft: r.draft_value,
    pending: r.draft_pending,
  }));
  const stored = new Map(((sections.data ?? []) as { page: string; published: unknown; draft: unknown }[]).map((r) => [r.page, r]));
  const sectionRows: SiteSectionsRow[] = SITE_PAGES.map((page) => {
    const row = stored.get(page);
    return {
      page,
      published: normalizeSections(page, row?.published ?? null),
      draft: row?.draft ? normalizeSections(page, row.draft) : null,
    };
  });
  const state: SiteContentState = {
    available: true,
    mediaAvailable: media.available,
    videoAvailable: media.videoAvailable,
    texts: textRows,
    sections: sectionRows,
    media: media.rows,
    referencesPending: media.referencesPending,
    navAvailable: navPending !== null,
    navPending: navPending ?? 0,
    pending: textRows.filter((r) => r.pending).length + sectionRows.filter((r) => r.draft).length + mediaPending,
  };
  return NextResponse.json(state);
}

/**
 * Guarda un borrador.
 * - Texto: { type: "text", key, locale, value } (value null = volver al original)
 * - Secciones: { type: "sections", page, order, hidden }
 * - Foto, enlace o video: { type: "media", slot, value } (value null = volver
 *   al original; foto { src, y }, enlace { href }, video { provider, src | id })
 */
export async function PUT(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin, user } = guard;
  const body = await request.json().catch(() => null);

  if (body?.type === "text") {
    const key = typeof body.key === "string" ? body.key : "";
    const locale = body.locale === "en" ? "en" : body.locale === "es" ? "es" : null;
    if (!locale || !/^[A-Za-z0-9_.-]{1,200}$/.test(key)) {
      return NextResponse.json({ error: "Texto no válido" }, { status: 400 });
    }
    const original = getMessageAt(BASE[locale], key);
    if (original === undefined) return NextResponse.json({ error: "Ese texto no existe" }, { status: 400 });

    let value: string | null = null;
    if (body.value !== null) {
      if (typeof body.value !== "string") return NextResponse.json({ error: "Texto no válido" }, { status: 400 });
      const edited: string = body.value.replace(MARK_CHARS_RE, "").replace(/\r\n/g, "\n");
      const problem = validateEdit(original, edited);
      if (problem) return NextResponse.json({ error: problem }, { status: 422 });
      value = edited === original ? null : edited;
    }

    const { data: current, error: readError } = await admin
      .from("site_content")
      .select("published_value")
      .eq("key", key)
      .eq("locale", locale)
      .maybeSingle();
    if (readError) {
      return NextResponse.json(
        { error: isMissingTable(readError) ? MIGRATION_MSG : "No se pudo guardar el texto" },
        { status: isMissingTable(readError) ? 503 : 500 }
      );
    }
    const published = (current?.published_value as string | null | undefined) ?? null;
    // Si el borrador queda igual a lo publicado, ya no hay cambio pendiente
    const pending = value !== published;
    if (!current && !pending) return NextResponse.json({ success: true, pending: false });

    const { error } = await admin.from("site_content").upsert(
      {
        key,
        locale,
        draft_value: pending ? value : null,
        draft_pending: pending,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key,locale" }
    );
    if (error) return NextResponse.json({ error: "No se pudo guardar el texto" }, { status: 500 });
    return NextResponse.json({ success: true, pending });
  }

  if (body?.type === "sections") {
    if (!isSitePage(body.page)) return NextResponse.json({ error: "Página no válida" }, { status: 400 });
    const page: SitePage = body.page;
    const next = normalizeSections(page, { order: body.order, hidden: body.hidden });

    const { data: current, error: readError } = await admin
      .from("site_sections")
      .select("published")
      .eq("page", page)
      .maybeSingle();
    if (readError) {
      return NextResponse.json(
        { error: isMissingTable(readError) ? MIGRATION_MSG : "No se pudo guardar el orden" },
        { status: isMissingTable(readError) ? 503 : 500 }
      );
    }
    const published = normalizeSections(page, current?.published ?? null);
    const pending = !sameSections(next, published);
    const { error } = await admin.from("site_sections").upsert(
      { page, draft: pending ? next : null, updated_by: user.id, updated_at: new Date().toISOString() },
      { onConflict: "page" }
    );
    if (error) return NextResponse.json({ error: "No se pudo guardar el orden" }, { status: 500 });
    return NextResponse.json({ success: true, pending });
  }

  if (body?.type === "media") {
    if (!isMediaSlot(body.slot)) return NextResponse.json({ error: "Ese espacio no existe" }, { status: 400 });
    const slot: string = body.slot;
    const kind = MEDIA_SLOTS[slot].kind;
    let value: ImageValue | LinkValue | VideoValue | null = null;
    if (body.value !== null) {
      value = parserFor(kind)(body.value);
      if (!value) {
        return NextResponse.json(
          {
            error:
              kind === "image"
                ? "La foto no es válida: elige una del sitio o súbela de nuevo"
                : kind === "video"
                  ? "El video no es válido: pega un enlace de YouTube o Vimeo o elige un archivo de la biblioteca"
                  : "El enlace no es válido: usa una ruta del sitio (/catalog), un ancla (#paquetes) o una dirección https://",
          },
          { status: 422 }
        );
      }
    }

    const { data: current, error: readError } = await admin
      .from("site_media")
      .select("published")
      .eq("slot", slot)
      .maybeSingle();
    if (readError) {
      const missing = isMissingMedia(readError);
      return NextResponse.json(
        { error: missing ? MEDIA_MIGRATION_MSG : "No se pudo guardar el cambio" },
        { status: missing ? 503 : 500 }
      );
    }
    const published = current?.published ?? null;
    const pending = !sameValue(value, published);
    if (!current && !pending) return NextResponse.json({ success: true, pending: false });

    const { error } = await admin.from("site_media").upsert(
      {
        slot,
        kind,
        draft: pending ? value : null,
        draft_pending: pending,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "slot" }
    );
    if (error) {
      // Sin la 069 el CHECK de site_media.kind no acepta 'video'
      if (kind === "video" && (error.code === "23514" || /kind/.test(error.message ?? ""))) {
        return NextResponse.json({ error: VIDEO_MIGRATION_MSG }, { status: 503 });
      }
      return NextResponse.json({ error: "No se pudo guardar el cambio" }, { status: 500 });
    }
    return NextResponse.json({ success: true, pending });
  }

  return NextResponse.json({ error: "Solicitud no válida" }, { status: 400 });
}

/** Publica o descarta todos los borradores: { action: "publish" | "discard" }. */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin, user } = guard;
  const body = await request.json().catch(() => null);
  const action = body?.action;
  if (action !== "publish" && action !== "discard") {
    return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
  }

  // Textos y orden (063), fotos, enlaces y referencias (065) y menú y pie (068).
  // Cada parte que no tenga su migración se salta; si no hay ninguna, se avisa.
  const texts =
    action === "publish"
      ? await admin.rpc("publish_site_content", { p_user: user.id })
      : await admin.rpc("discard_site_content");
  const media =
    action === "publish"
      ? await admin.rpc("publish_site_media", { p_user: user.id })
      : await admin.rpc("discard_site_media");
  const nav =
    action === "publish"
      ? await admin.rpc("publish_site_nav", { p_user: user.id })
      : await admin.rpc("discard_site_nav");
  const parts = [
    { res: texts, missing: !!texts.error && (isMissingTable(texts.error) || texts.error.code === "PGRST202" || texts.error.code === "42883") },
    { res: media, missing: !!media.error && isMissingMedia(media.error) },
    { res: nav, missing: !!nav.error && isMissingNav(nav.error) },
  ];
  const failed = parts.find((p) => p.res.error && !p.missing);
  const allMissing = parts.every((p) => p.missing);
  if (failed || allMissing) {
    if (failed) console.error("[admin/site-content]", failed.res.error);
    return NextResponse.json(
      { error: allMissing ? MIGRATION_MSG : "No se pudieron aplicar los cambios" },
      { status: allMissing ? 503 : 500 }
    );
  }
  if (action === "publish") revalidateSite();
  return NextResponse.json({
    success: true,
    changed: (Number(texts.data) || 0) + (Number(media.data) || 0) + (Number(nav.data) || 0),
  });
}
