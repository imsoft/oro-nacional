import { NextResponse } from "next/server";
import { guardAdmin, revalidateCatalogPdfs } from "@/lib/admin/server";
import { publicUrlOf, statObject } from "@/lib/media/server";
import { MEDIA_BUCKET } from "@/lib/media/library";
import {
  PDF_DOC_RE,
  PDF_MAX_BYTES,
  PDF_PATH_RE,
  type CatalogPdfUpload,
  type CatalogPdfUploadsResponse,
} from "@/lib/broquel-catalog/pdf-uploads";

export const dynamic = "force-dynamic";

const MISSING_076 = "Falta correr la migración 076 en el SQL Editor de Supabase.";

/** La tabla no existe todavía (migración 076 sin correr). */
const isMissingTable = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "PGRST205" || /catalog_pdf_uploads/.test(error.message ?? ""));

const isLocale = (v: unknown): v is "es" | "en" => v === "es" || v === "en";

/** Paquetes cuyo PDF hay que regenerar además de los del diseño. */
const pairsOf = (doc: string) => {
  const m = /^paquete-(\d+)$/.exec(doc);
  return m ? [Number(m[1])] : [];
};

/** PDFs propios subidos (Productos › PDFs del sitio). */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { data, error } = await guard.admin
    .from("catalog_pdf_uploads")
    .select("doc, locale, path, url, file_name, size_bytes, uploaded_at")
    .order("doc");
  if (isMissingTable(error)) return NextResponse.json({ ready: false, uploads: [] } satisfies CatalogPdfUploadsResponse);
  if (error) {
    console.error("[admin/catalog-pdfs] leer:", error);
    return NextResponse.json({ error: "No se pudieron leer los PDFs" }, { status: 500 });
  }
  return NextResponse.json({ ready: true, uploads: (data ?? []) as CatalogPdfUpload[] } satisfies CatalogPdfUploadsResponse);
}

/**
 * Asigna un PDF ya subido (con URL firmada de /api/admin/catalog-pdfs/sign) a
 * un documento en uno o dos idiomas.
 * Body: { doc, locales: ["es"] | ["en"] | ["es","en"], path, fileName }.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const body = await request.json().catch(() => null);
  const doc = typeof body?.doc === "string" ? body.doc : "";
  const path = typeof body?.path === "string" ? body.path : "";
  const locales = Array.isArray(body?.locales) ? Array.from(new Set(body.locales.filter(isLocale))) : [];
  if (!PDF_DOC_RE.test(doc) || !PDF_PATH_RE.test(path) || locales.length === 0) {
    return NextResponse.json({ error: "Solicitud no válida" }, { status: 400 });
  }

  const stat = await statObject(guard.admin, path);
  if (!stat) return NextResponse.json({ error: "El PDF no se subió completo. Intenta de nuevo." }, { status: 400 });
  const badType = stat.contentType && stat.contentType !== "application/pdf" && stat.contentType !== "application/octet-stream";
  if (badType || (stat.size ?? 0) > PDF_MAX_BYTES) {
    await guard.admin.storage.from(MEDIA_BUCKET).remove([path]);
    return NextResponse.json(
      { error: badType ? "El archivo no es un PDF." : "El PDF pasa de 25 MB. Comprímelo e intenta de nuevo." },
      { status: 400 }
    );
  }

  const fileName = typeof body?.fileName === "string" ? body.fileName.trim().slice(0, 200) : null;
  const url = publicUrlOf(guard.admin, MEDIA_BUCKET, path);
  const rows = locales.map((locale) => ({
    doc,
    locale,
    path,
    url,
    file_name: fileName,
    size_bytes: stat.size,
    uploaded_by: guard.user.id,
    uploaded_at: new Date().toISOString(),
  }));

  // Archivos que quedan sin usar al reemplazar
  const { data: previous } = await guard.admin.from("catalog_pdf_uploads").select("path").eq("doc", doc).in("locale", locales);

  const { error } = await guard.admin.from("catalog_pdf_uploads").upsert(rows, { onConflict: "doc,locale" });
  if (isMissingTable(error)) return NextResponse.json({ error: MISSING_076 }, { status: 409 });
  if (error) {
    console.error("[admin/catalog-pdfs] guardar:", error);
    return NextResponse.json({ error: "No se pudo guardar el PDF" }, { status: 500 });
  }

  await removeOrphans(guard.admin, (previous ?? []).map((r) => r.path as string).filter((p) => p !== path));
  revalidateCatalogPdfs(pairsOf(doc));
  return NextResponse.json({ success: true });
}

/** Quita el PDF propio de un documento e idioma: vuelve el automático. Body: { doc, locale }. */
export async function DELETE(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const body = await request.json().catch(() => null);
  const doc = typeof body?.doc === "string" ? body.doc : "";
  if (!PDF_DOC_RE.test(doc) || !isLocale(body?.locale)) {
    return NextResponse.json({ error: "Solicitud no válida" }, { status: 400 });
  }
  const { data, error } = await guard.admin
    .from("catalog_pdf_uploads")
    .delete()
    .eq("doc", doc)
    .eq("locale", body.locale)
    .select("path");
  if (isMissingTable(error)) return NextResponse.json({ error: MISSING_076 }, { status: 409 });
  if (error) {
    console.error("[admin/catalog-pdfs] quitar:", error);
    return NextResponse.json({ error: "No se pudo quitar el PDF" }, { status: 500 });
  }
  await removeOrphans(guard.admin, (data ?? []).map((r) => r.path as string));
  revalidateCatalogPdfs(pairsOf(doc));
  return NextResponse.json({ success: true });
}

/** Borra de Storage los PDF que ya no usa ningún documento ni idioma. */
async function removeOrphans(admin: Parameters<typeof statObject>[0], paths: string[]) {
  const unique = Array.from(new Set(paths)).filter((p) => PDF_PATH_RE.test(p));
  if (!unique.length) return;
  const { data } = await admin.from("catalog_pdf_uploads").select("path").in("path", unique);
  const inUse = new Set((data ?? []).map((r) => r.path as string));
  const orphans = unique.filter((p) => !inUse.has(p));
  if (orphans.length) await admin.storage.from(MEDIA_BUCKET).remove(orphans);
}
