// Cambio de estado de un pedido desde el panel — SOLO servidor.
// Lo usa /api/admin/orders/status (selector de estado, «Confirmar pago» y
// «Marcar enviado» de Pedidos). Separado de la ruta para poder probarlo con
// Supabase y correos simulados (scripts/test-broquel-order-server.mjs).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Order, OrderStatus } from '@/types/order';
import { normalizeCarrier, normalizeTrackingNumber, safeTrackUrl, trackingUrl } from '@/lib/orders/tracking';

export const ORDER_STATUSES: OrderStatus[] = ['Pendiente', 'Procesando', 'Enviado', 'Entregado', 'Cancelado'];

export interface ChangeStatusInput {
  orderId: unknown;
  status: unknown;
  note?: unknown;
  notify?: unknown;
  trackingNumber?: unknown;
  carrier?: unknown;
  /**
   * «Confirmar pago» (Panel.dc.html): solo para transferencias sin pagar.
   * Pasa el pedido a Procesando y el cobro a Pagado; si el pedido no es una
   * transferencia pendiente responde 409 en lugar de cambiar el estado.
   */
  confirmPayment?: unknown;
}

export interface ChangeStatusDeps {
  sendStatusEmail: (
    order: Order,
    status: OrderStatus,
    locale: 'es' | 'en',
    note: string | null,
    tracking: { number: string; carrier: string; url: string | null } | null
  ) => Promise<{ success: boolean; error?: string }>;
  applyStock: (admin: SupabaseClient, orderId: string) => Promise<unknown>;
  /** Correo provisional de los enlaces de pago sin datos del cliente: no se le avisa */
  placeholderEmail: string;
}

export type ChangeStatusResult =
  | {
      ok: true;
      status: OrderStatus;
      paymentConfirmed: boolean;
      trackingSaved: boolean;
      emailSent: boolean;
      emailError?: string;
      customerEmail: string;
    }
  | { ok: false; httpStatus: number; error: string };

const isTransfer = (method: unknown) => typeof method === 'string' && method.toLowerCase().startsWith('transfer');

export async function changeOrderStatus(
  admin: SupabaseClient,
  input: ChangeStatusInput,
  deps: ChangeStatusDeps
): Promise<ChangeStatusResult> {
  const orderId = typeof input.orderId === 'string' ? input.orderId : '';
  const confirmPayment = input.confirmPayment === true;
  const status = (confirmPayment ? 'Procesando' : input.status) as OrderStatus;
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 500) : '';
  const notify = input.notify !== false;
  // Guía de envío (solo al pasar a Enviado; columnas de la migración 064)
  const trackingNumber = status === 'Enviado' ? normalizeTrackingNumber(input.trackingNumber) : null;
  const carrier = normalizeCarrier(input.carrier);

  if (!orderId || !ORDER_STATUSES.includes(status)) {
    return { ok: false, httpStatus: 400, error: 'Datos no válidos' };
  }

  const updates: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
  if (status === 'Enviado') updates.shipped_at = new Date().toISOString();
  if (status === 'Entregado') updates.delivered_at = new Date().toISOString();

  // Pedido por transferencia: no hay webhook que lo marque como pagado. El
  // admin lo confirma con «Confirmar pago» o al avanzarlo (Procesando,
  // Enviado o Entregado): queda como pagado.
  let paymentConfirmed = false;
  if (status === 'Procesando' || status === 'Enviado' || status === 'Entregado') {
    const { data: current } = await admin
      .from('orders')
      .select('status, payment_method, payment_status')
      .eq('id', orderId)
      .is('deleted_at', null)
      .maybeSingle();
    if (confirmPayment) {
      if (!current) return { ok: false, httpStatus: 404, error: 'Pedido no encontrado' };
      if (!isTransfer(current.payment_method) || current.payment_status !== 'Pendiente') {
        return {
          ok: false,
          httpStatus: 409,
          error:
            current.payment_status === 'Pagado'
              ? 'Este pedido ya está pagado'
              : 'Solo se confirman a mano los pagos por transferencia pendientes',
        };
      }
      if (current.status === 'Cancelado') {
        return { ok: false, httpStatus: 409, error: 'El pedido está cancelado: cámbialo de estado antes de confirmar el pago' };
      }
      if (current.status !== 'Pendiente') {
        // Ya avanzado (p. ej. Enviado sin cobro marcado): solo se marca el cobro
        updates.status = current.status;
      }
    }
    if (current && isTransfer(current.payment_method) && current.payment_status === 'Pendiente') {
      updates.payment_status = 'Pagado';
      paymentConfirmed = true;
    }
  }

  const run = (patch: Record<string, unknown>) =>
    admin.from('orders').update(patch).eq('id', orderId).is('deleted_at', null).select('*').maybeSingle();

  let trackingSaved = false;
  let result = await run(
    trackingNumber ? { ...updates, tracking_number: trackingNumber, shipping_carrier: carrier } : updates
  );
  if (trackingNumber && result.error) {
    // Sin la migración 064 no existen las columnas de la guía: se guarda el
    // estado y la guía solo va en el correo
    console.warn('[Admin orders] No se guardó la guía (¿falta la migración 064?):', result.error.message);
    result = await run(updates);
  } else if (trackingNumber) {
    trackingSaved = true;
  }
  const { data, error } = result;

  if (error || !data) {
    console.error('[Admin orders] Error updating status:', error);
    return { ok: false, httpStatus: 500, error: 'No se pudo actualizar el pedido' };
  }

  const order = data as Order;
  const finalStatus = order.status as OrderStatus;

  // Transferencia confirmada en un pedido de broqueles: descontar los pares
  // (una sola vez por pedido: apply_broquel_order_stock lo controla)
  if (order.order_kind === 'broquel' && order.payment_status === 'Pagado') {
    await deps.applyStock(admin, order.id);
  }

  let emailSent = false;
  let emailError: string | undefined;
  const canNotify =
    notify &&
    finalStatus !== 'Pendiente' &&
    !!order.customer_email &&
    order.customer_email.toLowerCase() !== deps.placeholderEmail.toLowerCase();

  if (canNotify) {
    // Pedidos de broqueles: el idioma en que compró; los cobrados en USD
    // vienen de la versión en inglés del sitio
    const locale = order.locale === 'en' || order.currency === 'USD' ? 'en' : 'es';
    const tracking =
      finalStatus === 'Enviado' && (trackingNumber || order.tracking_number)
        ? {
            number: (trackingNumber || order.tracking_number) as string,
            carrier: trackingNumber ? carrier : order.shipping_carrier || carrier,
            // Guía de Envia: su link de rastreo; capturada a mano: el de DHL
            url:
              safeTrackUrl(order.envia_track_url) ??
              trackingUrl(trackingNumber ? carrier : order.shipping_carrier, trackingNumber || order.tracking_number),
          }
        : null;
    const sent = await deps.sendStatusEmail(order, finalStatus, locale, note || null, tracking);
    emailSent = sent.success;
    emailError = sent.error;
  }

  return {
    ok: true,
    status: finalStatus,
    paymentConfirmed,
    trackingSaved,
    emailSent,
    emailError,
    customerEmail: order.customer_email,
  };
}
