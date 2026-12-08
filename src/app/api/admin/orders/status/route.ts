import { NextRequest, NextResponse } from 'next/server';
import { guardAdmin } from '@/lib/admin/server';
import { sendOrderStatusEmail } from '@/lib/email/resend';
import { applyBroquelOrderStock } from '@/lib/orders/stock';
import { changeOrderStatus } from '@/lib/orders/admin-status';

/**
 * Cambia el estado de un pedido desde el admin y avisa al cliente por correo
 * con el diseño del sitio. Con `confirmPayment: true` es el botón «Confirmar
 * pago» de una transferencia (la lógica vive en lib/orders/admin-status.ts).
 * Solo administradores.
 */
export async function POST(request: NextRequest) {
  try {
    const guard = await guardAdmin(request);
    if (!guard.ok) return guard.response;

    const body = await request.json().catch(() => null);
    const result = await changeOrderStatus(
      guard.admin,
      {
        orderId: body?.orderId,
        status: body?.status,
        note: body?.note,
        notify: body?.notify,
        trackingNumber: body?.trackingNumber,
        carrier: body?.carrier,
        confirmPayment: body?.confirmPayment,
      },
      {
        sendStatusEmail: sendOrderStatusEmail,
        applyStock: applyBroquelOrderStock,
        placeholderEmail: process.env.RESEND_ADMIN_EMAIL || 'hola@oronacional.com',
      }
    );

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.httpStatus });
    return NextResponse.json({
      success: true,
      status: result.status,
      paymentConfirmed: result.paymentConfirmed,
      trackingSaved: result.trackingSaved,
      emailSent: result.emailSent,
      emailError: result.emailError,
      customerEmail: result.customerEmail,
    });
  } catch (error) {
    console.error('[Admin orders] Unexpected error:', error);
    return NextResponse.json({ error: 'Error inesperado' }, { status: 500 });
  }
}
