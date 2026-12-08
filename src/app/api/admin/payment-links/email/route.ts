import { NextResponse } from 'next/server';
import { guardAdmin } from '@/lib/admin/server';
import { sendPaymentLinkEmail } from '@/lib/email/resend';
import { emailPaymentLink } from '@/lib/payment-links/share';

export const dynamic = 'force-dynamic';

/** Link de pago › «Correo»: manda el link al cliente con Resend. Solo administradores. */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  try {
    const result = await emailPaymentLink(
      guard.admin,
      { orderId: body?.orderId, email: body?.email },
      {
        send: sendPaymentLinkEmail,
        placeholderEmail: process.env.RESEND_ADMIN_EMAIL || 'hola@oronacional.com',
      }
    );
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, to: result.to });
  } catch (error) {
    console.error('[PaymentLinks] Correo:', error);
    return NextResponse.json({ error: 'Error inesperado' }, { status: 500 });
  }
}
