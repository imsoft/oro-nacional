// PDF público del catálogo generado con los modelos del día:
//   /api/catalogo/pdf/{es|en}/catalogo-digital
//   /api/catalogo/pdf/{es|en}/proximos
//   /api/catalogo/pdf/{es|en}/paquete-{15|20|30|60|90}
// Se genera la primera vez que se pide y se guarda (ISR) una hora; el panel lo
// regenera al cambiar el catálogo (revalidateCatalogPdfs en lib/admin/server.ts).
// Si no se puede generar, redirige al PDF fijo del diseño.
import { NextResponse } from "next/server";
import { buildDigitalCatalogPdf, buildPackagePdf, buildUpcomingPdf, type PdfLocale } from "@/lib/broquel-catalog/catalog-pdf";
import { loadCatalogPdfData } from "@/lib/broquel-catalog/pdf-data";
import { CATALOG_PDF_DOCS, STATIC_CATALOG_PDFS } from "@/lib/broquel-catalog/pdfs";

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

export async function GET(_request: Request, { params }: { params: Promise<{ locale: string; doc: string }> }) {
  const { locale: rawLocale, doc } = await params;
  if ((rawLocale !== "es" && rawLocale !== "en") || !CATALOG_PDF_DOCS.includes(doc)) {
    return NextResponse.json({ error: "PDF no encontrado" }, { status: 404 });
  }
  const locale: PdfLocale = rawLocale;

  try {
    const data = await loadCatalogPdfData();
    // Sin modelos la lectura falló: mejor el PDF fijo que uno vacío
    if (data.catalog.families.length === 0) throw new Error("Catálogo vacío");

    const pk = /^paquete-(\d+)$/.exec(doc);
    const bytes =
      doc === "catalogo-digital"
        ? await buildDigitalCatalogPdf(data, locale)
        : doc === "proximos"
          ? await buildUpcomingPdf(data, locale)
          : pk
            ? await buildPackagePdf(data, locale, Number(pk[1]))
            : null;
    if (!bytes) throw new Error(`Documento sin generar: ${doc}`);

    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${fileName(doc, locale)}"`,
      },
    });
  } catch (error) {
    console.error(`[catalogo/pdf] No se pudo generar ${locale}/${doc}:`, error);
    return new Response(null, { status: 307, headers: { Location: STATIC_CATALOG_PDFS[doc] } });
  }
}
