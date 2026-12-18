// PDFs propios del sitio (migración 076): el admin puede reemplazar el PDF
// automático del catálogo digital, de los próximos modelos o de un paquete
// por un archivo suyo, en español, inglés o ambos. La ruta pública
// /api/catalogo/pdf/[locale]/[doc] manda el subido si existe.
// Sin dependencias de servidor: lo usan el panel y las rutas de API.
import type { CatalogPdfLocale } from "./pdfs";

/** Carpeta del bucket de medios donde se guardan. */
export const PDF_UPLOAD_FOLDER = "pdfs";

/** Tamaño máximo de un PDF subido (se sube directo a Storage, sin pasar por Vercel). */
export const PDF_MAX_BYTES = 25 * 1024 * 1024;

/** Documentos que aceptan un PDF propio. */
export const PDF_DOC_RE = /^(catalogo-digital|proximos|paquete-[1-9]\d{0,2})$/;

/** Ruta válida de un PDF subido dentro del bucket. */
export const PDF_PATH_RE = /^pdfs\/[A-Za-z0-9_.-]+\.pdf$/;

export interface CatalogPdfUpload {
  doc: string;
  locale: CatalogPdfLocale;
  path: string;
  url: string;
  file_name: string | null;
  size_bytes: number | null;
  uploaded_at: string;
}

export interface CatalogPdfUploadsResponse {
  /** false si falta correr la migración 076 */
  ready: boolean;
  uploads: CatalogPdfUpload[];
}

export const formatBytes = (n: number | null | undefined) => {
  if (!n || n <= 0) return "";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
};
