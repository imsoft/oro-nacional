// =============================================
// Pedidos del catálogo de broqueles (etapa 2) — SOLO servidor
// =============================================
// El navegador manda solo cantidades (pares por clave, paquete personalizado y
// paquetes listos), sus datos y el método de pago. Precios, descuentos, envío y
// total se calculan aquí con el catálogo del servidor (getBroquelCatalog) y las
// mismas funciones del carrito (summarizeCart / appliedDiscount).

import { randomBytes, timingSafeEqual } from 'crypto';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Order, PaymentMethod } from '@/types/order';
import type { CartInput } from '@/lib/broquel-catalog/cart';
import { getBroquelCatalog } from '@/lib/broquel-catalog/server';
import {
  buildCartContext,
  buildOrderLines,
  quoteOrder,
  settingsForZip,
  type CheckoutMethod,
  type LinkPlan,
  type OrderQuote,
  type ShippingMethod,
  type ShippingSettings,
  withShippingPrice,
} from '@/lib/broquel-catalog/order';
import { orderTrackingUrl } from '@/lib/orders/tracking';
import { getShippingConfig, resolveCheckoutShipping } from '@/lib/shipping/server';
import { zoneForZip } from '@/lib/shipping/settings';
import { getFinancedTotal } from '@/lib/payment-links/installments';
import { getOrderWithItems } from '@/lib/orders/server';
import { INSTALLMENT_LINK_TTL_SECONDS } from '@/lib/payment-links/server';
import { installmentsPagePath, installmentsPageUrl, orderPageUrl } from '@/lib/orders/links';

if (typeof window !== 'undefined') {
  throw new Error('orders/broquel solo puede usarse en el servidor');
}

export type BroquelOrderErrorCode =
  | 'invalid_input'
  | 'empty'
  | 'unavailable'
  | 'prices_unavailable'
  | 'price_changed'
  | 'plan_unavailable'
  | 'shipping_unavailable'
  | 'shipping_changed'
  | 'unknown_zip'
  | 'not_payable'
  | 'server_error';

export class BroquelOrderError extends Error {
  code: BroquelOrderErrorCode;
  details?: Record<string, unknown>;
  constructor(code: BroquelOrderErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export const METHOD_LABEL: Record<CheckoutMethod, PaymentMethod> = {
  card: 'Tarjeta',
  transfer: 'Transferencia',
  link: 'Link de pago',
};

export interface BroquelCustomerInput {
  name: string;
  email: string;
  phone: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  notes?: string;
}

export interface BankDetails {
  bankName: string | null;
  holder: string | null;
  clabe: string | null;
  accountNumber: string | null;
}

/** Pedido de broqueles con sus columnas de la migración 062. */
export type BroquelOrder = Order & {
  installments_plan?: number | null;
  base_amount?: number | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const textOrNull = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

/** ¿La fila de store_settings ya trae las columnas de la migración 064? */
export const hasStoreRules = (row: Record<string, unknown> | null | undefined): boolean =>
  !!row && 'auto_hide_sold_out' in row;

/**
 * Ajustes de envío de store_settings. El exprés solo se ofrece con un costo
 * mayor a 0 y con la migración 064 (sin ella no se puede guardar el método
 * elegido en el pedido).
 */
export async function getShippingSettings(client: SupabaseClient): Promise<ShippingSettings> {
  // '*' para saber si la 064 ya se corrió sin romper la consulta si no
  const { data, error } = await client.from('store_settings').select('*').limit(1).maybeSingle();
  if (error) console.error('[Broquel order] Ajustes de envío:', error);
  const row = (data ?? null) as Record<string, unknown> | null;
  const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
  const from = num(row?.free_shipping_from);
  const std = num(row?.standard_shipping_cost);
  const exp = num(row?.express_shipping_cost);
  return {
    freeShippingFrom: from != null && Number.isFinite(from) ? from : null,
    // Vacío en el panel = "por confirmar": no se cobra y se avisa (no es 0 ni error)
    standardCost: std != null && Number.isFinite(std) ? Math.max(0, std) : null,
    expressCost: hasStoreRules(row) && exp != null && Number.isFinite(exp) && exp > 0 ? exp : null,
    deliveryTime: textOrNull(row?.delivery_time),
  };
}

/**
 * Datos bancarios para transferencia (store_settings, migración 062).
 * null si no están capturados o la migración aún no se corre.
 */
export async function getBankDetails(admin: SupabaseClient): Promise<BankDetails | null> {
  const { data, error } = await admin
    .from('store_settings')
    .select('bank_name, bank_account_holder, bank_clabe, bank_account_number')
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error('[Broquel order] Datos bancarios:', error.message);
    return null;
  }
  const bank: BankDetails = {
    bankName: textOrNull(data?.bank_name),
    holder: textOrNull(data?.bank_account_holder),
    clabe: textOrNull(data?.bank_clabe),
    accountNumber: textOrNull(data?.bank_account_number),
  };
  // Sin CLABE ni número de cuenta no se puede transferir
  return bank.clabe || bank.accountNumber ? bank : null;
}

/**
 * Ajustes de envío que cobra la tienda: los de store_settings o, en modo
 * «zonas» (migración 077), las dos tarifas por zona. Con zonas el costo queda
 * sin resolver hasta aplicar settingsForZip con el C. P. de entrega.
 */
export async function getStoreShipping(admin: SupabaseClient): Promise<ShippingSettings> {
  const [settings, { config, has077 }] = await Promise.all([getShippingSettings(admin), getShippingConfig(admin)]);
  if (!has077 || config.mode !== 'zonas') return settings;
  return { ...settings, standardCost: null, expressCost: null, zones: config.zones };
}

/** Cotiza el carrito con el catálogo y el envío actuales (el de la zona, si hay C. P.). */
export async function quoteBroquelCart(
  admin: SupabaseClient,
  cart: CartInput,
  locale: 'es' | 'en',
  shippingMethod: ShippingMethod = 'estandar',
  zip: string | null = null
) {
  const [catalog, stored] = await Promise.all([getBroquelCatalog(), getStoreShipping(admin)]);
  const shipping = zip ? settingsForZip(stored, zip) : stored;
  if (!catalog.pricesAvailable) {
    throw new BroquelOrderError('prices_unavailable', 'Los precios no están disponibles en este momento.');
  }
  const ctx = buildCartContext(catalog, locale);
  const quote = quoteOrder(cart, ctx, shipping, shippingMethod);
  return { ctx, quote, shipping };
}

/** Compara el token de acceso del pedido sin filtrar tiempos. */
export function tokenMatches(order: { access_token?: string | null }, token: string | null | undefined): boolean {
  if (!order.access_token || !token) return false;
  const a = Buffer.from(order.access_token);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Crea el pedido y sus líneas. No cobra: la tarjeta se cobra con
 * ensureOrderPaymentIntent desde la página del pedido; la transferencia la
 * confirma el admin; el link a meses se paga en /pago/[id].
 */
export async function createBroquelOrder(
  admin: SupabaseClient,
  params: {
    cart: CartInput;
    customer: BroquelCustomerInput;
    method: CheckoutMethod;
    plan: LinkPlan;
    /** Envío elegido; el exprés solo si la tienda lo ofrece */
    shippingMethod?: ShippingMethod;
    locale: 'es' | 'en';
    userId: string | null;
    /** Total que vio el cliente; si cambió, se avisa en lugar de cobrar otro monto */
    expectedTotal: number | null;
    /**
     * quoteToken de /api/shipping/quote (modo envia, migración 074). Sin él se
     * cobra la tarifa fija; con él, el precio firmado si sigue siendo válido.
     */
    shippingQuote?: string | null;
  }
): Promise<{ order: BroquelOrder; quote: OrderQuote }> {
  const { cart, customer, method, locale, userId } = params;
  const plan: LinkPlan = method === 'link' ? params.plan : 1;

  const requestedShipping: ShippingMethod = params.shippingMethod === 'express' ? 'express' : 'estandar';
  const quoted = await quoteBroquelCart(admin, cart, locale, requestedShipping, customer.zip);
  const { ctx } = quoted;
  let quote = quoted.quote;

  // Tarifa por zona con un C. P. que no es de ningún estado: no hay qué cobrar
  if (quoted.shipping.zones && !zoneForZip(quoted.shipping.zones, customer.zip)) {
    throw new BroquelOrderError('unknown_zip', 'No encontramos ese código postal. Revísalo para calcular el envío.');
  }

  // Envío cotizado con Envia: el precio sale SOLO del quoteToken firmado
  const envia = params.shippingQuote
    ? await resolveCheckoutShipping(admin, {
        token: params.shippingQuote,
        zip: customer.zip,
        method: requestedShipping,
        pieces: quote.totalPairs,
        merchandise: quote.merchandise,
      })
    : ({ kind: 'fijo' } as const);
  if (envia.kind === 'changed') {
    throw new BroquelOrderError('shipping_changed', 'El costo de envío cambió. Revisa el total y vuelve a confirmar.', {
      reason: envia.reason,
    });
  }
  if (envia.kind === 'envia') {
    quote = withShippingPrice(quote, envia.payload.p, envia.payload.m);
  } else if (requestedShipping === 'express' && quote.shippingMethod !== 'express') {
    // Exprés pedido pero ya no se ofrece (cambió la configuración): se avisa
    throw new BroquelOrderError('shipping_unavailable', 'El envío exprés ya no está disponible. Revisa el total.');
  }

  if (quote.unavailable.length > 0) {
    throw new BroquelOrderError('unavailable', 'Algunos modelos o paquetes ya no están disponibles.', {
      unavailable: quote.unavailable,
    });
  }
  if (quote.summary.empty || !(quote.total > 0)) {
    throw new BroquelOrderError('empty', 'Tu carrito está vacío.');
  }
  if (params.expectedTotal != null && Math.abs(params.expectedTotal - quote.total) > 0.5) {
    throw new BroquelOrderError('price_changed', 'Los precios se actualizaron. Revisa el nuevo total.', {
      total: quote.total,
    });
  }

  // Meses con intereses: el total se infla para cubrir la comisión del plan
  const financed = plan > 1 ? getFinancedTotal(quote.total, plan) : null;
  if (plan > 1 && (!financed || !financed.meetsMinimum)) {
    throw new BroquelOrderError('plan_unavailable', 'El plazo elegido no está disponible para este monto.');
  }
  const financing = financed ? financed.financing : 0;
  const total = financed ? financed.total : quote.total;

  const token = randomBytes(24).toString('base64url');
  const lines = buildOrderLines(quote, ctx, quote.pack);
  const merchandise = round2(quote.merchandise);

  let order: BroquelOrder | null = null;
  for (let attempt = 0; attempt < 3 && !order; attempt++) {
    const { data: orderNumber, error: numberError } = await admin.rpc('generate_order_number');
    if (numberError) {
      console.error('[Broquel order] Número de pedido:', numberError);
      throw new BroquelOrderError('server_error', 'No se pudo crear el pedido.');
    }

    const { data, error } = await admin
      .from('orders')
      .insert({
        order_number: orderNumber,
        user_id: userId,
        customer_name: customer.name,
        customer_email: customer.email,
        customer_phone: customer.phone,
        customer_whatsapp: customer.phone.replace(/\D/g, '') || null,
        shipping_address: customer.street,
        shipping_city: customer.city,
        shipping_state: customer.state,
        shipping_zip_code: customer.zip,
        shipping_country: 'México',
        // subtotal = mercancía con descuento (+ financiamiento); total = subtotal + envío
        subtotal: round2(merchandise + financing),
        shipping_cost: quote.shipping,
        tax: 0,
        total,
        currency: 'MXN',
        total_charged: total,
        exchange_rate: null,
        payment_method: METHOD_LABEL[method],
        customer_notes: customer.notes || null,
        // Link a meses: lo cobra la página /pago/[id] (requiere source = payment_link)
        source: financed ? 'payment_link' : 'web',
        installments_plan: financed ? plan : null,
        base_amount: financed ? financed.base : null,
        payment_link_description: method === 'link' ? `Pedido del catálogo (${quote.totalPairs} pares)` : null,
        order_kind: 'broquel',
        discount_percent: quote.discountAmount > 0 ? quote.summary.discount : 0,
        discount_amount: round2(quote.discountAmount),
        custom_pack: quote.pack,
        total_pairs: quote.totalPairs,
        access_token: token,
        shipping_pending: quote.shippingPending,
        locale,
        // Columna de la 064: solo se escribe con exprés, que solo se ofrece con
        // la 064 corrida (el valor por omisión de la columna es 'estandar')
        ...(quote.shippingMethod === 'express' ? { shipping_method: 'express' } : {}),
        // Cotización de Envia (migración 074; solo existe en modo envia, que la requiere)
        ...(envia.kind === 'envia'
          ? {
              envia_carrier: envia.payload.c,
              envia_service: envia.payload.s,
              envia_quoted_cost: envia.payload.k,
              shipping_charged: envia.payload.p,
            }
          : {}),
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') continue;
      console.error('[Broquel order] Error al crear el pedido:', error);
      throw new BroquelOrderError('server_error', 'No se pudo crear el pedido.');
    }
    order = data as BroquelOrder;
  }
  if (!order) throw new BroquelOrderError('server_error', 'No se pudo crear el pedido.');

  const rows: Array<Record<string, unknown>> = lines.map((l) => ({ ...l, order_id: order.id }));
  if (financed) {
    rows.push({
      order_id: order.id,
      line_kind: 'financiamiento',
      product_id: null,
      product_name: `Costo de financiamiento a ${plan} meses`,
      product_slug: null,
      product_sku: null,
      product_image: null,
      model_code: null,
      package_pairs: null,
      quantity: 1,
      unit_price: financed.financing,
      unit_price_charged: financed.financing,
      size: null,
      material: null,
      subtotal: financed.financing,
    });
  }

  const { error: itemsError } = await admin.from('order_items').insert(rows);
  if (itemsError) {
    console.error('[Broquel order] Error al guardar las líneas:', itemsError);
    await admin.from('orders').delete().eq('id', order.id);
    throw new BroquelOrderError('server_error', 'No se pudo crear el pedido.');
  }

  // Link de pago: a meses, la página de plazo fijo; de contado, la página del pedido
  if (method === 'link') {
    const url = financed ? installmentsPageUrl(order) : orderPageUrl(order);
    const { error } = await admin
      .from('orders')
      .update({
        payment_link_url: url,
        payment_link_expires_at: financed
          ? new Date(Date.now() + INSTALLMENT_LINK_TTL_SECONDS * 1000).toISOString()
          : null,
      })
      .eq('id', order.id);
    if (error) {
      console.error('[Broquel order] Error al guardar el link:', error);
      await admin.from('orders').delete().eq('id', order.id);
      throw new BroquelOrderError('server_error', 'No se pudo crear el pedido.');
    }
  }

  const full = await getOrderWithItems(admin, order.id);
  if (!full) throw new BroquelOrderError('server_error', 'No se pudo leer el pedido.');
  return { order: full as BroquelOrder, quote };
}

/** Carga un pedido de broqueles verificando su token. */
export async function loadBroquelOrder(
  admin: SupabaseClient,
  orderId: string,
  token: string | null
): Promise<BroquelOrder | null> {
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return null;
  const order = (await getOrderWithItems(admin, orderId)) as BroquelOrder | null;
  if (!order || order.order_kind !== 'broquel' || order.deleted_at) return null;
  if (!tokenMatches(order, token)) return null;
  return order;
}

/** ¿Se puede pagar con tarjeta desde la página del pedido? */
export function isCardPayable(order: BroquelOrder): boolean {
  return (
    (order.payment_method === 'Tarjeta' || order.payment_method === 'Link de pago') &&
    !order.installments_plan &&
    order.payment_status !== 'Pagado' &&
    order.payment_status !== 'Reembolsado' &&
    order.status !== 'Cancelado' &&
    !order.deleted_at
  );
}

const REUSABLE: ReadonlyArray<Stripe.PaymentIntent.Status> = [
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
];

/**
 * Devuelve el PaymentIntent del pedido (solo tarjeta, de contado, en MXN),
 * creándolo si hace falta. El monto sale del pedido guardado, nunca del navegador.
 */
export async function ensureOrderPaymentIntent(
  stripe: Stripe,
  admin: SupabaseClient,
  order: BroquelOrder
): Promise<{ clientSecret: string | null; status: Stripe.PaymentIntent.Status | 'paid' }> {
  if (order.payment_status === 'Pagado') return { clientSecret: null, status: 'paid' };
  if (!isCardPayable(order)) {
    throw new BroquelOrderError('not_payable', 'Este pedido no se puede pagar con tarjeta.');
  }

  const amount = Math.round(Number(order.total_charged ?? order.total) * 100);
  if (!(amount > 0)) throw new BroquelOrderError('not_payable', 'El pedido no tiene monto.');

  if (order.stripe_payment_intent_id) {
    try {
      const pi = await stripe.paymentIntents.retrieve(order.stripe_payment_intent_id);
      if (pi.status === 'succeeded' || pi.status === 'processing') {
        return { clientSecret: pi.client_secret, status: pi.status };
      }
      if (REUSABLE.includes(pi.status) && pi.amount === amount && pi.currency === 'mxn') {
        return { clientSecret: pi.client_secret, status: pi.status };
      }
      if (pi.status !== 'canceled') {
        await stripe.paymentIntents.cancel(pi.id).catch(() => undefined);
      }
    } catch (error) {
      console.warn('[Broquel order] No se pudo leer el PaymentIntent anterior:', error);
    }
  }

  const locale = order.locale === 'en' ? 'en' : 'es';
  const pi = await stripe.paymentIntents.create(
    {
      amount, // centavos
      currency: 'mxn',
      // Solo tarjeta y de contado: los meses con intereses van por /pago/[id]
      payment_method_types: ['card'],
      receipt_email: order.customer_email,
      description: `Pedido ${order.order_number} · Oro Nacional`,
      metadata: {
        orderId: order.id,
        orderNumber: order.order_number,
        locale,
        kind: 'broquel',
      },
    },
    // Misma llave para peticiones simultáneas sobre el mismo estado del pedido
    { idempotencyKey: `broquel-${order.id}-${order.stripe_payment_intent_id ?? 'first'}` }
  );

  const { error } = await admin
    .from('orders')
    .update({ stripe_payment_intent_id: pi.id })
    .eq('id', order.id)
    .neq('payment_status', 'Pagado');
  if (error) console.error('[Broquel order] No se pudo guardar el PaymentIntent:', error);

  return { clientSecret: pi.client_secret, status: pi.status };
}

/**
 * Cancela un pedido con tarjeta que se quedó sin pagar (el cliente regresó a
 * cambiar su carrito o sus datos). No toca pedidos pagados o en proceso.
 */
export async function cancelAbandonedCardOrder(
  stripe: Stripe | null,
  admin: SupabaseClient,
  orderId: string,
  token: string
): Promise<void> {
  const order = await loadBroquelOrder(admin, orderId, token);
  if (
    !order ||
    order.payment_method !== 'Tarjeta' ||
    (order.payment_status !== 'Pendiente' && order.payment_status !== 'Fallido')
  ) {
    return;
  }
  if (order.stripe_payment_intent_id && stripe) {
    try {
      const pi = await stripe.paymentIntents.retrieve(order.stripe_payment_intent_id);
      if (pi.status === 'succeeded' || pi.status === 'processing') return;
      if (pi.status !== 'canceled') await stripe.paymentIntents.cancel(pi.id);
    } catch (error) {
      console.warn('[Broquel order] No se pudo cancelar el PaymentIntent:', error);
      return;
    }
  }
  await admin
    .from('orders')
    .update({ status: 'Cancelado', deleted_at: new Date().toISOString() })
    .eq('id', order.id)
    .in('payment_status', ['Pendiente', 'Fallido']);
}

/** Datos del pedido para la página de confirmación (dueño del token). */
export function toPublicOrder(order: BroquelOrder, bank: BankDetails | null) {
  const items = (order.items ?? []).map((i) => ({
    kind: i.line_kind ?? 'producto',
    code: i.model_code ?? null,
    name: i.product_name,
    pairs: i.package_pairs ?? null,
    quantity: i.quantity,
    unitPrice: Number(i.unit_price),
    subtotal: Number(i.subtotal),
    photo: i.product_image && i.product_image.startsWith('/') ? i.product_image : null,
  }));
  const months = order.installments_plan ?? null;
  const total = Number(order.total_charged ?? order.total);
  return {
    id: order.id,
    orderNumber: order.order_number,
    createdAt: order.created_at,
    method: order.payment_method,
    status: order.status,
    paymentStatus: order.payment_status,
    customer: {
      name: order.customer_name,
      email: order.customer_email,
      phone: order.customer_phone,
      address: order.shipping_address,
      city: order.shipping_city,
      state: order.shipping_state,
      zip: order.shipping_zip_code,
    },
    items,
    totalPairs: order.total_pairs ?? null,
    discountPercent: Number(order.discount_percent ?? 0),
    discountAmount: Number(order.discount_amount ?? 0),
    shipping: Number(order.shipping_cost ?? 0),
    shippingPending: !!order.shipping_pending,
    shippingMethod: (order.shipping_method === 'express' ? 'express' : 'estandar') as ShippingMethod,
    tracking: order.tracking_number
      ? {
          number: order.tracking_number,
          carrier: order.shipping_carrier || 'DHL',
          url: orderTrackingUrl(order),
        }
      : null,
    total,
    months,
    monthly: months ? round2(total / months) : null,
    // A meses se paga en /pago/[id]; de contado, aquí mismo
    installmentsUrl: months ? installmentsPagePath(order) : null,
    cardPayable: isCardPayable(order),
    bank: order.payment_method === 'Transferencia' ? bank : null,
  };
}

export type PublicOrder = ReturnType<typeof toPublicOrder>;
