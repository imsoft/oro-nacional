// PDF público del catálogo generado con los modelos del día:
//   /api/catalogo/pdf/{es|en}/catalogo-digital
//   /api/catalogo/pdf/{es|en}/proximos
//   /api/catalogo/pdf/{es|en}/paquete-N   (N = pares de un paquete de la tienda)
// Se genera la primera vez que se pide y se guarda (ISR) una hora; el panel lo
// regenera al cambiar el catálogo o los paquetes (revalidateCatalogPdfs en
// lib/admin/server.ts).
// Si no se puede generar, redirige al PDF fijo del diseño cuando existe
// (catálogo, próximos y los 5 paquetes del diseño); si no, responde 404.
// Un paquete que no está a la venta (borrado, quitado de la tienda o sin
// precio) responde 404.
// Si el admin subió su propio PDF para ese documento e idioma (Productos ›
// PDFs del sitio, migración 076), redirige a ese archivo en lugar de armarlo.
import { NextResponse } from "next/server";
import { buildDigitalCatalogPdf, buildPackagePdf, buildUpcomingPdf, type PdfLocale } from "@/lib/broquel-catalog/catalog-pdf";
import { loadCatalogPdfData } from "@/lib/broquel-catalog/pdf-data";
import { STATIC_CATALOG_PDFS, parseCatalogPdfDoc } from "@/lib/broquel-catalog/pdfs";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabase as anonClient } from "@/lib/supabase/client";

export const revalidate = 3600;

// Ninguno se genera en el build: se arman al primer pedido y quedan en caché
export function generateStaticParams() {
  return [];
}

const FILE_NAMES: Record<PdfLocale, Record<string, string>> = {
  es: { "catalogo-digital": "Catalogo_digital_2026", proximos: "Proximos_modelos_2026" },
  en: { "catalogo-digital": "Digital_catalog_2026", proximos: "Upcoming_models_2026" },
};

function fileName(doc: string, locale: PdfLocale) {
  const pk = /^paquete-(\d+)$/.exec(doc);
  const base = pk ? (locale === "en" ? `Package_${pk[1]}_pairs` : `Paquete_${pk[1]}_pares`) : FILE_NAMES[locale][doc];
  return `${base}_Oro_Nacional.pdf`;
}

/** URL del PDF propio subido en el panel, o null (también si falta la migración 076). */
async function uploadedPdfUrl(doc: string, locale: PdfLocale): Promise<string | null> {
  try {
    const { data, error } = await (createAdminClient() ?? anonClient)
      .from("catalog_pdf_uploads")
      .select("url")
      .eq("doc", doc)
      .eq("locale", locale)
      .maybeSingle();
    return !error && typeof data?.url === "string" ? data.url : null;
  } catch {
    return null;
  }
}

const notFound = () => NextResponse.json({ error: "PDF no encontrado" }, { status: 404 });

export async function GET(_request: Request, { params }: { params: Promise<{ locale: string; doc: string }> }) {
  const { locale: rawLocale, doc } = await params;
  const parsed = parseCatalogPdfDoc(doc);
  if ((rawLocale !== "es" && rawLocale !== "en") || !parsed) return notFound();
  const locale: PdfLocale = rawLocale;

  const uploaded = await uploadedPdfUrl(doc, locale);
  if (uploaded) return new Response(null, { status: 307, headers: { Location: uploaded } });

  let bytes: Uint8Array | null;
  try {
    const data = await loadCatalogPdfData();
    // Sin modelos la lectura falló: mejor el PDF fijo que uno vacío
    if (data.catalog.families.length === 0) throw new Error("Catálogo vacío");

    bytes =
      parsed.kind === "catalogo-digital"
        ? await buildDigitalCatalogPdf(data, locale)
        : parsed.kind === "proximos"
          ? await buildUpcomingPdf(data, locale)
          : await buildPackagePdf(data, locale, parsed.pairs);
  } catch (error) {
    console.error(`[catalogo/pdf] No se pudo generar ${locale}/${doc}:`, error);
    const fallback = STATIC_CATALOG_PDFS[doc];
    return fallback ? new Response(null, { status: 307, headers: { Location: fallback } }) : notFound();
  }

  // El paquete no existe o no está a la venta
  if (!bytes) return notFound();

  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${fileName(doc, locale)}"`,
    },
  });
}
