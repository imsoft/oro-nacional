import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { SITE_IMAGE_LIBRARY, SITE_MEDIA_BUCKET, SITE_MEDIA_FOLDER } from "@/lib/site-content/media";

export const dynamic = "force-dynamic";

const MAX_BYTES = 6 * 1024 * 1024;
/** El navegador convierte a JPG o PNG lo demás (toPdfFriendlyImage); WebP se acepta si no pudo. */
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Fotos para «O elige una del sitio»: las del diseño y las subidas desde la
 * página o el panel (carpeta sitio/ del bucket), las más recientes primero.
 */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  let uploaded: string[] = [];
  try {
    const { data, error } = await admin.storage
      .from(SITE_MEDIA_BUCKET)
      .list(SITE_MEDIA_FOLDER, { limit: 60, sortBy: { column: "created_at", order: "desc" } });
    if (!error) {
      uploaded = (data ?? [])
        .filter((f) => f.id && /\.(jpe?g|png|webp)$/i.test(f.name))
        .map((f) => admin.storage.from(SITE_MEDIA_BUCKET).getPublicUrl(`${SITE_MEDIA_FOLDER}/${f.name}`).data.publicUrl);
    }
  } catch {
    uploaded = [];
  }
  return NextResponse.json({ uploaded, site: SITE_IMAGE_LIBRARY });
}

/**
 * Sube una foto para una página o una referencia. Solo la sube: se usa
 * hasta que el admin la acepta (borrador) y publica.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Falta la foto" }, { status: 400 });
  }
  const ext = TYPES[file.type];
  if (!ext) {
    return NextResponse.json({ error: "La foto debe ser JPG, PNG o WebP" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "La foto pesa más de 6 MB" }, { status: 400 });
  }

  const base =
    file.name
      .replace(/\.[^.]+$/, "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "foto";
  const path = `${SITE_MEDIA_FOLDER}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${base}.${ext}`;
  const { error } = await admin.storage
    .from(SITE_MEDIA_BUCKET)
    .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
  if (error) {
    console.error("[admin/site-content] subir foto:", error);
    return NextResponse.json({ error: "No se pudo subir la foto" }, { status: 500 });
  }
  const { data } = admin.storage.from(SITE_MEDIA_BUCKET).getPublicUrl(path);
  return NextResponse.json({ success: true, url: data.publicUrl });
}
