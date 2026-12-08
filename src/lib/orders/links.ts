// Enlaces públicos de un pedido de broqueles (confirmación y PDF).
// Sin dependencias para que los usen los correos sin ciclos de importación.

const siteUrl = (): string =>
  (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.oronacional.com').replace(/\/+$/, '');

interface OrderRef {
  id: string;
  access_token?: string | null;
  locale?: string | null;
}

/** Página del pedido (confirmación); también es el link de pago de contado. */
export function orderPageUrl(order: OrderRef): string {
  const prefix = order.locale === 'en' ? '/en' : '';
  return `${siteUrl()}${prefix}/checkout/pedido/${order.id}?t=${encodeURIComponent(order.access_token ?? '')}`;
}

/** PDF del pedido. */
export function orderPdfUrl(order: OrderRef): string {
  return `${siteUrl()}/api/pedidos/${order.id}/pdf?t=${encodeURIComponent(order.access_token ?? '')}`;
}

/** Ruta relativa de la página de pago a meses (con el token del pedido). */
export function installmentsPagePath(order: OrderRef): string {
  return order.access_token
    ? `/pago/${order.id}?t=${encodeURIComponent(order.access_token)}`
    : `/pago/${order.id}`;
}

/** Página de pago a meses con plazo fijo (con el token del pedido). */
export function installmentsPageUrl(order: OrderRef): string {
  return `${siteUrl()}${installmentsPagePath(order)}`;
}
