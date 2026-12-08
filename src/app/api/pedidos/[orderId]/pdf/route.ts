import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getBankDetails, loadBroquelOrder } from '@/lib/orders/broquel';
import { buildBroquelOrderPdf } from '@/lib/orders/broquel-pdf';
import { getCachedSiteContact } from "@/lib/site-contact-cache";

// PDF del pedido (resumen con fotos, totales e instrucciones de pago).
// Solo con el token secreto del pedido.

export const runtime = 'nodejs';

export async function GET(request: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const { orderId } = await params;
    const token = request.nextUrl.searchParams.get('t');
    const admin = createAdminClient();
    if (!admin) return NextResponse.json({ error: 'Servicio no disponible' }, { status: 503 });

    const order = await loadBroquelOrder(admin, orderId, token);
    if (!order) return NextResponse.json({ error: 'Pedido no encontrado' }, { status: 404 });

    const bank = order.payment_method === 'Transferencia' ? await getBankDetails(admin) : null;
    const bytes = await buildBroquelOrderPdf(order, bank, order.payment_link_url ?? null, await getCachedSiteContact());
    const fileName = `Pedido_${order.order_number}_Oro_Nacional.pdf`.replace(/[^A-Za-z0-9_.-]/g, '_');

    return new NextResponse(Buffer.from(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${request.nextUrl.searchParams.get('descargar') === '1' ? 'attachment' : 'inline'}; filename="${fileName}"`,
        'Cache-Control': 'private, no-store',
        'X-Robots-Tag': 'noindex',
      },
    });
  } catch (error) {
    console.error('[Pedidos] Error al generar el PDF:', error);
    return NextResponse.json({ error: 'No se pudo generar el PDF' }, { status: 500 });
  }
}
