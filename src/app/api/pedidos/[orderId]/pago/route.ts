import { NextRequest, NextResponse } from 'next/server';
import { getStripe, isStripeConfigured } from '@/lib/stripe/config';
import { createAdminClient } from '@/lib/supabase/admin';
import { BroquelOrderError, ensureOrderPaymentIntent, loadBroquelOrder } from '@/lib/orders/broquel';

// Cobro con tarjeta de un pedido de broqueles (de contado, MXN): devuelve el
// client secret del PaymentIntent para el Payment Element. El monto sale del
// pedido guardado. El webhook (o la consulta de la página del pedido) lo marca
// como pagado con finalizePaidOrder.

const noStore = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const { orderId } = await params;
    const token = request.nextUrl.searchParams.get('t');
    const admin = createAdminClient();
    const stripe = getStripe();
    if (!admin || !stripe || !isStripeConfigured()) {
      return NextResponse.json(
        { error: 'El pago con tarjeta no está disponible en este momento.', code: 'card_unavailable' },
        { status: 503, headers: noStore }
      );
    }

    const order = await loadBroquelOrder(admin, orderId, token);
    if (!order) return NextResponse.json({ error: 'Pedido no encontrado' }, { status: 404, headers: noStore });

    const result = await ensureOrderPaymentIntent(stripe, admin, order);
    return NextResponse.json(result, { headers: noStore });
  } catch (error) {
    if (error instanceof BroquelOrderError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 409, headers: noStore });
    }
    console.error('[Pedidos] Error al preparar el pago:', error);
    return NextResponse.json(
      { error: 'No se pudo iniciar el pago. Intenta de nuevo.' },
      { status: 502, headers: noStore }
    );
  }
}
