// Guía de envío capturada a mano en el panel (migración 064).
// Sin dependencias: la usan el panel, la página del pedido, los correos y el PDF.
// Cuando se conecte DHL en vivo, la guía llegará sola; mientras, el admin la escribe.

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
