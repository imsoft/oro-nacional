import { Resend } from 'resend';
import { render } from 'react-email';
import { ContactFormEmail } from '../../../emails/contact-form-email';
import { ContactConfirmationEmail } from '../../../emails/contact-confirmation-email';
import { OrderConfirmationEmail } from '../../../emails/order-confirmation-email';
import { OrderNotificationEmail } from '../../../emails/order-notification-email';
import { EmailConfirmation } from '../../../emails/email-confirmation';
import { OrderStatusEmail } from '../../../emails/order-status-email';
import {
  BroquelOrderEmail,
  type BroquelEmailBank,
  type BroquelEmailLine,
  type BroquelEmailVariant,
} from '../../../emails/broquel-order-email';
import { BroquelOrderAdminEmail } from '../../../emails/broquel-order-admin-email';
import { PaymentLinkEmail, type PaymentLinkEmailProps } from '../../../emails/payment-link-email';
import type { ContactMessage } from '@/types/contact';
import type { Order, OrderItem, OrderStatus } from '@/types/order';
import { orderPageUrl, orderPdfUrl } from '@/lib/orders/links';
import { getWhatsAppHref } from '@/lib/whatsapp';
import { getSiteContact } from '@/lib/site-contact-server';

// Email de la empresa (debe configurarse en Resend)
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || 'noreply@oronacional.com';
const ADMIN_EMAIL = process.env.RESEND_ADMIN_EMAIL || 'hola@oronacional.com';

// Función para obtener instancia de Resend (solo cuando se necesite)
function getResend() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new Resend(apiKey);
}

/**
 * Enviar correo de notificación al admin cuando se recibe un mensaje de contacto
 */
export async function sendContactFormNotificationEmail(
  message: ContactMessage,
  locale: 'es' | 'en' = 'es'
): Promise<{ success: boolean; error?: string }> {
  try {
    // Si no hay API key, solo loguear (modo desarrollo)
    if (!process.env.RESEND_API_KEY) {
      console.log('📧 [DEV] Contact form notification email would be sent:', {
        to: ADMIN_EMAIL,
        from: FROM_EMAIL,
        subject: locale === 'es' 
          ? `Nuevo mensaje de contacto de ${message.name}`
          : `New contact message from ${message.name}`,
        message,
      });
      return { success: true };
    }

    const resend = getResend();
    if (!resend) {
      return { success: false, error: 'Resend API key not configured' };
    }

    const emailHtml = await render(
      ContactFormEmail({
        contact: await getSiteContact(),
        name: message.name,
        email: message.email,
        phone: message.phone || undefined,
        subject: message.subject,
        message: message.message,
        locale,
      })
    );

    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: ADMIN_EMAIL,
      subject:
        locale === 'es'
          ? `Nuevo mensaje de contacto de ${message.name}`
          : `New contact message from ${message.name}`,
      html: emailHtml,
    });

    if (error) {
      console.error('Error sending contact form notification email:', error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Error sending contact form notification email:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Enviar correo de confirmación al cliente cuando envía un mensaje de contacto
 */
export async function sendContactConfirmationEmail(
  name: string,
  email: string,
  locale: 'es' | 'en' = 'es'
): Promise<{ success: boolean; error?: string }> {
  try {
    // Si no hay API key, solo loguear (modo desarrollo)
    if (!process.env.RESEND_API_KEY) {
      console.log('📧 [DEV] Contact confirmation email would be sent:', {
        to: email,
        from: FROM_EMAIL,
        subject: locale === 'es'
          ? 'Gracias por contactarnos - Oro Nacional'
          : 'Thank you for contacting us - Oro Nacional',
        name,
      });
      return { success: true };
    }

    const resend = getResend();
    if (!resend) {
      return { success: false, error: 'Resend API key not configured' };
    }

    const emailHtml = await render(
      ContactConfirmationEmail({
        contact: await getSiteContact(),
        name,
        locale,
      })
    );

    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject:
        locale === 'es'
          ? 'Gracias por contactarnos - Oro Nacional'
          : 'Thank you for contacting us - Oro Nacional',
      html: emailHtml,
    });

    if (error) {
      console.error('Error sending contact confirmation email:', error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Error sending contact confirmation email:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

// Los correos muestran los montos en la moneda que se le cobró al cliente.
// subtotal/total/unit_price del pedido están en MXN; para pedidos en USD se
// usan total_charged / unit_price_charged.
function orderTotal(order: Order): number {
  return order.currency === 'USD' && order.total_charged != null
    ? Number(order.total_charged)
    : Number(order.total);
}

function orderUnitPrice(order: Order, item: OrderItem): number {
  return order.currency === 'USD' && item.unit_price_charged != null
    ? Number(item.unit_price_charged)
    : Number(item.unit_price);
}

/**
 * Enviar correo de confirmación al cliente cuando realiza una compra
 */
export async function sendOrderConfirmationEmail(
  order: Order,
  locale: 'es' | 'en' = 'es'
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!order.items || order.items.length === 0) {
      return { success: false, error: 'Order has no items' };
    }

    // Si no hay API key, solo loguear (modo desarrollo)
    if (!process.env.RESEND_API_KEY) {
      console.log('📧 [DEV] Order confirmation email would be sent:', {
        to: order.customer_email,
        from: FROM_EMAIL,
        subject: locale === 'es'
          ? `Confirmación de pedido ${order.order_number} - Oro Nacional`
          : `Order confirmation ${order.order_number} - Oro Nacional`,
        orderNumber: order.order_number,
      });
      return { success: true };
    }

    const resend = getResend();
    if (!resend) {
      return { success: false, error: 'Resend API key not configured' };
    }

    const emailHtml = await render(
      OrderConfirmationEmail({
        contact: await getSiteContact(),
        orderNumber: order.order_number,
        customerName: order.customer_name,
        items: order.items.map((item) => ({
          product_name: item.product_name,
          quantity: item.quantity,
          unit_price: orderUnitPrice(order, item),
          size: item.size || null,
          material: item.material || null,
        })),
        subtotal: orderTotal(order),
        shippingCost: Number(order.shipping_cost),
        tax: Number(order.tax),
        total: orderTotal(order),
        currency: order.currency || 'MXN',
        shippingAddress: order.shipping_address,
        shippingCity: order.shipping_city,
        shippingState: order.shipping_state,
        shippingZipCode: order.shipping_zip_code,
        paymentMethod: order.payment_method,
        locale,
      })
    );

    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: order.customer_email,
      subject:
        locale === 'es'
          ? `Confirmación de pedido ${order.order_number} - Oro Nacional`
          : `Order confirmation ${order.order_number} - Oro Nacional`,
      html: emailHtml,
    });

    if (error) {
      console.error('Error sending order confirmation email:', error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Error sending order confirmation email:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Enviar correo de confirmación de cuenta al usuario recién registrado
 */
export async function sendEmailConfirmation(
  name: string,
  email: string,
  confirmationUrl: string,
  locale: 'es' | 'en' = 'es'
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!process.env.RESEND_API_KEY) {
      console.log('📧 [DEV] Email confirmation would be sent:', { to: email, confirmationUrl });
      return { success: true };
    }

    const resend = getResend();
    if (!resend) {
      return { success: false, error: 'Resend API key not configured' };
    }

    const emailHtml = await render(
      EmailConfirmation({ customerName: name, confirmationUrl, locale, contact: await getSiteContact() })
    );

    const subject = locale === 'es'
      ? 'Confirma tu cuenta - Oro Nacional'
      : 'Confirm your account - Oro Nacional';

    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html: emailHtml,
    });

    if (error) {
      console.error('Error sending email confirmation:', error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Error sending email confirmation:', error);
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Enviar correo de notificación al admin cuando se recibe un nuevo pedido
 */
export async function sendOrderNotificationEmail(
  order: Order,
  locale: 'es' | 'en' = 'es'
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!order.items || order.items.length === 0) {
      return { success: false, error: 'Order has no items' };
    }

    // Si no hay API key, solo loguear (modo desarrollo)
    if (!process.env.RESEND_API_KEY) {
      console.log('📧 [DEV] Order notification email would be sent:', {
        to: ADMIN_EMAIL,
        from: FROM_EMAIL,
        subject: locale === 'es'
          ? `Nuevo pedido ${order.order_number} - Oro Nacional`
          : `New order ${order.order_number} - Oro Nacional`,
        orderNumber: order.order_number,
      });
      return { success: true };
    }

    const resend = getResend();
    if (!resend) {
      return { success: false, error: 'Resend API key not configured' };
    }

    const emailHtml = await render(
      OrderNotificationEmail({
        contact: await getSiteContact(),
        orderNumber: order.order_number,
        customerName: order.customer_name,
        customerEmail: order.customer_email,
        customerPhone: order.customer_phone,
        customerWhatsapp: order.customer_whatsapp ?? null,
        items: order.items.map((item) => ({
          product_name: item.product_name,
          quantity: item.quantity,
          unit_price: orderUnitPrice(order, item),
          size: item.size || null,
          material: item.material || null,
        })),
        subtotal: orderTotal(order),
        shippingCost: Number(order.shipping_cost),
        tax: Number(order.tax),
        total: orderTotal(order),
        currency: order.currency || 'MXN',
        shippingAddress: order.shipping_address,
        shippingCity: order.shipping_city,
        shippingState: order.shipping_state,
        shippingZipCode: order.shipping_zip_code,
        paymentMethod: order.payment_method,
        locale,
      })
    );

    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: ADMIN_EMAIL,
      subject:
        locale === 'es'
          ? `Nuevo pedido ${order.order_number} - Oro Nacional`
          : `New order ${order.order_number} - Oro Nacional`,
      html: emailHtml,
    });

    if (error) {
      console.error('Error sending order notification email:', error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Error sending order notification email:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}


/**
 * Avisar al cliente de un cambio de estado de su pedido (Procesando, Enviado,
 * Entregado, Cancelado). Mismo diseño que el resto de los correos.
 */
export async function sendOrderStatusEmail(
  order: Order,
  status: OrderStatus,
  locale: 'es' | 'en' = 'es',
  note?: string | null,
  /** Guía de envío al pasar a Enviado (DHL con link de rastreo) */
  tracking?: { number: string; carrier: string; url: string | null } | null
): Promise<{ success: boolean; error?: string }> {
  const subjects: Record<'es' | 'en', Record<OrderStatus, string>> = {
    es: {
      Pendiente: 'Recibimos tu pedido',
      Procesando: 'Estamos preparando tu pedido',
      Enviado: '¡Tu pedido va en camino!',
      Entregado: 'Tu pedido fue entregado',
      Cancelado: 'Tu pedido fue cancelado',
    },
    en: {
      Pendiente: 'We received your order',
      Procesando: 'We are preparing your order',
      Enviado: 'Your order is on its way!',
      Entregado: 'Your order was delivered',
      Cancelado: 'Your order was cancelled',
    },
  };
  const subject = `${subjects[locale][status]} · ${order.order_number} - Oro Nacional`;

  try {
    if (!process.env.RESEND_API_KEY) {
      console.log('📧 [DEV] Order status email would be sent:', { to: order.customer_email, subject });
      return { success: true };
    }

    const resend = getResend();
    if (!resend) {
      return { success: false, error: 'Resend API key not configured' };
    }

    const emailHtml = await render(
      OrderStatusEmail({
        contact: await getSiteContact(),
        orderNumber: order.order_number,
        customerName: order.customer_name,
        status,
        locale,
        note: note ?? null,
        tracking: tracking ?? null,
      })
    );

    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: order.customer_email,
      subject,
      html: emailHtml,
    });

    if (error) {
      console.error('Error sending order status email:', error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Error sending order status email:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

// =============================================
// Pedidos del catálogo de broqueles (etapa 2)
// =============================================

/** Líneas del pedido para los correos, en el idioma del cliente. */
function broquelEmailLines(order: Order, locale: 'es' | 'en'): BroquelEmailLine[] {
  const en = locale === 'en';
  return (order.items ?? []).map((item) => {
    const qty = item.quantity;
    let detail = '';
    if (item.line_kind === 'modelo') {
      detail = en ? `${qty} ${qty === 1 ? 'pair' : 'pairs'}` : `${qty} ${qty === 1 ? 'par' : 'pares'}`;
    } else if (item.line_kind === 'paquete') {
      detail = en ? `${qty} ${qty === 1 ? 'package' : 'packages'}` : `${qty} ${qty === 1 ? 'paquete' : 'paquetes'}`;
    }
    let name = item.product_name;
    if (en && item.line_kind === 'paquete' && item.package_pairs) name = `Package of ${item.package_pairs} pairs${/con caja/i.test(item.product_name) ? ' with box' : ''}`;
    if (en && item.line_kind === 'descuento') name = `Quantity discount (${Number(order.discount_percent ?? 0)}%)`;
    if (en && item.line_kind === 'financiamiento') name = `Financing cost (${order.installments_plan ?? ''} months)`;
    return { name, detail, subtotal: Number(item.subtotal) };
  });
}

/**
 * Correo al cliente y aviso al admin de un pedido de broqueles.
 * - paid: tarjeta cobrada (desde finalizePaidOrder)
 * - transfer: pedido apartado, pendiente de transferencia
 * - link: solicitud de link de pago
 * Los asuntos van en español y sin emojis.
 */
export async function sendBroquelOrderEmails(
  order: Order,
  variant: BroquelEmailVariant,
  bank: BroquelEmailBank | null
): Promise<{ customer: boolean; admin: boolean }> {
  const locale: 'es' | 'en' = order.locale === 'en' ? 'en' : 'es';
  const lines = broquelEmailLines(order, locale);
  const total = Number(order.total_charged ?? order.total);
  const months = order.installments_plan ?? null;
  const pageUrl = orderPageUrl(order);
  const pdfUrl = orderPdfUrl(order);
  const payUrl = variant === 'link' ? order.payment_link_url ?? null : null;
  const address = `${order.shipping_address}, ${order.shipping_city}, ${order.shipping_state}, C. P. ${order.shipping_zip_code}`;

  const customerSubject = {
    paid: `Pedido ${order.order_number} confirmado - Oro Nacional`,
    transfer: `Pedido ${order.order_number}: datos para tu transferencia - Oro Nacional`,
    link: `Pedido ${order.order_number}: tu link de pago - Oro Nacional`,
  }[variant];
  const adminSubject = {
    paid: `Pedido ${order.order_number} pagado con tarjeta`,
    transfer: `Nuevo pedido ${order.order_number} por transferencia`,
    link: `Solicitud de link de pago: pedido ${order.order_number}`,
  }[variant];

  if (!process.env.RESEND_API_KEY) {
    console.log('[DEV] Broquel order emails would be sent:', {
      to: order.customer_email,
      customerSubject,
      admin: ADMIN_EMAIL,
      adminSubject,
    });
    return { customer: true, admin: true };
  }
  const resend = getResend();
  if (!resend) return { customer: false, admin: false };

  const result = { customer: false, admin: false };
  try {
    const html = await render(
      BroquelOrderEmail({
        contact: await getSiteContact(),
        variant,
        locale,
        orderNumber: order.order_number,
        customerName: order.customer_name,
        lines,
        shipping: Number(order.shipping_cost ?? 0),
        shippingPending: !!order.shipping_pending,
        shippingExpress: order.shipping_method === 'express',
        total,
        months,
        monthly: months ? Math.round((total / months) * 100) / 100 : null,
        bank,
        payUrl,
        pageUrl,
        pdfUrl,
        address,
        whatsappDisplay: (await getSiteContact()).phoneIntlDisplay,
      })
    );
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: order.customer_email,
      subject: customerSubject,
      html,
    });
    if (error) console.error('[Broquel email] Cliente:', error);
    else result.customer = true;
  } catch (error) {
    console.error('[Broquel email] Cliente:', error);
  }

  try {
    const whatsapp = order.customer_whatsapp || order.customer_phone;
    const html = await render(
      BroquelOrderAdminEmail({
        contact: await getSiteContact(),
        variant,
        orderNumber: order.order_number,
        method: order.payment_method,
        customerName: order.customer_name,
        customerEmail: order.customer_email,
        customerPhone: order.customer_phone,
        customerWhatsAppHref: getWhatsAppHref(
          whatsapp,
          `Hola ${order.customer_name}, te escribimos de Oro Nacional por tu pedido ${order.order_number}.`
        ),
        address,
        notes: order.customer_notes,
        lines: broquelEmailLines(order, 'es'),
        totalPairs: order.total_pairs ?? null,
        discountPercent: Number(order.discount_percent ?? 0),
        shipping: Number(order.shipping_cost ?? 0),
        shippingPending: !!order.shipping_pending,
        shippingExpress: order.shipping_method === 'express',
        total,
        months,
        payUrl,
        bankMissing: variant === 'transfer' && !bank,
        pdfUrl,
      })
    );
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: ADMIN_EMAIL,
      subject: adminSubject,
      html,
    });
    if (error) console.error('[Broquel email] Admin:', error);
    else result.admin = true;
  } catch (error) {
    console.error('[Broquel email] Admin:', error);
  }
  return result;
}

// =============================================
// Link de pago enviado desde el panel
// =============================================

/**
 * Manda al cliente el link de pago generado en el panel (Link de pago ›
 * «Correo»). Asunto en español y sin emojis.
 */
export async function sendPaymentLinkEmail(
  to: string,
  data: Omit<PaymentLinkEmailProps, 'contact'>
): Promise<{ success: boolean; error?: string }> {
  const subject = `Tu link de pago de Oro Nacional · ${data.orderNumber}`;
  try {
    if (!process.env.RESEND_API_KEY) {
      console.log('📧 [DEV] Payment link email would be sent:', { to, subject });
      return { success: true };
    }
    const resend = getResend();
    if (!resend) return { success: false, error: 'Resend API key not configured' };

    const html = await render(PaymentLinkEmail({ ...data, contact: await getSiteContact() }));
    const { error } = await resend.emails.send({ from: FROM_EMAIL, to, subject, html });
    if (error) {
      console.error('[Payment link email]', error);
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (error) {
    console.error('[Payment link email]', error);
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}
