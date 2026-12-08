// Tipos que comparten las rutas /api/admin/* y las pantallas del panel.
import type { BroquelCatalogRow, BroquelFamilyRow, BroquelStatus } from "@/lib/broquel-catalog/types";
import type { StorePackage } from "@/lib/broquel-catalog/packages";
import type { DiscountTier } from "@/lib/broquel-catalog/discounts";

/** Modelo del catálogo con columnas privadas (inventario, SIA) y su precio por par. */
export interface AdminCatalogModel extends BroquelCatalogRow {
  sia_price: number | string | null;
  /** Precio por par en MXN con los parámetros actuales (null si no tiene costos). */
  price_per_pair: number | null;
}

/** Subcategoría de Broquel que todavía no está en el catálogo. */
export interface UnlinkedBroquelSubcategory {
  id: string;
  name: string;
  special_code: string | null;
}

export interface AdminCatalogResponse {
  families: BroquelFamilyRow[];
  models: AdminCatalogModel[];
  unlinked: UnlinkedBroquelSubcategory[];
}

/** Campos del modelo que el panel puede cambiar. */
export interface CatalogModelPatch {
  name_es?: string;
  name_en?: string | null;
  family_key?: string;
  status?: BroquelStatus;
  season_label?: string | null;
  measure_label?: string | null;
  measure_mm?: number | null;
  measure_approx?: boolean;
  tags?: string[];
  sort_order?: number;
  stock?: number;
  stock_min?: number;
}

export type LeadStatus = "nuevo" | "contactado" | "descartado";

/** Fila de public.catalog_leads (prospectos «Avísame»). */
export interface CatalogLead {
  id: string;
  name: string;
  phone: string;
  source: string;
  locale: string;
  status: LeadStatus;
  notes: string | null;
  requests: number;
  created_at: string;
  updated_at: string;
}

export interface AdminBadges {
  /** Pedidos pagados por enviar y transferencias por confirmar */
  ordersToAttend: number;
  newLeads: number;
  lowStock: number;
}

/** Modelo que se puede poner en un paquete listo (editor de paquetes). */
export interface PackageEditorModel {
  code: string;
  name: string;
  family: string;
  status: BroquelStatus;
  photo: string | null;
  price: number | null;
}

/** Respuesta de GET /api/admin/packages (migración 064). */
export interface PackageEditorResponse {
  has064: boolean;
  packages: StorePackage[];
  models: PackageEditorModel[];
  /** Proporción para reescalar el precio base del diseño */
  ratio: number;
  /** Escala de descuento por pares (para sugerir el descuento de un paquete nuevo) */
  tiers: DiscountTier[];
}

/** Respuesta de POST, PUT y DELETE de /api/admin/packages. */
export interface PackageWriteResponse {
  has064: boolean;
  packages: StorePackage[];
  /** DELETE: se borró */
  deleted?: boolean;
  /** DELETE: no se borró porque tiene pedidos (o es el único); se quitó de la tienda */
  deactivated?: boolean;
  message?: string;
}

export const LEAD_STATUSES: LeadStatus[] = ["nuevo", "contactado", "descartado"];
export const CATALOG_STATUSES: BroquelStatus[] = ["disponible", "proximo", "oculto"];
