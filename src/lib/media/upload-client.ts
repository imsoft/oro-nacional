// Subida directa del navegador a Supabase Storage (sin pasar el archivo por
// una función de Vercel, que corta los cuerpos en ~4.5 MB):
//   1. POST /api/admin/media/sign  → el servidor revisa que sea admin y firma
//   2. uploadToSignedUrl            → el navegador sube a Storage
//   3. POST /api/admin/media        → el servidor revisa el archivo y lo
//      registra en la biblioteca (si falta la migración 069 solo lo revisa)
// Las fotos se convierten antes a JPG o PNG (toPdfFriendlyImage) porque los
// PDF del catálogo solo leen esos formatos.
import { supabase } from "@/lib/supabase/client";
import { adminFetch, toPdfFriendlyImage } from "@/lib/admin/client";
import { checkUpload, type MediaAsset, type MediaAssetKind, type UploadFolder } from "./library";

export interface UploadOptions {
  folder?: UploadFolder;
  /** Tipos permitidos (por omisión fotos y videos) */
  allow?: MediaAssetKind[];
  altEs?: string;
  altEn?: string;
  /** Prefijo del nombre en Storage (p. ej. la clave del modelo) */
  prefix?: string;
}

export interface UploadResult {
  url: string;
  path: string;
  kind: MediaAssetKind;
  /** Fila de la biblioteca, o null si falta la migración 069 */
  asset: MediaAsset | null;
}

/** Ancho y alto de una foto, o duración y medidas de un video (si el navegador las puede leer). */
async function readDimensions(file: File, kind: MediaAssetKind): Promise<{ width?: number; height?: number; duration?: number }> {
  try {
    if (kind === "image") {
      const bitmap = await createImageBitmap(file);
      const out = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return out;
    }
    const url = URL.createObjectURL(file);
    try {
      return await new Promise((resolve) => {
        const video = document.createElement("video");
        const timer = setTimeout(() => resolve({}), 6000);
        video.preload = "metadata";
        video.muted = true;
        video.onloadedmetadata = () => {
          clearTimeout(timer);
          resolve({
            width: video.videoWidth || undefined,
            height: video.videoHeight || undefined,
            duration: Number.isFinite(video.duration) ? video.duration : undefined,
          });
        };
        video.onerror = () => {
          clearTimeout(timer);
          resolve({});
        };
        video.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return {};
  }
}

/** Sube una foto o un video a Storage y lo registra en la biblioteca. */
export async function uploadMedia(original: File, opts: UploadOptions = {}): Promise<UploadResult> {
  const allow = opts.allow ?? ["image", "video"];
  const isImage = original.type.startsWith("image/");
  if (isImage && !allow.includes("image")) throw new Error("Elige un video (MP4 o WebM).");
  if (!isImage && !original.type.startsWith("video/")) {
    throw new Error(allow.includes("video") ? "Elige una foto (JPG, PNG o WebP) o un video (MP4 o WebM)." : "Elige un archivo de imagen (JPG, PNG o WebP).");
  }
  const file = isImage ? await toPdfFriendlyImage(original) : original;
  const check = checkUpload(file.type, file.size, allow);
  if (!check.ok) throw new Error(check.error);

  const signed = await adminFetch<{ bucket: string; path: string; token: string; url: string }>("/api/admin/media/sign", {
    method: "POST",
    body: JSON.stringify({
      folder: opts.folder ?? "sitio",
      name: file.name,
      contentType: file.type,
      size: file.size,
      allow,
      prefix: opts.prefix,
    }),
  });

  const { error } = await supabase.storage
    .from(signed.bucket)
    .uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type, cacheControl: "31536000" });
  if (error) {
    console.error("[media] subir:", error);
    throw new Error(
      /exceed|too large|413/i.test(error.message)
        ? "El archivo pasa del límite de Supabase Storage. Usa uno más ligero."
        : "No se pudo subir el archivo. Revisa tu conexión e intenta de nuevo."
    );
  }

  const dims = await readDimensions(file, check.kind);
  const done = await adminFetch<{ url: string; asset: MediaAsset | null }>("/api/admin/media", {
    method: "POST",
    body: JSON.stringify({
      path: signed.path,
      allow,
      name: original.name,
      altEs: opts.altEs ?? "",
      altEn: opts.altEn ?? "",
      ...dims,
    }),
  });
  return { url: done.url, path: signed.path, kind: check.kind, asset: done.asset };
}
