// Cancelación de pedidos con tarjeta que se quedaron sin pagar — SOLO servidor.
// «Borrar pedidos pendientes después de N días» del panel (migración 064).
// Solo se CANCELAN (status = 'Cancelado'): nunca se borran, para que quede el
// registro. Se corre bajo demanda desde el panel (Pedidos), no con un cron.

import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';

if (typeof window !== 'undefined') {
  throw new Error('orders/cleanup solo puede usarse en el servidor');
}

/** Opciones del panel (0 = nunca). */
export const PENDING_ORDER_DAYS = [0, 3, 7, 15, 30] as const;
export type PendingOrderDays = (typeof PENDING_ORDER_DAYS)[number];

export const isPendingOrderDays = (n: unknown): n is PendingOrderDays =>
  (PENDING_ORDER_DAYS as readonly unknown[]).includes(n);

/** Tope por corrida para no tardar demasiado en la petición del panel. */
const BATCH = 50;

interface StaleOrder {
  id: string;
  order_number: string;
  stripe_payment_intent_id: string | null;
}

/** Fecha límite: los pedidos creados antes se consideran vencidos. */
export function staleCutoff(days: number, now: Date = new Date()): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Cancela los pedidos con tarjeta de la tienda (no los enlaces del admin),
 * pendientes y sin cobro, creados hace más de `days` días.
 * Antes cancela su PaymentIntent en Stripe para que ya no se puedan cobrar;
 * si Stripe dice que el pago ya entró (o está en proceso) o no responde, el
 * pedido se deja como está. Devuelve los números de pedido cancelados.
 */
export async function cancelStaleCardOrders(
  admin: SupabaseClient,
  stripe: Stripe | null,
  days: number,
  now: Date = new Date()
): Promise<{ cancelled: string[]; skipped: string[] }> {
  const result = { cancelled: [] as string[], skipped: [] as string[] };
  if (!isPendingOrderDays(days) || days === 0) return result;

  const { data, error } = await admin
    .from('orders')
    .select('id, order_number, stripe_payment_intent_id')
    .eq('status', 'Pendiente')
    .eq('payment_method', 'Tarjeta')
    .eq('source', 'web')
    .in('payment_status', ['Pendiente', 'Fallido'])
    .is('deleted_at', null)
    .lt('created_at', staleCutoff(days, now))
    .order('created_at', { ascending: true })
    .limit(BATCH);
  if (error) {
    console.error('[Cleanup] No se pudieron leer los pedidos pendientes:', error.message);
    return result;
  }

  for (const order of (data ?? []) as StaleOrder[]) {
    if (order.stripe_payment_intent_id) {
      if (!stripe) {
        // Sin Stripe no se puede asegurar que el cobro no entró
        result.skipped.push(order.order_number);
        continue;
      }
      try {
        const pi = await stripe.paymentIntents.retrieve(order.stripe_payment_intent_id);
        if (pi.status === 'succeeded' || pi.status === 'processing' || pi.status === 'requires_capture') {
          result.skipped.push(order.order_number);
          continue;
        }
        if (pi.status !== 'canceled') await stripe.paymentIntents.cancel(pi.id);
      } catch (e) {
        console.warn('[Cleanup] No se pudo cancelar el PaymentIntent de', order.order_number, e);
        result.skipped.push(order.order_number);
        continue;
      }
    }

    const { data: updated, error: updateError } = await admin
      .from('orders')
      .update({ status: 'Cancelado', updated_at: now.toISOString() })
      .eq('id', order.id)
      .eq('status', 'Pendiente')
      .in('payment_status', ['Pendiente', 'Fallido'])
      .select('id');
    if (updateError || !updated || updated.length === 0) {
      result.skipped.push(order.order_number);
      continue;
    }
    result.cancelled.push(order.order_number);
  }
  return result;
}
