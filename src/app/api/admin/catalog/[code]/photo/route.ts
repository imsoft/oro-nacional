import { NextResponse } from "next/server";
import { guardAdmin, revalidateLocalized, revalidateCatalogPdfs, CATALOG_PATHS } from "@/lib/admin/server";

export const dynamic = "force-dynamic";

/** Mismo bucket que las fotos de productos; los modelos van en la carpeta broqueles/. */
const BUCKET = "product-images";
const MAX_BYTES = 6 * 1024 * 1024;
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Sube la foto de un modelo y la asigna a la tarjeta, al zoom o a ambos.
 * photo_path guarda la URL pública completa de Storage; el catálogo la usa
 * tal cual en <img>, igual que las rutas /rediseno/... de la siembra.
 */
export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;
  const code = decodeURIComponent((await params).code);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const kind = String(form?.get("kind") ?? "both");
  if (!(file instanceof File) || !["card", "zoom", "both"].includes(kind)) {
    return NextResponse.json({ error: "Falta la foto" }, { status: 400 });
  }
  const ext = TYPES[file.type];
  if (!ext) {
    return NextResponse.json({ error: "La foto debe ser JPG, PNG o WebP" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "La foto pesa más de 6 MB" }, { status: 400 });
  }

  const { data: model } = await admin.from("broquel_catalog").select("id").eq("code", code).maybeSingle();
  if (!model) return NextResponse.json({ error: "El modelo no existe" }, { status: 404 });

  const safeCode = code.replace(/[^A-Za-z0-9_-]/g, "_");
  const path = `broqueles/${safeCode}-${Date.now()}.${ext}`;
  const { error: uploadError } = await admin.storage
    .from(BUCKET)
    .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
  if (uploadError) {
    console.error("[admin/catalog] foto:", uploadError);
    return NextResponse.json({ error: "No se pudo subir la foto" }, { status: 500 });
  }
  const { data: pub } = admin.storage.from(BUCKET).getPublicUrl(path);

  const update: Record<string, string> = {};
  if (kind !== "zoom") update.photo_path = pub.publicUrl;
  if (kind !== "card") update.photo_full_path = pub.publicUrl;

  const { error } = await admin.from("broquel_catalog").update(update).eq("code", code);
  if (error) {
    console.error("[admin/catalog] foto (guardar):", error);
    await admin.storage.from(BUCKET).remove([path]);
    return NextResponse.json({ error: "No se pudo guardar la foto" }, { status: 500 });
  }

  revalidateLocalized(CATALOG_PATHS);
  revalidateCatalogPdfs();
  return NextResponse.json({ success: true, url: pub.publicUrl, ...update });
}
