import { NextRequest, NextResponse } from 'next/server';
import { getStripe, isStripeConfigured } from '@/lib/stripe/config';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  LINK_PLANS,
  parseCheckoutCart,
  type CheckoutMethod,
  type LinkPlan,
  type ShippingMethod,
} from '@/lib/broquel-catalog/order';
import {
  BroquelOrderError,
  cancelAbandonedCardOrder,
  createBroquelOrder,
  getBankDetails,
} from '@/lib/orders/broquel';
import { sendBroquelOrderEmails } from '@/lib/email/resend';
import { normalizeWhatsAppNumber } from '@/lib/whatsapp';
import { getClientIp, rateLimit, retryAfterHeaders, type RateLimitResult } from '@/lib/security/rate-limit';
import { verifyTurnstile } from '@/lib/security/turnstile';
import { salesPausedResponse } from '@/lib/sales/status';

// Pedido del catálogo de broqueles (página /checkout).
// El navegador manda SOLO cantidades, datos de envío y método de pago; los
// precios, el descuento, el envío y el total se calculan en el servidor. En modo
// envia (migración 074) el envío llega como quoteToken firmado por
// /api/shipping/quote; sin token se cobra la tarifa fija.

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const METHODS: CheckoutMethod[] = ['card', 'transfer', 'link'];

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

// Límites: cada pedido crea filas, manda correos (transferencia y link) o crea
// un PaymentIntent (tarjeta). Compartidos entre instancias si Upstash está
// configurado (src/lib/security/rate-limit.ts).
const LIMIT_IP = { limit: 10, windowSec: 10 * 60 };
const LIMIT_EMAIL = { limit: 6, windowSec: 10 * 60 };
// Pedidos que mandan correo al recibirse (transferencia y link)
const LIMIT_IP_MAIL = { limit: 5, windowSec: 10 * 60 };
const LIMIT_EMAIL_MAIL = { limit: 3, windowSec: 10 * 60 };

const tooMany = (result: RateLimitResult) =>
  NextResponse.json(
    { error: 'Hiciste demasiados intentos seguidos. Espera unos minutos e inténtalo de nuevo.', code: 'rate_limited' },
    { status: 429, headers: retryAfterHeaders(result) }
  );

export async function POST(request: NextRequest) {
  try {
    const admin = createAdminClient();
    if (!admin) {
      console.error('[Pedidos] Falta SUPABASE_SERVICE_ROLE_KEY');
      return NextResponse.json({ error: 'No se pueden recibir pedidos en este momento.' }, { status: 503 });
    }

    // Ventas en pausa (Configuración): solo los administradores pueden comprar
    const paused = await salesPausedResponse(request, admin);
    if (paused) return paused;

    const ip = getClientIp(request.headers);
    const byIp = await rateLimit([{ key: `pedidos:ip:${ip}`, ...LIMIT_IP }]);
    if (!byIp.ok) return tooMany(byIp);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Solicitud no válida', code: 'invalid_input' }, { status: 400 });
    }

    const method = body.method as CheckoutMethod;
    if (!METHODS.includes(method)) {
      return NextResponse.json({ error: 'Elige un método de pago.', code: 'invalid_input' }, { status: 400 });
    }
    const plan = (LINK_PLANS as readonly number[]).includes(Number(body.plan)) ? (Number(body.plan) as LinkPlan) : 1;
    const locale: 'es' | 'en' = body.locale === 'en' ? 'en' : 'es';
    // Envío elegido: el servidor decide si el exprés se ofrece y cuánto cuesta
    const shippingMethod: ShippingMethod = body.shipping === 'express' ? 'express' : 'estandar';

    if (method === 'card' && !isStripeConfigured()) {
      return NextResponse.json(
        { error: 'El pago con tarjeta no está disponible en este momento. Elige transferencia o link de pago.', code: 'card_unavailable' },
        { status: 503 }
      );
    }

    const parsed = parseCheckoutCart(body.cart);
    if (!parsed.ok) {
      return NextResponse.json(
        { error: parsed.error === 'empty' ? 'Tu carrito está vacío.' : 'El carrito no es válido.', code: parsed.error },
        { status: 400 }
      );
    }

    const c = body.customer ?? {};
    const phoneDigits = text(c.phone, 40).replace(/\D/g, '');
    const customer = {
      name: text(c.name, 200),
      email: text(c.email, 200).toLowerCase(),
      phone: normalizeWhatsAppNumber(phoneDigits),
      street: text(c.street, 400),
      city: text(c.city, 120),
      state: text(c.state, 120),
      zip: text(c.zip, 10).replace(/\D/g, ''),
      notes: text(c.notes, 1000) || undefined,
    };
    const fields: string[] = [];
    if (customer.name.length < 3) fields.push('name');
    if (!EMAIL_REGEX.test(customer.email)) fields.push('email');
    if (phoneDigits.length < 10 || phoneDigits.length > 15) fields.push('phone');
    if (customer.street.length < 5) fields.push('street');
    if (customer.city.length < 2) fields.push('city');
    if (customer.state.length < 2) fields.push('state');
    if (!/^\d{5}$/.test(customer.zip)) fields.push('zip');
    if (fields.length > 0) {
      return NextResponse.json(
        { error: 'Revisa tus datos de contacto y envío.', code: 'invalid_customer', fields },
        { status: 400 }
      );
    }

    const byEmail = await rateLimit([
      { key: `pedidos:email:${customer.email}`, ...LIMIT_EMAIL },
      ...(method !== 'card'
        ? [
            { key: `pedidos:mail-ip:${ip}`, ...LIMIT_IP_MAIL },
            { key: `pedidos:mail-email:${customer.email}`, ...LIMIT_EMAIL_MAIL },
          ]
        : []),
    ]);
    if (!byEmail.ok) return tooMany(byEmail);

    if (!(await verifyTurnstile(body.turnstileToken, ip))) {
      return NextResponse.json(
        { error: 'No pudimos comprobar la verificación de seguridad.', code: 'captcha' },
        { status: 403 }
      );
    }

    // Usuario con sesión (opcional): el pedido queda ligado a su cuenta
    let userId: string | null = null;
    const auth = request.headers.get('authorization');
    if (auth?.startsWith('Bearer ')) {
      const { data } = await admin.auth.getUser(auth.slice(7));
      userId = data.user?.id ?? null;
    }

    // El cliente regresó a cambiar algo: el pedido con tarjeta sin pagar se cancela
    const previous = body.previous;
    if (previous && typeof previous.orderId === 'string' && typeof previous.token === 'string') {
      await cancelAbandonedCardOrder(getStripe(), admin, previous.orderId, previous.token).catch((error) =>
        console.warn('[Pedidos] No se pudo cancelar el pedido anterior:', error)
      );
    }

    const expected = Number(body.expectedTotal);
    const { order } = await createBroquelOrder(admin, {
      cart: parsed.cart,
      customer,
      method,
      plan,
      shippingMethod,
      locale,
      userId,
      expectedTotal: Number.isFinite(expected) && expected > 0 ? expected : null,
      // Modo envia: precio firmado por /api/shipping/quote (nunca un monto del navegador)
      shippingQuote: typeof body.shippingQuote === 'string' && body.shippingQuote ? body.shippingQuote.slice(0, 1200) : null,
    });

    // Transferencia y link: se avisa al cliente y al admin al recibir el pedido.
    // Tarjeta: los correos salen cuando Stripe confirma el cobro (finalizePaidOrder).
    if (method !== 'card') {
      const bank = method === 'transfer' ? await getBankDetails(admin) : null;
      await sendBroquelOrderEmails(order, method === 'transfer' ? 'transfer' : 'link', bank).catch((error) =>
        console.error('[Pedidos] Error al enviar los correos:', error)
      );
    }

    return NextResponse.json({
      orderId: order.id,
      orderNumber: order.order_number,
      token: order.access_token,
      method,
    });
  } catch (error) {
    if (error instanceof BroquelOrderError) {
      const status =
        error.code === 'server_error'
          ? 500
          : error.code === 'price_changed' ||
              error.code === 'shipping_unavailable' ||
              error.code === 'shipping_changed'
            ? 409
            : error.code === 'prices_unavailable'
              ? 503
              : 400;
      return NextResponse.json({ error: error.message, code: error.code, ...error.details }, { status });
    }
    console.error('[Pedidos] Error inesperado:', error);
    return NextResponse.json({ error: 'No se pudo crear el pedido. Intenta de nuevo.' }, { status: 500 });
  }
}
