import { NextRequest, NextResponse } from 'next/server';
import { getStripe } from '@/lib/stripe/config';
import { createAdminClient } from '@/lib/supabase/admin';
import { finalizePaidOrder } from '@/lib/orders/server';
import { getBankDetails, loadBroquelOrder, toPublicOrder } from '@/lib/orders/broquel';

// Datos del pedido para su página de confirmación. Solo con el token secreto
// del pedido (va en la URL que recibe el cliente y en su correo).
// Si el pedido se pagó con tarjeta y el webhook aún no llega, se confirma aquí
// consultando a Stripe (igual que /api/checkout/status).

const noStore = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const { orderId } = await params;
    const token = request.nextUrl.searchParams.get('t');
    const admin = createAdminClient();
    if (!admin) return NextResponse.json({ error: 'Servicio no disponible' }, { status: 503, headers: noStore });

    let order = await loadBroquelOrder(admin, orderId, token);
    if (!order) return NextResponse.json({ error: 'Pedido no encontrado' }, { status: 404, headers: noStore });

    const stripe = getStripe();
    if (stripe && order.stripe_payment_intent_id && order.payment_status !== 'Pagado') {
      try {
        const pi = await stripe.paymentIntents.retrieve(order.stripe_payment_intent_id);
        if (pi.status === 'succeeded' && pi.metadata?.orderId === order.id) {
          const result = await finalizePaidOrder(admin, pi);
          if (!result.ok) console.error('[Pedidos] No se pudo confirmar el pago:', result.reason);
          order = (await loadBroquelOrder(admin, orderId, token)) ?? order;
        }
      } catch (error) {
        console.warn('[Pedidos] No se pudo consultar el pago:', error);
      }
    }

    const bank = order.payment_method === 'Transferencia' ? await getBankDetails(admin) : null;
    return NextResponse.json(toPublicOrder(order, bank), { headers: noStore });
  } catch (error) {
    console.error('[Pedidos] Error al leer el pedido:', error);
    return NextResponse.json({ error: 'No se pudo cargar el pedido' }, { status: 500, headers: noStore });
  }
}
