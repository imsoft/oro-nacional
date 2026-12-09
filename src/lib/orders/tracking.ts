// Guía de envío capturada a mano en el panel (migración 064).
// Sin dependencias: la usan el panel, la página del pedido, los correos y el PDF.
// Con Envia (migración 074) la guía y su link de rastreo se llenan solos al
// crear la guía en el panel; si no, el admin la escribe.

/** Paquetería por omisión (orders.shipping_carrier). */
export const DEFAULT_CARRIER = "DHL";

/** Limpia la guía: sin espacios ni símbolos raros, hasta 40 caracteres. */
export function normalizeTrackingNumber(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const clean = raw.replace(/[^A-Za-z0-9-]/g, "").slice(0, 40);
  return clean || null;
}

/** Nombre de paquetería limpio (por omisión DHL). */
export function normalizeCarrier(raw: unknown): string {
  if (typeof raw !== "string") return DEFAULT_CARRIER;
  const clean = raw.replace(/\s+/g, " ").trim().slice(0, 40);
  return clean || DEFAULT_CARRIER;
}

/** Link de rastreo. Solo DHL tiene link; con otra paquetería se muestra solo el número. */
export function trackingUrl(carrier: string | null | undefined, trackingNumber: string | null | undefined): string | null {
  const n = normalizeTrackingNumber(trackingNumber ?? "");
  if (!n) return null;
  const c = (carrier ?? DEFAULT_CARRIER).trim().toUpperCase();
  if (c && c !== "DHL") return null;
  return `https://www.dhl.com/mx-es/home/rastreo.html?tracking-id=${encodeURIComponent(n)}`;
}

/** Enlace de rastreo de Envia: solo https (lo devuelve Envia al crear la guía). */
export function safeTrackUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 500) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Link de rastreo de un pedido: el de Envia (migración 074) si la guía se
 * generó ahí; si no, el de DHL para guías capturadas a mano.
 */
export function orderTrackingUrl(order: {
  envia_track_url?: string | null;
  shipping_carrier?: string | null;
  tracking_number?: string | null;
}): string | null {
  if (!order.tracking_number) return null;
  return safeTrackUrl(order.envia_track_url) ?? trackingUrl(order.shipping_carrier, order.tracking_number);
}
