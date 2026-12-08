import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/payment-links/server';
import { sendOrderStatusEmail } from '@/lib/email/resend';
import { applyBroquelOrderStock } from '@/lib/orders/stock';
import { normalizeCarrier, normalizeTrackingNumber, trackingUrl } from '@/lib/orders/tracking';
import type { Order, OrderStatus } from '@/types/order';

const STATUSES: OrderStatus[] = ['Pendiente', 'Procesando', 'Enviado', 'Entregado', 'Cancelado'];

/**
 * Cambia el estado de un pedido desde el admin y avisa al cliente por correo
 * con el diseño del sitio. Solo administradores.
 */
export async function POST(request: NextRequest) {
  try {
    const admin = createAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'Servicio no disponible' }, { status: 503 });
    }

    const adminUser = await requireAdmin(admin, request.headers.get('authorization'));
    if (!adminUser) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const orderId = typeof body?.orderId === 'string' ? body.orderId : '';
    const status = body?.status as OrderStatus;
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : '';
    const notify = body?.notify !== false;
    // Guía de envío (solo al pasar a Enviado; columnas de la migración 064)
    const trackingNumber = status === 'Enviado' ? normalizeTrackingNumber(body?.trackingNumber) : null;
    const carrier = normalizeCarrier(body?.carrier);

    if (!orderId || !STATUSES.includes(status)) {
      return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
    }

    const updates: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
    if (status === 'Enviado') updates.shipped_at = new Date().toISOString();
    if (status === 'Entregado') updates.delivered_at = new Date().toISOString();

    // Pedido por transferencia (checkout de broqueles): no hay webhook que lo
    // marque como pagado. Cuando el admin lo avanza (Procesando, Enviado o
    // Entregado) es porque ya confirmó el depósito: queda como pagado.
    if (status === 'Procesando' || status === 'Enviado' || status === 'Entregado') {
      const { data: current } = await admin
        .from('orders')
        .select('payment_method, payment_status')
        .eq('id', orderId)
        .maybeSingle();
      if (current?.payment_method === 'Transferencia' && current.payment_status === 'Pendiente') {
        updates.payment_status = 'Pagado';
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
      return NextResponse.json({ error: 'No se pudo actualizar el pedido' }, { status: 500 });
    }

    const order = data as Order;

    // Transferencia confirmada en un pedido de broqueles: descontar los pares
    if (order.order_kind === 'broquel' && order.payment_status === 'Pagado') {
      await applyBroquelOrderStock(admin, order.id);
    }
    let emailSent = false;
    let emailError: string | undefined;

    // No avisar al cliente cuando el correo es provisional (enlaces de pago sin datos)
    const placeholderEmail = (process.env.RESEND_ADMIN_EMAIL || 'hola@oronacional.com').toLowerCase();
    const canNotify =
      notify && status !== 'Pendiente' && order.customer_email && order.customer_email !== placeholderEmail;

    if (canNotify) {
      // Pedidos de broqueles: el idioma en que compró; los cobrados en USD
      // vienen de la versión en inglés del sitio
      const locale = order.locale === 'en' || order.currency === 'USD' ? 'en' : 'es';
      const tracking =
        status === 'Enviado' && (trackingNumber || order.tracking_number)
          ? {
              number: (trackingNumber || order.tracking_number) as string,
              carrier: trackingNumber ? carrier : order.shipping_carrier || carrier,
              url: trackingUrl(trackingNumber ? carrier : order.shipping_carrier, trackingNumber || order.tracking_number),
            }
          : null;
      const sent = await sendOrderStatusEmail(order, status, locale, note || null, tracking);
      emailSent = sent.success;
      emailError = sent.error;
    }

    return NextResponse.json({
      success: true,
      status,
      trackingSaved,
      emailSent,
      emailError,
      customerEmail: order.customer_email,
    });
  } catch (error) {
    console.error('[Admin orders] Unexpected error:', error);
    return NextResponse.json({ error: 'Error inesperado' }, { status: 500 });
  }
}
