// Tipos del catálogo de broqueles por modelo (rediseño 2026, migración 060)
import type { DiscountTier } from "./discounts";

export type BroquelStatus = "disponible" | "proximo" | "oculto";

/** Figura con la que la oreja a escala dibuja el modelo ('foto' usa el recorte del modelo). */
export type BroquelViewerShape = "bola" | "bisel" | "corazon" | "hongo" | "arracada" | "foto";

export type BroquelMeasureUnit = "mm" | "numero";

/** Fila de public.broquel_families */
export interface BroquelFamilyRow {
  key: string;
  name_es: string;
  name_en: string | null;
  sort_disponibles: number;
  sort_proximos: number | null;
  viewer_shape: BroquelViewerShape | null;
  viewer_default_code: string | null;
  measure_unit: BroquelMeasureUnit;
}

/** Fila de public.broquel_catalog */
export interface BroquelCatalogRow {
  id: string;
  subcategory_id: string;
  code: string;
  name_es: string;
  name_en: string | null;
  family_key: string;
  status: BroquelStatus;
  season_label: string | null;
  measure_label: string | null;
  measure_mm: number | string | null;
  measure_approx: boolean;
  viewer_shape: BroquelViewerShape | null;
  photo_path: string | null;
  photo_full_path: string | null;
  face_photo_path: string | null;
  face_width: number | null;
  face_height: number | null;
  /** Foto real del modelo en la oreja (migración 076); undefined si falta la migración */
  ear_photo_path?: string | null;
  tags: string[] | null;
  sort_order: number;
  stock: number;
  stock_min: number;
}

/** Modelo listo para el catálogo público. */
export interface BroquelModel {
  code: string;
  name: string;
  nameEn: string | null;
  family: string;
  status: Exclude<BroquelStatus, "oculto">;
  seasonLabel: string | null;
  measureLabel: string | null;
  measureMm: number | null;
  measureApprox: boolean;
  viewerShape: BroquelViewerShape | null;
  photo: string | null;
  photoFull: string | null;
  face: { photo: string | null; width: number; height: number } | null;
  /** Foto real del modelo puesto en la oreja; si existe, el visor la muestra en lugar del dibujo */
  earPhoto: string | null;
  tags: string[];
  sortOrder: number;
  /** Precio por par en MXN (redondeado), calculado en el servidor. null en próximos o sin costos. */
  pricePerPair: number | null;
}

export interface BroquelFamily {
  key: string;
  name: string;
  nameEn: string | null;
  sortDisponibles: number;
  sortProximos: number | null;
  viewerShape: BroquelViewerShape | null;
  viewerDefaultCode: string | null;
  measureUnit: BroquelMeasureUnit;
  /** Modelos disponibles de la familia, en orden */
  disponibles: BroquelModel[];
  /** Modelos próximos de la familia, en orden (sin precio) */
  proximos: BroquelModel[];
}

/** Paquete listo (los 5 del diseño o los creados en el panel, de 2 a 500 pares). */
export interface BroquelPackage {
  pairs: number;
  /** Etiqueta del diseño: 'Lista 5' ... 'Lista 1' */
  list: string;
  /** Descuento que representa el paquete (%) */
  discount: number;
  /** Número de modelos distintos que trae */
  models: number;
  /** Foto de la caja; null = sin foto (se muestra un recuadro con el número de pares) */
  photo: string | null;
  /** PDF fijo de respaldo ("" si no hay: solo los del diseño lo tienen); el enlace público es packagePdfUrl (pdfs.ts) */
  pdf: string;
  pdfFileName: string;
  /** Precio del paquete en MXN, reescalado con los parámetros actuales */
  price: number;
  /** Precio aproximado por par */
  pricePerPair: number;
  /** Composición básica: clave del modelo → pares */
  contents: Record<string, number>;
  /** Se entrega con caja (editable en el panel, migración 064; por omisión sí) */
  withBox?: boolean;
}

export interface BroquelCatalog {
  families: BroquelFamily[];
  packages: BroquelPackage[];
  /** Total de modelos disponibles y próximos */
  counts: { disponibles: number; proximos: number };
  /** false si no se pudieron calcular precios (sin service role o sin costos) */
  pricesAvailable: boolean;
  /** Escala de descuento por pares (store_settings, migración 064; si falta, la del diseño), de menor a mayor */
  discountTiers: DiscountTier[];
  /**
   * Descuento de cada tamaño de paquete (pares → %), también de los paquetes
   * quitados de la tienda: es el del paquete personalizado completo. Sus
   * claves son los tamaños que se ofrecen como paquete personalizado.
   */
  packDiscounts?: Record<number, number>;
}
