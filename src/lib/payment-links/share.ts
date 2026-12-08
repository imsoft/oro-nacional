// Acciones sobre un link de pago ya generado (Panel.dc.html, Link de pago):
// mandarlo por correo al cliente y cancelarlo — SOLO servidor.
// Sin dependencias de Next, Stripe ni Resend: la ruta pasa el envío del correo
// y la cancelación en Stripe (así se prueban con dobles en
// scripts/test-broquel-order-server.mjs).
import type { SupabaseClient } from '@supabase/supabase-js';
import { getFinancedTotal } from './installments';

if (typeof window !== 'undefined') {
  throw new Error('payment-links/share solo puede usarse en el servidor');
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Nombre y correo provisionales de un link generado sin datos del cliente */
const PLACEHOLDER_NAME = 'Por confirmar';

interface LinkOrderRow {
  id: string;
  order_number: string;
  customer_name: string | null;
  customer_email: string | null;
  payment_link_url: string | null;
  payment_link_expires_at: string | null;
  payment_link_description: string | null;
  stripe_checkout_session_id: string | null;
  total: number | string;
  total_charged: number | string | null;
  base_amount: number | string | null;
  currency: string | null;
  installments_plan: number | null;
  payment_status: string;
  status: string;
  items?: { product_name: string; quantity: number }[] | null;
}

export type LinkState = 'pending' | 'paid' | 'cancelled' | 'expired' | 'missing';

export function linkState(order: Pick<LinkOrderRow, 'payment_status' | 'status' | 'payment_link_url' | 'payment_link_expires_at'>, now = Date.now()): LinkState {
  if (order.payment_status === 'Pagado') return 'paid';
  if (order.status === 'Cancelado') return 'cancelled';
  if (!order.payment_link_url) return 'missing';
  if (order.payment_link_expires_at && new Date(order.payment_link_expires_at).getTime() < now) return 'expired';
  return 'pending';
}

const STATE_ERRORS: Record<Exclude<LinkState, 'pending'>, string> = {
  paid: 'Este link ya está pagado',
  cancelled: 'Este link está cancelado',
  expired: 'Este link ya venció: genera uno nuevo',
  missing: 'El pedido no tiene link de pago',
};

async function loadLinkOrder(admin: SupabaseClient, orderId: unknown): Promise<LinkOrderRow | null> {
  if (typeof orderId !== 'string' || !UUID_RE.test(orderId)) return null;
  const { data, error } = await admin
    .from('orders')
    .select(
      'id, order_number, customer_name, customer_email, payment_link_url, payment_link_expires_at, payment_link_description, stripe_checkout_session_id, total, total_charged, base_amount, currency, installments_plan, payment_status, status, items:order_items(product_name, quantity)'
    )
    .eq('id', orderId)
    .eq('source', 'payment_link')
    .is('deleted_at', null)
    .maybeSingle();
  if (error) {
    console.error('[PaymentLinks] Leer link:', error.message);
    return null;
  }
  return (data as LinkOrderRow | null) ?? null;
}

const money = (amount: number, currency: string) =>
  `${new Intl.NumberFormat(currency === 'USD' ? 'en-US' : 'es-MX', { style: 'currency', currency }).format(amount)} ${currency}`;

const dateText = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Mexico_City' })
    : null;

export interface PaymentLinkEmailData {
  orderNumber: string;
  customerName: string | null;
  concept: string;
  totalText: string;
  url: string;
  expiresText: string | null;
  months: number | null;
  monthlyText: string | null;
}

export type ShareResult =
  | { ok: true; to: string }
  | { ok: false; status: number; error: string };

/**
 * Manda el link de pago por correo. Destinatario: el correo escrito en el
 * panel o, si no se escribe, el del pedido (si no es el provisional).
 */
export async function emailPaymentLink(
  admin: SupabaseClient,
  input: { orderId: unknown; email?: unknown },
  deps: {
    send: (to: string, data: PaymentLinkEmailData) => Promise<{ success: boolean; error?: string }>;
    placeholderEmail: string;
    now?: number;
  }
): Promise<ShareResult> {
  const order = await loadLinkOrder(admin, input.orderId);
  if (!order) return { ok: false, status: 404, error: 'Link de pago no encontrado' };

  const state = linkState(order, deps.now);
  if (state !== 'pending') return { ok: false, status: 409, error: STATE_ERRORS[state] };

  const typed = typeof input.email === 'string' ? input.email.trim().toLowerCase().slice(0, 200) : '';
  const own = (order.customer_email ?? '').trim().toLowerCase();
  const to = typed || (own && own !== deps.placeholderEmail.toLowerCase() ? own : '');
  if (!to) return { ok: false, status: 400, error: 'Escribe el correo del cliente' };
  if (!EMAIL_RE.test(to)) return { ok: false, status: 400, error: 'El correo del cliente no es válido' };

  const currency = order.currency === 'USD' ? 'USD' : 'MXN';
  const total = Number(order.total_charged ?? order.total);
  const months = order.installments_plan && order.installments_plan > 1 ? order.installments_plan : null;
  const financed = months && order.base_amount != null ? getFinancedTotal(Number(order.base_amount), months) : null;
  const items = (order.items ?? []).filter((i) => !/^Costo de financiamiento/i.test(i.product_name));
  const concept =
    order.payment_link_description?.trim() ||
    items.map((i) => (i.quantity > 1 ? `${i.quantity} × ${i.product_name}` : i.product_name)).join(', ') ||
    `Pedido ${order.order_number}`;

  const sent = await deps.send(to, {
    orderNumber: order.order_number,
    customerName: order.customer_name && order.customer_name !== PLACEHOLDER_NAME ? order.customer_name : null,
    concept: concept.slice(0, 300),
    totalText: money(total, currency),
    url: order.payment_link_url as string,
    expiresText: dateText(order.payment_link_expires_at),
    months,
    monthlyText: months ? money(financed?.monthly ?? Math.round((total / months) * 100) / 100, currency) : null,
  });
  if (!sent.success) return { ok: false, status: 502, error: 'No se pudo enviar el correo. Intenta de nuevo.' };
  return { ok: true, to };
}

export type CancelResult = { ok: true } | { ok: false; status: number; error: string };

/**
 * Cancela un link sin pagar: el pedido pasa a Cancelado (no se borra) y, si
 * es un Stripe Checkout de contado, se vence la sesión para que ya no se
 * pueda pagar. Los links a meses (/pago/[id]) dejan de cobrar al quedar
 * Cancelados.
 */
export async function cancelPaymentLink(
  admin: SupabaseClient,
  input: { orderId: unknown },
  deps: { expireCheckoutSession: (sessionId: string) => Promise<'expired' | 'already_closed' | 'paid'> }
): Promise<CancelResult> {
  const order = await loadLinkOrder(admin, input.orderId);
  if (!order) return { ok: false, status: 404, error: 'Link de pago no encontrado' };
  if (order.payment_status === 'Pagado') return { ok: false, status: 409, error: STATE_ERRORS.paid };
  if (order.status === 'Cancelado') return { ok: false, status: 409, error: STATE_ERRORS.cancelled };

  if (order.stripe_checkout_session_id) {
    // Primero Stripe: si el cliente ya pagó, no se cancela el pedido
    const result = await deps.expireCheckoutSession(order.stripe_checkout_session_id);
    if (result === 'paid') {
      return { ok: false, status: 409, error: 'El cliente ya pagó este link; espera la confirmación de Stripe' };
    }
  }

  const { data, error } = await admin
    .from('orders')
    .update({ status: 'Cancelado', updated_at: new Date().toISOString() })
    .eq('id', order.id)
    .eq('status', order.status)
    .neq('payment_status', 'Pagado')
    .select('id')
    .maybeSingle();
  if (error) {
    console.error('[PaymentLinks] Cancelar link:', error.message);
    return { ok: false, status: 500, error: 'No se pudo cancelar el link' };
  }
  if (!data) return { ok: false, status: 409, error: 'El link cambió mientras tanto; recarga la lista' };
  return { ok: true };
}
