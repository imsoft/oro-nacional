// Biblioteca de medios y subidas directas a Storage (migración 069). SOLO
// servidor: usa el cliente con service role que entrega guardAdmin.
//
// Subidas: el navegador pide una URL firmada (signUpload), sube el archivo
// directo a Supabase Storage (uploadToSignedUrl) y después avisa para que se
// registre en la biblioteca (registerAsset). Así el archivo no pasa por la
// función de Vercel, que corta los cuerpos de petición en ~4.5 MB.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  checkUpload,
  displayName,
  MEDIA_BUCKET,
  slugFileName,
  UPLOAD_FOLDERS,
  type MediaAsset,
  type MediaAssetKind,
  type MediaListResponse,
  type MediaUsage,
  type UploadFolder,
} from "./library";
import { isSafeObjectPath, storagePublicPrefix } from "./video";
import { MEDIA_SLOTS } from "@/lib/site-content/media";

if (typeof window !== "undefined") {
  throw new Error("lib/media/server solo puede usarse en el servidor");
}

/** La migración 069 no se ha corrido (tabla o columna inexistente). */
export const isMissingMediaLibrary = (error: { code?: string; message?: string } | null | undefined) =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.code === "PGRST204" ||
    error.code === "42703" ||
    /media_assets|video_url/.test(error.message ?? ""));

export const MEDIA_MIGRATION_MSG = "Falta correr la migración 069_media_library.sql en Supabase.";

export const isUploadFolder = (v: unknown): v is UploadFolder =>
  typeof v === "string" && (UPLOAD_FOLDERS as readonly string[]).includes(v);

export const publicUrlOf = (admin: SupabaseClient, bucket: string, path: string) =>
  admin.storage.from(bucket).getPublicUrl(path).data.publicUrl;

/** Ruta dentro del bucket de medios a partir de su URL pública, o null. */
export function pathFromUrl(url: string): string | null {
  const prefix = storagePublicPrefix(MEDIA_BUCKET);
  if (!prefix || !url.startsWith(prefix)) return null;
  const path = decodeURIComponent(url.slice(prefix.length).split("?")[0]);
  return isSafeObjectPath(path) ? path : null;
}

export type SignResult =
  | { ok: true; bucket: string; path: string; token: string; url: string; kind: MediaAssetKind }
  | { ok: false; status: number; error: string };

/**
 * URL firmada para que el navegador suba un archivo a una carpeta del bucket.
 * El tamaño y el tipo que declara el navegador se revisan aquí y otra vez al
 * registrar (con los datos reales de Storage).
 */
export async function signUpload(
  admin: SupabaseClient,
  input: { folder: UploadFolder; name: string; contentType: string; size: number; allow?: MediaAssetKind[]; prefix?: string }
): Promise<SignResult> {
  const check = checkUpload(input.contentType, input.size, input.allow);
  if (!check.ok) return { ok: false, status: 400, error: check.error };
  const base = slugFileName(input.name, check.kind === "video" ? "video" : "foto");
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const prefix = input.prefix ? `${input.prefix.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40)}-` : "";
  const path = `${input.folder}/${prefix}${stamp}-${base}.${check.ext}`;
  const { data, error } = await admin.storage.from(MEDIA_BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error("[media] firmar subida:", error);
    return { ok: false, status: 500, error: "No se pudo preparar la subida" };
  }
  return { ok: true, bucket: MEDIA_BUCKET, path: data.path, token: data.token, url: publicUrlOf(admin, MEDIA_BUCKET, data.path), kind: check.kind };
}

/** Tamaño y tipo reales de un archivo subido, o null si no existe. */
export async function statObject(
  admin: SupabaseClient,
  path: string
): Promise<{ size: number | null; contentType: string | null } | null> {
  if (!isSafeObjectPath(path)) return null;
  try {
    const { data, error } = await admin.storage.from(MEDIA_BUCKET).info(path);
    if (error || !data) return null;
    const d = data as { size?: number; contentType?: string; metadata?: { size?: number; mimetype?: string } };
    return {
      size: d.size ?? d.metadata?.size ?? null,
      contentType: d.contentType ?? d.metadata?.mimetype ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Revisa un archivo recién subido con URL firmada: que exista, que sea del
 * tipo permitido y que no pase del límite. Si no cumple, se borra.
 */
export async function verifyUpload(
  admin: SupabaseClient,
  path: string,
  allow: MediaAssetKind[] = ["image", "video"]
): Promise<{ ok: true; kind: MediaAssetKind; size: number | null; mime: string | null } | { ok: false; error: string }> {
  const folder = path.split("/")[0];
  if (!isSafeObjectPath(path) || !isUploadFolder(folder)) return { ok: false, error: "Archivo no válido" };
  const stat = await statObject(admin, path);
  if (!stat) return { ok: false, error: "El archivo no se subió completo. Intenta de nuevo." };
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const mime =
    stat.contentType && stat.contentType !== "application/octet-stream"
      ? stat.contentType
      : ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", mp4: "video/mp4", webm: "video/webm" } as Record<string, string>)[ext] ?? "";
  const check = checkUpload(mime, stat.size ?? 1, allow);
  if (!check.ok) {
    await admin.storage.from(MEDIA_BUCKET).remove([path]);
    return { ok: false, error: check.error };
  }
  return { ok: true, kind: check.kind, size: stat.size, mime };
}

export interface RegisterInput {
  path: string;
  kind: MediaAssetKind;
  mime: string | null;
  size: number | null;
  width?: number | null;
  height?: number | null;
  duration?: number | null;
  altEs?: string | null;
  altEn?: string | null;
  name?: string | null;
}

const cleanText = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const cleanInt = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 100000 ? Math.round(n) : null;
};
const cleanDuration = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 86400 ? Math.round(n * 100) / 100 : null;
};

/** Registra (o actualiza) un archivo en media_assets. false si falta la migración 069. */
export async function registerAsset(admin: SupabaseClient, userId: string | null, input: RegisterInput): Promise<{ registered: boolean; id?: string }> {
  const row = {
    bucket: MEDIA_BUCKET,
    path: input.path,
    kind: input.kind,
    mime: input.mime,
    size_bytes: input.size,
    width: cleanInt(input.width),
    height: cleanInt(input.height),
    duration_seconds: input.kind === "video" ? cleanDuration(input.duration) : null,
    alt_es: cleanText(input.altEs, 300) || null,
    alt_en: cleanText(input.altEn, 300) || null,
    original_name: cleanText(input.name, 200) || null,
    created_by: userId,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await admin.from("media_assets").upsert(row, { onConflict: "bucket,path" }).select("id").maybeSingle();
  if (error) {
    if (!isMissingMediaLibrary(error)) console.error("[media] registrar:", error);
    return { registered: false };
  }
  return { registered: true, id: (data as { id: string } | null)?.id };
}

interface AssetRow {
  id: string;
  bucket: string;
  path: string;
  kind: MediaAssetKind;
  mime: string | null;
  size_bytes: number | null;
  width: number | null;
  height: number | null;
  duration_seconds: number | string | null;
  alt_es: string | null;
  alt_en: string | null;
  original_name: string | null;
  created_at: string | null;
}

export const ASSET_COLUMNS =
  "id, bucket, path, kind, mime, size_bytes, width, height, duration_seconds, alt_es, alt_en, original_name, created_at";

export function rowToAsset(admin: SupabaseClient, r: AssetRow): MediaAsset {
  return {
    id: r.id,
    bucket: r.bucket,
    path: r.path,
    url: publicUrlOf(admin, r.bucket, r.path),
    kind: r.kind,
    mime: r.mime,
    size: r.size_bytes == null ? null : Number(r.size_bytes),
    width: r.width,
    height: r.height,
    duration: r.duration_seconds == null ? null : Number(r.duration_seconds),
    altEs: r.alt_es ?? "",
    altEn: r.alt_en ?? "",
    name: r.original_name || displayName(r.path),
    createdAt: r.created_at,
  };
}

const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
const VIDEO_EXT = /\.(mp4|webm)$/i;

/** Sin la migración 069: los archivos de las carpetas del panel, directo de Storage. */
async function listFromStorage(admin: SupabaseClient, kind: MediaAssetKind | null, q: string, limit: number): Promise<MediaAsset[]> {
  const out: MediaAsset[] = [];
  for (const folder of UPLOAD_FOLDERS) {
    const { data, error } = await admin.storage
      .from(MEDIA_BUCKET)
      .list(folder, { limit: 200, sortBy: { column: "created_at", order: "desc" } });
    if (error) continue;
    for (const f of data ?? []) {
      if (!f.id) continue;
      const isImage = IMAGE_EXT.test(f.name);
      const isVideo = VIDEO_EXT.test(f.name);
      if (!isImage && !isVideo) continue;
      const k: MediaAssetKind = isVideo ? "video" : "image";
      if (kind && k !== kind) continue;
      const path = `${folder}/${f.name}`;
      if (q && !path.toLowerCase().includes(q.toLowerCase())) continue;
      const meta = (f.metadata ?? {}) as { size?: number; mimetype?: string };
      out.push({
        id: `storage:${path}`,
        bucket: MEDIA_BUCKET,
        path,
        url: publicUrlOf(admin, MEDIA_BUCKET, path),
        kind: k,
        mime: meta.mimetype ?? null,
        size: meta.size ?? null,
        width: null,
        height: null,
        duration: null,
        altEs: "",
        altEn: "",
        name: displayName(path),
        createdAt: f.created_at ?? null,
      });
    }
  }
  out.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  return out.slice(0, limit);
}

/** Archivos de la biblioteca, los más recientes primero. */
export async function listAssets(
  admin: SupabaseClient,
  opts: { kind?: MediaAssetKind | null; q?: string; limit?: number } = {}
): Promise<MediaListResponse> {
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 500);
  const q = (opts.q ?? "").replace(/[,()*%\\]/g, " ").trim().slice(0, 80);
  let query = admin.from("media_assets").select(ASSET_COLUMNS).order("created_at", { ascending: false }).limit(limit);
  if (opts.kind) query = query.eq("kind", opts.kind);
  if (q) query = query.or(`original_name.ilike.%${q}%,alt_es.ilike.%${q}%,alt_en.ilike.%${q}%,path.ilike.%${q}%`);
  const { data, error } = await query;
  if (error) {
    if (!isMissingMediaLibrary(error)) console.error("[media] listar:", error);
    try {
      return { available: false, assets: await listFromStorage(admin, opts.kind ?? null, q, limit) };
    } catch {
      return { available: false, assets: [] };
    }
  }
  return { available: true, assets: ((data ?? []) as AssetRow[]).map((r) => rowToAsset(admin, r)) };
}

/** Una fila de media_assets por id (null si no existe o falta la migración). */
export async function getAsset(admin: SupabaseClient, id: string): Promise<MediaAsset | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await admin.from("media_assets").select(ASSET_COLUMNS).eq("id", id).maybeSingle();
  if (error || !data) return null;
  return rowToAsset(admin, data as AssetRow);
}

const slotLabel = (slot: string) => MEDIA_SLOTS[slot]?.label ?? slot;

/**
 * Dónde se usa un archivo: fotos y videos de las páginas (publicados o en
 * borrador), referencias, productos (fotos y video), blog, modelos y
 * paquetes del catálogo. Las tablas que no existan se saltan.
 */
export async function findUsages(admin: SupabaseClient, url: string, path: string): Promise<MediaUsage[]> {
  const usages: MediaUsage[] = [];
  const has = (v: unknown) => {
    if (v == null) return false;
    const text = typeof v === "string" ? v : JSON.stringify(v);
    return text.includes(url) || text.includes(path);
  };
  const safe = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch {
      /* tabla o columna inexistente: se salta */
    }
  };

  await Promise.all([
    safe(async () => {
      const { data, error } = await admin.from("site_media").select("slot, published, draft, draft_pending");
      if (error) return;
      for (const r of (data ?? []) as { slot: string; published: unknown; draft: unknown; draft_pending: boolean }[]) {
        if (has(r.published)) usages.push({ where: "Página", detail: slotLabel(r.slot) });
        else if (r.draft_pending && has(r.draft)) usages.push({ where: "Página (borrador)", detail: slotLabel(r.slot) });
      }
    }),
    safe(async () => {
      const { data, error } = await admin.from("site_references").select("id, published, draft");
      if (error) return;
      for (const r of (data ?? []) as { published: { es?: { title?: string } } | null; draft: { es?: { title?: string } } | null }[]) {
        if (has(r.published) || has(r.draft)) {
          usages.push({ where: "Referencias de Nosotros", detail: r.published?.es?.title || r.draft?.es?.title || "Referencia" });
        }
      }
    }),
    safe(async () => {
      const { data, error } = await admin
        .from("product_images")
        .select("product_id, products(name_es)")
        .in("image_url", [url])
        .limit(20);
      if (error) return;
      for (const r of (data ?? []) as { products: { name_es?: string } | { name_es?: string }[] | null }[]) {
        const p = Array.isArray(r.products) ? r.products[0] : r.products;
        usages.push({ where: "Producto (foto)", detail: p?.name_es ?? "Producto" });
      }
    }),
    safe(async () => {
      const { data, error } = await admin.from("products").select("name_es").eq("video_url", url).limit(20);
      if (error) return;
      for (const r of (data ?? []) as { name_es: string }[]) usages.push({ where: "Producto (video)", detail: r.name_es });
    }),
    safe(async () => {
      const { data, error } = await admin.from("blog_posts").select("*").eq("featured_image", url).limit(20);
      if (error) return;
      for (const r of (data ?? []) as { title_es?: string; title?: string }[]) {
        usages.push({ where: "Blog", detail: r.title_es ?? r.title ?? "Artículo" });
      }
    }),
    safe(async () => {
      const { data, error } = await admin
        .from("broquel_catalog")
        .select("code, photo_path, photo_full_path, face_photo_path")
        .or(`photo_path.eq."${url}",photo_full_path.eq."${url}",face_photo_path.eq."${url}"`)
        .limit(20);
      if (error) return;
      for (const r of (data ?? []) as { code: string }[]) usages.push({ where: "Catálogo (modelo)", detail: r.code });
    }),
    safe(async () => {
      // Foto en oreja (migración 076); sin la columna la consulta falla y se ignora
      const { data, error } = await admin.from("broquel_catalog").select("code").eq("ear_photo_path", url).limit(20);
      if (error) return;
      for (const r of (data ?? []) as { code: string }[]) usages.push({ where: "Foto en oreja", detail: r.code });
    }),
    safe(async () => {
      const { data, error } = await admin.from("broquel_packages").select("pairs").eq("photo_path", url).limit(20);
      if (error) return;
      for (const r of (data ?? []) as { pairs: number }[]) usages.push({ where: "Paquete", detail: `${r.pairs} pares` });
    }),
    safe(async () => {
      const { data, error } = await admin.from("hero_images").select("id").eq("image_url", url).limit(5);
      if (error) return;
      if ((data ?? []).length) usages.push({ where: "Portada anterior", detail: "Fotos de la portada" });
    }),
  ]);
  return usages;
}
