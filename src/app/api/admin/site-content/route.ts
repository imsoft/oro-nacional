import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { guardAdmin } from "@/lib/admin/server";
import { getMessageAt, MARK_CHARS_RE, type Messages } from "@/lib/site-content/messages";
import { validateEdit } from "@/lib/site-content/icu";
import { SITE_CONTENT_TAG } from "@/lib/site-content/server";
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
  sameValue,
  type ImageValue,
  type LinkValue,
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

interface MediaState {
  available: boolean;
  rows: SiteMediaRow[];
  referencesPending: number;
}

/** Fotos y enlaces guardados y referencias pendientes (migración 065). */
async function readMedia(admin: SupabaseClient): Promise<MediaState> {
  const [media, refs] = await Promise.all([
    admin.from("site_media").select("slot, kind, published, draft, draft_pending"),
    admin.from("site_references").select("id", { count: "exact", head: true }).eq("draft_pending", true),
  ]);
  if (media.error || refs.error) return { available: false, rows: [], referencesPending: 0 };
  const rows = ((media.data ?? []) as { slot: string; kind: "image" | "link"; published: unknown; draft: unknown; draft_pending: boolean }[])
    .filter((r) => isMediaSlot(r.slot, r.kind))
    .map((r) => {
      const parse = r.kind === "image" ? parseImageValue : parseLinkValue;
      return {
        slot: r.slot,
        kind: r.kind,
        published: parse(r.published),
        draft: parse(r.draft),
        pending: r.draft_pending,
      };
    });
  return { available: true, rows, referencesPending: refs.count ?? 0 };
}

/** Regenera todas las páginas públicas (los textos salen en el encabezado y el pie). */
function revalidateSite() {
  revalidateTag(SITE_CONTENT_TAG, { expire: 0 });
  revalidatePath("/[locale]", "layout");
}

/** Estado de textos y secciones: borradores, publicados y cuántos cambios faltan por publicar. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const [texts, sections, media] = await Promise.all([
    admin.from("site_content").select("key, locale, published_value, draft_value, draft_pending, updated_at"),
    admin.from("site_sections").select("page, published, draft, updated_at"),
    readMedia(admin),
  ]);
  const mediaPending = media.rows.filter((r) => r.pending).length + media.referencesPending;
  if (texts.error || sections.error) {
    const error = texts.error ?? sections.error;
    if (isMissingTable(error)) {
      const empty: SiteContentState = {
        available: false,
        mediaAvailable: media.available,
        texts: [],
        sections: SITE_PAGES.map((page) => ({ page, published: defaultSections(page), draft: null })),
        media: media.rows,
        referencesPending: media.referencesPending,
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
    texts: textRows,
    sections: sectionRows,
    media: media.rows,
    referencesPending: media.referencesPending,
    pending: textRows.filter((r) => r.pending).length + sectionRows.filter((r) => r.draft).length + mediaPending,
  };
  return NextResponse.json(state);
}

/**
 * Guarda un borrador.
 * - Texto: { type: "text", key, locale, value } (value null = volver al original)
 * - Secciones: { type: "sections", page, order, hidden }
 * - Foto o enlace: { type: "media", slot, value } (value null = volver al
 *   original; foto { src, y }, enlace { href })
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
    let value: ImageValue | LinkValue | null = null;
    if (body.value !== null) {
      value = kind === "image" ? parseImageValue(body.value) : parseLinkValue(body.value);
      if (!value) {
        return NextResponse.json(
          {
            error:
              kind === "image"
                ? "La foto no es válida: elige una del sitio o súbela de nuevo"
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
    if (error) return NextResponse.json({ error: "No se pudo guardar el cambio" }, { status: 500 });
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

  // Textos y orden (063) y después fotos, enlaces y referencias (065)
  const texts =
    action === "publish"
      ? await admin.rpc("publish_site_content", { p_user: user.id })
      : await admin.rpc("discard_site_content");
  const media =
    action === "publish"
      ? await admin.rpc("publish_site_media", { p_user: user.id })
      : await admin.rpc("discard_site_media");
  const textsMissing = !!texts.error && (isMissingTable(texts.error) || texts.error.code === "PGRST202" || texts.error.code === "42883");
  const mediaMissing = !!media.error && isMissingMedia(media.error);
  if ((texts.error && !textsMissing) || (media.error && !mediaMissing) || (textsMissing && mediaMissing)) {
    const missing = textsMissing && mediaMissing;
    if (!missing) console.error("[admin/site-content]", texts.error ?? media.error);
    return NextResponse.json(
      { error: missing ? MIGRATION_MSG : "No se pudieron aplicar los cambios" },
      { status: missing ? 503 : 500 }
    );
  }
  if (action === "publish") revalidateSite();
  return NextResponse.json({
    success: true,
    changed: (Number(texts.data) || 0) + (Number(media.data) || 0),
  });
}
