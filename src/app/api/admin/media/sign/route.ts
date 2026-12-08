import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { isUploadFolder, signUpload } from "@/lib/media/server";
import type { MediaAssetKind } from "@/lib/media/library";

export const dynamic = "force-dynamic";

/**
 * URL firmada para subir un archivo directo a Storage desde el navegador.
 * Body: { folder: "sitio" | "broqueles", name, contentType, size, allow?, prefix? }.
 * Solo admin. El archivo no pasa por esta función.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const body = await request.json().catch(() => null);
  if (!body || !isUploadFolder(body.folder)) {
    return NextResponse.json({ error: "Solicitud no válida" }, { status: 400 });
  }
  const allow = (Array.isArray(body.allow) ? body.allow : ["image", "video"]).filter(
    (k: unknown): k is MediaAssetKind => k === "image" || k === "video"
  );
  // Las fotos de los modelos del catálogo solo pueden ser fotos
  const finalAllow: MediaAssetKind[] = body.folder === "broqueles" ? ["image"] : allow.length ? allow : ["image", "video"];
  const result = await signUpload(guard.admin, {
    folder: body.folder,
    name: typeof body.name === "string" ? body.name : "archivo",
    contentType: typeof body.contentType === "string" ? body.contentType : "",
    size: Number(body.size) || 0,
    allow: finalAllow,
    prefix: typeof body.prefix === "string" ? body.prefix : undefined,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ bucket: result.bucket, path: result.path, token: result.token, url: result.url, kind: result.kind });
}
