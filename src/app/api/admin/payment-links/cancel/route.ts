import { NextResponse } from 'next/server';
import { guardAdmin } from '@/lib/admin/server';
import { getStripe } from '@/lib/stripe/config';
import { cancelPaymentLink } from '@/lib/payment-links/share';

export const dynamic = 'force-dynamic';

/** Link de pago › «Cancelar»: el link deja de cobrar y el pedido queda Cancelado. Solo administradores. */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  try {
    const result = await cancelPaymentLink(
      guard.admin,
      { orderId: body?.orderId },
      {
        expireCheckoutSession: async (sessionId) => {
          const stripe = getStripe();
          if (!stripe) throw new Error('Stripe no está configurado');
          const session = await stripe.checkout.sessions.retrieve(sessionId);
          if (session.status === 'complete') return 'paid';
          if (session.status === 'expired') return 'already_closed';
          await stripe.checkout.sessions.expire(sessionId);
          return 'expired';
        },
      }
    );
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[PaymentLinks] Cancelar:', error);
    return NextResponse.json({ error: 'No se pudo cancelar el link en Stripe. Intenta de nuevo.' }, { status: 502 });
  }
}
