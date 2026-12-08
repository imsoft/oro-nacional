// Video opcional del producto (products.video_url, migración 069), para el
// formulario del panel y la importación desde Excel. Usa la sesión del admin
// en el navegador (las políticas de products ya permiten escribir al admin).
// Se lee y guarda aparte del resto del producto para que, sin la migración,
// crear y editar productos funcione igual que antes.
import { supabase } from "@/lib/supabase/client";
import { parseVideoUrl, videoToUrl } from "./video";

const isMissingColumn = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42703" || error.code === "PGRST204" || /video_url/.test(error.message ?? ""));

/** Video guardado de un producto; available = false si falta la migración 069. */
export async function loadProductVideo(productId?: string | null): Promise<{ available: boolean; url: string }> {
  const query = supabase.from("products").select("video_url").limit(1);
  const { data, error } = productId ? await query.eq("id", productId) : await query;
  if (error) return { available: !isMissingColumn(error), url: "" };
  const row = (data ?? [])[0] as { video_url?: string | null } | undefined;
  return { available: true, url: productId ? (row?.video_url ?? "") : "" };
}

/**
 * Valida y normaliza lo que escribió el admin: enlace de YouTube o Vimeo o
 * URL de un video de la biblioteca. Vacío = sin video.
 */
export function normalizeProductVideo(input: string): { ok: true; url: string | null } | { ok: false; error: string } {
  const raw = input.trim();
  if (!raw) return { ok: true, url: null };
  const parsed = parseVideoUrl(raw);
  if (!parsed) {
    return { ok: false, error: "El video debe ser un enlace de YouTube o Vimeo, o un video de la biblioteca." };
  }
  return { ok: true, url: videoToUrl(parsed) };
}

/** Guarda el video del producto. Devuelve el error para mostrar, o null. */
export async function saveProductVideo(productId: string, url: string | null): Promise<string | null> {
  const { error } = await supabase.from("products").update({ video_url: url }).eq("id", productId);
  if (!error) return null;
  if (isMissingColumn(error)) return "Para guardar el video falta correr la migración 069_media_library.sql en Supabase.";
  console.error("[productos] video:", error);
  return "No se pudo guardar el video del producto.";
}
