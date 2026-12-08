// Etiquetas de pedidos para el panel. Los valores que no se conocen (p. ej.
// estados o formas de pago nuevas del checkout de la etapa 2) se muestran tal
// cual en lugar de romper la pantalla.
import type { PillTone } from "./ui";

export const ORDER_STATUSES = ["Pendiente", "Procesando", "Enviado", "Entregado", "Cancelado"] as const;

const STATUS_TONE: Record<string, PillTone> = {
  Pendiente: "warn",
  Procesando: "org",
  Enviado: "info",
  Entregado: "ok",
  Cancelado: "bad",
};

export const orderStatusTone = (status: string | null | undefined): PillTone =>
  STATUS_TONE[status ?? ""] ?? "teal";

const PAYMENT_TONE: Record<string, PillTone> = {
  Pagado: "ok",
  Pendiente: "warn",
  Fallido: "bad",
  Reembolsado: "mute",
};

export const paymentStatusTone = (status: string | null | undefined): PillTone =>
  PAYMENT_TONE[status ?? ""] ?? "teal";

/** Forma de pago legible: «Tarjeta · Stripe», «Transferencia», «Link de pago · Tarjeta»… */
export function paymentMethodLabel(method: string | null | undefined, source?: string | null): string {
  const raw = (method ?? "").trim();
  const key = raw.toLowerCase();
  let label: string;
  if (!raw) label = "Sin dato";
  else if (key === "tarjeta" || key === "card") label = "Tarjeta · Stripe";
  else if (key.startsWith("transfer")) label = "Transferencia";
  else if (key === "link de pago") return "Link de pago";
  else if (key === "efectivo" || key === "cash") label = "Efectivo";
  else label = raw;
  return source === "payment_link" ? `Link de pago · ${label}` : label;
}

/**
 * Pedido que requiere acción: pagado por enviar (Procesando) o transferencia
 * por confirmar. Tarjeta y link de pago esperan al cliente, no a la tienda;
 * el webhook de Stripe los pasa a Procesando al cobrarse.
 */
export function needsAttention(o: {
  status: string;
  payment_status: string;
  payment_method?: string | null;
}): boolean {
  if (o.status === "Procesando") return true;
  const method = (o.payment_method ?? "").toLowerCase();
  return o.status === "Pendiente" && method.startsWith("transfer") && o.payment_status !== "Pagado";
}
