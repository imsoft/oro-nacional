// Biblioteca de medios (migración 069): tipos y reglas compartidas entre el
// servidor, el panel (/admin/medios) y el editor de la página. Sin
// dependencias de servidor.
import { MAX_VIDEO_BYTES, MEDIA_BUCKET, VIDEO_MIME_TYPES } from "./video";

export type MediaAssetKind = "image" | "video";

/** Archivo de la biblioteca, tal como lo devuelve /api/admin/media. */
export interface MediaAsset {
  /** UUID de media_assets, o «storage:<ruta>» si falta la migración 069 */
  id: string;
  bucket: string;
  path: string;
  url: string;
  kind: MediaAssetKind;
  mime: string | null;
  size: number | null;
  width: number | null;
  height: number | null;
  duration: number | null;
  altEs: string;
  altEn: string;
  name: string;
  createdAt: string | null;
}

export interface MediaListResponse {
  /** false si falta la migración 069 (se listan los archivos de Storage, sin datos) */
  available: boolean;
  assets: MediaAsset[];
}

/** Dónde se usa un archivo (para no borrarlo si está en uso). */
export interface MediaUsage {
  where: string;
  detail: string;
}

/** Carpetas del bucket a las que el panel puede subir. */
export const UPLOAD_FOLDERS = ["sitio", "broqueles"] as const;
export type UploadFolder = (typeof UPLOAD_FOLDERS)[number];

export { MEDIA_BUCKET, MAX_VIDEO_BYTES };

/**
 * Máximo por foto. Las fotos suben directo del navegador a Storage con URL
 * firmada, así que ya no les aplica el límite de ~4.5 MB de las funciones de
 * Vercel.
 */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export const IMAGE_MIME_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Extensión y tipo de un archivo que se quiere subir, o el error para mostrar. */
export function checkUpload(
  contentType: string,
  size: number,
  allow: MediaAssetKind[] = ["image", "video"]
): { ok: true; kind: MediaAssetKind; ext: string } | { ok: false; error: string } {
  const imageExt = IMAGE_MIME_TYPES[contentType];
  const videoExt = VIDEO_MIME_TYPES[contentType];
  if (imageExt && allow.includes("image")) {
    if (!(size > 0)) return { ok: false, error: "El archivo está vacío." };
    if (size > MAX_IMAGE_BYTES) return { ok: false, error: "La foto pesa más de 10 MB: usa una más ligera." };
    return { ok: true, kind: "image", ext: imageExt };
  }
  if (videoExt && allow.includes("video")) {
    if (!(size > 0)) return { ok: false, error: "El archivo está vacío." };
    if (size > MAX_VIDEO_BYTES) {
      return { ok: false, error: "El video pesa más de 50 MB. Comprímelo o súbelo a YouTube o Vimeo y pega el enlace." };
    }
    return { ok: true, kind: "video", ext: videoExt };
  }
  if (allow.length === 1 && allow[0] === "image") return { ok: false, error: "La foto debe ser JPG, PNG o WebP." };
  if (allow.length === 1 && allow[0] === "video") return { ok: false, error: "El video debe ser MP4 o WebM." };
  return { ok: false, error: "Sube una foto (JPG, PNG o WebP) o un video (MP4 o WebM)." };
}

/** Nombre de archivo limpio para la ruta de Storage. */
export function slugFileName(name: string, fallback = "archivo"): string {
  return (
    name
      .replace(/\.[^.]+$/, "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || fallback
  );
}

/** Tamaño legible (2.4 MB). */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Nombre para mostrar a partir de la ruta (sin la marca de tiempo). */
export function displayName(path: string): string {
  const file = path.split("/").pop() ?? path;
  return file.replace(/^\d{10,}-[a-z0-9]{4,8}-/, "");
}
