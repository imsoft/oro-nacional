import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { MEDIA_BUCKET, slugFileName } from "@/lib/media/library";
import { PDF_DOC_RE, PDF_MAX_BYTES, PDF_UPLOAD_FOLDER } from "@/lib/broquel-catalog/pdf-uploads";

export const dynamic = "force-dynamic";

/**
 * URL firmada para subir un PDF propio directo a Storage (carpeta pdfs/).
 * Body: { doc, name, contentType, size }. Solo admin; el archivo no pasa por
 * esta función. Después se asigna con POST /api/admin/catalog-pdfs.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const body = await request.json().catch(() => null);
  const doc = typeof body?.doc === "string" ? body.doc : "";
  if (!PDF_DOC_RE.test(doc)) return NextResponse.json({ error: "Solicitud no válida" }, { status: 400 });
  if (body?.contentType !== "application/pdf") {
    return NextResponse.json({ error: "Elige un archivo PDF." }, { status: 400 });
  }
  const size = Number(body?.size) || 0;
  if (size <= 0 || size > PDF_MAX_BYTES) {
    return NextResponse.json({ error: "El PDF debe pesar menos de 25 MB." }, { status: 400 });
  }

  const name = typeof body?.name === "string" ? body.name.replace(/\.pdf$/i, "") : "documento";
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `${PDF_UPLOAD_FOLDER}/${doc}-${stamp}-${slugFileName(name, "documento")}.pdf`;
  const { data, error } = await guard.admin.storage.from(MEDIA_BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error("[admin/catalog-pdfs] firmar:", error);
    return NextResponse.json({ error: "No se pudo preparar la subida" }, { status: 500 });
  }
  return NextResponse.json({ bucket: MEDIA_BUCKET, path: data.path, token: data.token });
}
