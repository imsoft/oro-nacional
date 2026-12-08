import { NextResponse } from "next/server";
import { guardAdmin, revalidateLocalized, revalidateCatalogPdfs, CATALOG_PATHS } from "@/lib/admin/server";
import { publicUrlOf, statObject } from "@/lib/media/server";
import { MEDIA_BUCKET } from "@/lib/media/library";

export const dynamic = "force-dynamic";

/**
 * Asigna a un modelo una foto ya subida (tarjeta, zoom o ambos).
 * Body JSON: { path: "broqueles/<archivo>.jpg", kind: "card" | "zoom" | "both" }.
 *
 * La foto la sube el navegador directo a Storage con URL firmada
 * (src/lib/media/upload-client.ts, carpeta broqueles/), ya convertida a JPG o
 * PNG para los PDF; así no pasa por esta función (Vercel corta los cuerpos en
 * ~4.5 MB). photo_path guarda la URL pública completa de Storage; el catálogo
 * la usa tal cual en <img>, igual que las rutas /rediseno/... de la siembra.
 */
export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;
  const code = decodeURIComponent((await params).code);

  const body = await request.json().catch(() => null);
  const path = typeof body?.path === "string" ? body.path : "";
  const kind = String(body?.kind ?? "both");
  if (!/^broqueles\/[A-Za-z0-9_.-]+\.(jpe?g|png|webp)$/i.test(path) || path.includes("..") || !["card", "zoom", "both"].includes(kind)) {
    return NextResponse.json({ error: "Falta la foto" }, { status: 400 });
  }
  if (!(await statObject(admin, path))) {
    return NextResponse.json({ error: "La foto no se subió completa. Intenta de nuevo." }, { status: 400 });
  }

  const { data: model } = await admin.from("broquel_catalog").select("id").eq("code", code).maybeSingle();
  if (!model) return NextResponse.json({ error: "El modelo no existe" }, { status: 404 });

  const url = publicUrlOf(admin, MEDIA_BUCKET, path);
  const update: Record<string, string> = {};
  if (kind !== "zoom") update.photo_path = url;
  if (kind !== "card") update.photo_full_path = url;

  const { error } = await admin.from("broquel_catalog").update(update).eq("code", code);
  if (error) {
    console.error("[admin/catalog] foto (guardar):", error);
    return NextResponse.json({ error: "No se pudo guardar la foto" }, { status: 500 });
  }

  revalidateLocalized(CATALOG_PATHS);
  revalidateCatalogPdfs();
  return NextResponse.json({ success: true, url, ...update });
}
