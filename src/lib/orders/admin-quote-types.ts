// Tipos del Cotizador del panel (los usan la pantalla y /api/admin/cotizador).
import type { CheckoutCatalog, ShippingMethod } from "@/lib/broquel-catalog/order";

export interface AdminQuoteShippingOption {
  method: ShippingMethod;
  /** Lo que paga el cliente (MXN) */
  price: number;
  free: boolean;
  /** Tarifa fija vacía en Configuración: no se cobra hasta confirmarla */
  pending: boolean;
  /** Lo que cobra Envia por la guía (MXN); null con tarifa fija */
  cost: number | null;
  /** Parte de price que es el seguro (MXN) */
  insurance: number;
  carrier: string | null;
  estimate: string | null;
  /** Precio firmado para el PDF; null con tarifa fija */
  token: string | null;
}

export interface AdminQuoteShipping {
  /** envia = cotización en vivo; fijo = modo tarifa fija; zonas = tarifa por zona; respaldo = Envia no respondió */
  source: "envia" | "fijo" | "zonas" | "respaldo" | "cp_desconocido";
  zip: string;
  place: string | null;
  options: AdminQuoteShippingOption[];
}

export interface AdminQuoteResult {
  merchandise: number;
  totalPairs: number;
  unavailable: string[];
  shipping: AdminQuoteShipping | null;
}

/** Catálogo del Cotizador: el del pago más el contenido de cada paquete. */
export interface AdminQuoteCatalog {
  pricesAvailable: boolean;
  catalog: CheckoutCatalog;
  contents: Record<number, Record<string, number>>;
  /** ¿La tienda cobra el envío con seguro? (Configuración › Envíos con Envia) */
  storeInsures: boolean;
}
