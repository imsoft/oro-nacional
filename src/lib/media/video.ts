// Videos del sitio (migración 069): enlaces de YouTube o Vimeo y archivos
// subidos a Storage. Sin dependencias: sirve en el servidor, en el editor de
// la página, en el panel y en la importación desde Excel.
//
// Los videos de YouTube se insertan con youtube-nocookie.com y los de Vimeo
// con player.vimeo.com (dnt=1): son los únicos orígenes permitidos en el
// frame-src de la CSP (next.config.ts). Los archivos se sirven desde Storage
// (media-src).

/** Video de un espacio del sitio o de un producto. */
export type VideoValue =
  | { provider: "file"; src: string }
  | { provider: "youtube"; id: string }
  | { provider: "vimeo"; id: string; hash?: string };

/** Tipos de archivo de video que se aceptan al subir. */
export const VIDEO_MIME_TYPES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
};

/** Máximo por archivo de video (el límite por archivo de Supabase en el plan gratuito también es 50 MB). */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{5,12}$/;
const VIMEO_HASH = /^[A-Za-z0-9]{6,20}$/;

/** Bucket y prefijo público de los archivos subidos (mismo proyecto de Supabase). */
export const MEDIA_BUCKET = "product-images";

export function storagePublicPrefix(bucket = MEDIA_BUCKET): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base.replace(/\/+$/, "")}/storage/v1/object/public/${bucket}/`;
}

/** Ruta dentro del bucket (carpeta/archivo.ext) segura: sin «..», sin barras al inicio. */
export function isSafeObjectPath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= 300 &&
    !path.startsWith("/") &&
    !path.includes("..") &&
    !path.includes("//") &&
    /^[A-Za-z0-9_.\-/]+$/.test(path)
  );
}

/** URL pública de Storage del bucket de medios con la extensión dada, o false. */
export function isStorageUrl(src: unknown, ext: RegExp): src is string {
  if (typeof src !== "string" || src.length > 500) return false;
  const prefix = storagePublicPrefix();
  if (!prefix || !src.startsWith(prefix)) return false;
  const path = src.slice(prefix.length);
  return isSafeObjectPath(path) && ext.test(path);
}

export const isVideoFileUrl = (src: unknown): src is string => isStorageUrl(src, /\.(mp4|webm)$/i);

/**
 * Lee un enlace de YouTube o Vimeo (o la URL de un archivo de video de
 * Storage) y devuelve el video, o null si no es válido.
 * Acepta youtube.com/watch?v=, youtu.be/, /shorts/, /embed/, /live/,
 * youtube-nocookie.com, vimeo.com/ID[/hash] y player.vimeo.com/video/ID?h=.
 */
export function parseVideoUrl(input: unknown): VideoValue | null {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  if (!raw || raw.length > 500) return null;
  if (isVideoFileUrl(raw)) return { provider: "file", src: raw };

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "youtu.be") {
    const id = parts[0] ?? "";
    return YT_ID.test(id) ? { provider: "youtube", id } : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    let id = "";
    if (parts[0] === "watch") id = url.searchParams.get("v") ?? "";
    else if (["embed", "shorts", "live", "v"].includes(parts[0] ?? "")) id = parts[1] ?? "";
    return YT_ID.test(id) ? { provider: "youtube", id } : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    // player.vimeo.com/video/ID?h=HASH · vimeo.com/ID/HASH · vimeo.com/channels/x/ID
    const idIndex = parts.findIndex((p) => VIMEO_ID.test(p));
    if (idIndex < 0) return null;
    const id = parts[idIndex];
    const hash = url.searchParams.get("h") ?? parts[idIndex + 1] ?? "";
    return VIMEO_HASH.test(hash) && !VIMEO_ID.test(hash) ? { provider: "vimeo", id, hash } : { provider: "vimeo", id };
  }
  return null;
}

/** Valor de video guardado (JSON de site_media) validado, o null. */
export function parseVideoValue(raw: unknown): VideoValue | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.provider === "file") return isVideoFileUrl(o.src) ? { provider: "file", src: o.src } : null;
  if (o.provider === "youtube") return typeof o.id === "string" && YT_ID.test(o.id) ? { provider: "youtube", id: o.id } : null;
  if (o.provider === "vimeo" && typeof o.id === "string" && VIMEO_ID.test(o.id)) {
    return typeof o.hash === "string" && VIMEO_HASH.test(o.hash)
      ? { provider: "vimeo", id: o.id, hash: o.hash }
      : { provider: "vimeo", id: o.id };
  }
  return null;
}

/** URL para guardar (products.video_url) y para mostrar en el panel. */
export function videoToUrl(v: VideoValue): string {
  if (v.provider === "file") return v.src;
  if (v.provider === "youtube") return `https://www.youtube.com/watch?v=${v.id}`;
  return `https://vimeo.com/${v.id}${v.hash ? `/${v.hash}` : ""}`;
}

/**
 * URL del reproductor insertado (iframe). background = video de fondo:
 * automático, sin sonido, en bucle y sin controles.
 */
export function videoEmbedUrl(v: VideoValue, opts: { background?: boolean } = {}): string | null {
  if (v.provider === "youtube") {
    const q = new URLSearchParams({ rel: "0", playsinline: "1", modestbranding: "1" });
    if (opts.background) {
      q.set("autoplay", "1");
      q.set("mute", "1");
      q.set("loop", "1");
      q.set("playlist", v.id);
      q.set("controls", "0");
      q.set("disablekb", "1");
    }
    return `https://www.youtube-nocookie.com/embed/${v.id}?${q.toString()}`;
  }
  if (v.provider === "vimeo") {
    const q = new URLSearchParams({ dnt: "1" });
    if (v.hash) q.set("h", v.hash);
    if (opts.background) q.set("background", "1");
    return `https://player.vimeo.com/video/${v.id}?${q.toString()}`;
  }
  return null;
}

/** Descripción corta para el panel y el editor. */
export function videoLabel(v: VideoValue): string {
  if (v.provider === "youtube") return `YouTube · ${v.id}`;
  if (v.provider === "vimeo") return `Vimeo · ${v.id}`;
  const name = v.src.split("/").pop() ?? "";
  return `Archivo · ${decodeURIComponent(name).replace(/^\d+-[a-z0-9]+-/, "")}`;
}

/** Duración legible (1:05). */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "";
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
