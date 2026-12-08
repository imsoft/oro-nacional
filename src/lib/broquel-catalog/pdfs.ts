// PDFs del catálogo de broqueles: catálogo digital, próximos modelos y un PDF
// por paquete. Se generan con los modelos del día en /api/catalogo/pdf/[locale]/[doc]
// (catalog-pdf.ts). Los archivos fijos de public/rediseno/pdf quedan solo como
// respaldo si la generación falla.
// Sin dependencias de servidor: lo usan el sitio, el panel y las rutas de API.
import { BROQUEL_PACKAGES } from "./packages";

export type CatalogPdfLocale = "es" | "en";

/** Documentos que genera /api/catalogo/pdf/[locale]/[doc]. */
export const CATALOG_PDF_DOCS: readonly string[] = [
  "catalogo-digital",
  "proximos",
  ...BROQUEL_PACKAGES.map((p) => `paquete-${p.pairs}`),
];

const toLocale = (locale: string): CatalogPdfLocale => (locale === "en" ? "en" : "es");

/** Ruta del PDF generado de un documento en un idioma. */
export function catalogPdfUrl(doc: string, locale: string): string {
  return `/api/catalogo/pdf/${toLocale(locale)}/${doc}`;
}

/** Catálogo digital con todos los modelos disponibles, su precio por par y la escala de descuento. */
export const digitalCatalogPdfUrl = (locale: string) => catalogPdfUrl("catalogo-digital", locale);

/** Catálogo de los próximos modelos (sin precio). */
export const upcomingPdfUrl = (locale: string) => catalogPdfUrl("proximos", locale);

/** PDF de un paquete listo (contenido, precio y descuento). */
export const packagePdfUrl = (pairs: number, locale: string) => catalogPdfUrl(`paquete-${pairs}`, locale);

/** Archivos fijos del diseño (solo español), usados si no se puede generar el PDF. */
export const STATIC_CATALOG_PDFS: Readonly<Record<string, string>> = {
  "catalogo-digital": "/rediseno/pdf/catalogo-digital-2026.pdf",
  proximos: "/rediseno/pdf/proximos-modelos-2026.pdf",
  ...Object.fromEntries(BROQUEL_PACKAGES.map((p) => [`paquete-${p.pairs}`, p.pdf])),
};

/** Todas las rutas de los PDF generados, en ambos idiomas (para regenerarlas desde el panel). */
export function allCatalogPdfPaths(): string[] {
  return (["es", "en"] as const).flatMap((locale) => CATALOG_PDF_DOCS.map((doc) => catalogPdfUrl(doc, locale)));
}
