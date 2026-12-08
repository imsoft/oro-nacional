// PDFs del catálogo de broqueles: catálogo digital, próximos modelos y un PDF
// por paquete. Se generan con los modelos del día en /api/catalogo/pdf/[locale]/[doc]
// (catalog-pdf.ts). Los archivos fijos de public/rediseno/pdf quedan solo como
// respaldo si la generación falla (los del catálogo y los 5 paquetes del
// diseño; los paquetes creados en el panel no tienen archivo fijo).
// Sin dependencias de servidor: lo usan el sitio, el panel y las rutas de API.
import { BROQUEL_PACKAGES, isValidPackagePairs } from "./packages";

export type CatalogPdfLocale = "es" | "en";

/** Documentos fijos que genera /api/catalogo/pdf/[locale]/[doc] (además de paquete-N). */
export const CATALOG_PDF_DOCS: readonly string[] = ["catalogo-digital", "proximos"];

/** Documento pedido: catálogo, próximos o un paquete de N pares. */
export type CatalogPdfDoc =
  | { kind: "catalogo-digital" }
  | { kind: "proximos" }
  | { kind: "paquete"; pairs: number };

/**
 * Lee el nombre del documento de la URL. Los paquetes aceptan cualquier tamaño
 * válido (2 a 500 pares); si el paquete existe lo decide la ruta. null si no
 * es un documento conocido.
 */
export function parseCatalogPdfDoc(doc: string): CatalogPdfDoc | null {
  if (doc === "catalogo-digital" || doc === "proximos") return { kind: doc };
  const pk = /^paquete-([1-9]\d{0,2})$/.exec(doc);
  if (!pk) return null;
  const pairs = Number(pk[1]);
  return isValidPackagePairs(pairs) ? { kind: "paquete", pairs } : null;
}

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

/**
 * Archivos fijos del diseño (solo español), usados si no se puede generar el
 * PDF. Solo existen para el catálogo, los próximos y los 5 paquetes del diseño.
 */
export const STATIC_CATALOG_PDFS: Readonly<Record<string, string>> = {
  "catalogo-digital": "/rediseno/pdf/catalogo-digital-2026.pdf",
  proximos: "/rediseno/pdf/proximos-modelos-2026.pdf",
  ...Object.fromEntries(BROQUEL_PACKAGES.map((p) => [`paquete-${p.pairs}`, p.pdf])),
};

/** Carpeta de las rutas de los PDF (para regenerarlas todas, también las de paquetes nuevos). */
export const CATALOG_PDF_ROOT = "/api/catalogo/pdf";

/**
 * Rutas de los PDF generados en ambos idiomas: catálogo, próximos, los paquetes
 * del diseño y los tamaños que se pasen (p. ej. los paquetes de la tienda).
 */
export function allCatalogPdfPaths(packageSizes: readonly number[] = []): string[] {
  const sizes = Array.from(new Set([...BROQUEL_PACKAGES.map((p) => p.pairs), ...packageSizes]));
  const docs = [...CATALOG_PDF_DOCS, ...sizes.map((n) => `paquete-${n}`)];
  return (["es", "en"] as const).flatMap((locale) => docs.map((doc) => catalogPdfUrl(doc, locale)));
}
