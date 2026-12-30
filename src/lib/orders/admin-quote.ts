// Cotizador del panel (/admin/cotizador) — SOLO servidor.
// Calcula una cotización completa (mercancía + envío) con las MISMAS funciones
// que cobran en la tienda (quoteBroquelCart y quoteCheckoutShipping), sin crear
// pedido ni guía: solo consulta tarifas.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CartInput } from "@/lib/broquel-catalog/cart";
import {
  buildOrderLines,
  expressAvailable,
  isShippingPending,
  shippingCost,
  withShippingPrice,
  type OrderQuote,
  type ShippingMethod,
  type ShippingSettings,
} from "@/lib/broquel-catalog/order";
import { BroquelOrderError, quoteBroquelCart, type BroquelOrder } from "@/lib/orders/broquel";
import { quoteCheckoutShipping, resolveCheckoutShipping } from "@/lib/shipping/server";
import { zoneForZip } from "@/lib/shipping/settings";
import type { EnviaClientOptions } from "@/lib/shipping/envia";
import type { AdminQuoteResult, AdminQuoteShipping, AdminQuoteShippingOption } from "@/lib/orders/admin-quote-types";

if (typeof window !== "undefined") {
  throw new Error("orders/admin-quote solo puede usarse en el servidor");
}

/** Opciones con la tarifa fija de Configuración › Envío. */
function fixedOptions(merchandise: number, settings: ShippingSettings): AdminQuoteShippingOption[] {
  const option = (method: ShippingMethod): AdminQuoteShippingOption => {
    const price = shippingCost(merchandise, settings, method);
    const pending = isShippingPending(merchandise, settings, method);
    return {
      method,
      price,
      pending,
      free: !pending && price === 0,
      cost: null,
      insurance: 0,
      carrier: null,
      estimate: settings.deliveryTime && method === "estandar" ? `${settings.deliveryTime} días hábiles` : null,
      token: null,
    };
  };
  return [option("estandar"), ...(expressAvailable(settings) ? [option("express")] : [])];
}

/** «Monterrey, Nuevo León»; una sola vez si ciudad y estado se llaman igual (CDMX). */
function placeName(city: string, state: string): string | null {
  const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  return (plain(city) === plain(state) ? [city] : [city, state]).filter(Boolean).join(", ") || null;
}

/**
 * Cotiza el carrito y, si hay C. P., sus envíos. Si Envia no responde se
 * devuelve la tarifa fija (es lo que cobraría la tienda) con source "respaldo".
 */
export async function buildAdminQuote(
  admin: SupabaseClient,
  params: { cart: CartInput; zip: string | null; insure?: boolean },
  opts: EnviaClientOptions = {}
): Promise<AdminQuoteResult> {
  const { quote, shipping: settings } = await quoteBroquelCart(admin, params.cart, "es", "estandar", params.zip);
  let shipping: AdminQuoteShipping | null = null;
  if (params.zip && quote.merchandise > 0 && settings.zones) {
    const zone = zoneForZip(settings.zones, params.zip);
    shipping = zone
      ? { source: "zonas", zip: params.zip, place: zone.stateName, options: fixedOptions(quote.merchandise, settings) }
      : { source: "cp_desconocido", zip: params.zip, place: null, options: [] };
  } else if (params.zip && quote.merchandise > 0) {
    const result = await quoteCheckoutShipping(
      admin,
      {
        zip: params.zip,
        merchandise: quote.merchandise,
        pieces: quote.totalPairs,
        freeShippingFrom: settings.freeShippingFrom,
        insure: params.insure,
      },
      opts
    );
    if (result.mode === "envia" && result.ok) {
      shipping = {
        source: "envia",
        zip: params.zip,
        place: placeName(result.zip.city, result.zip.stateName),
        options: result.options.map((o) => ({
          method: o.method,
          price: o.price,
          pending: false,
          free: o.free,
          cost: o.cost,
          insurance: o.insurance,
          carrier: o.carrierName,
          estimate: o.deliveryEstimate ?? (o.days ? `${o.days} ${o.days === 1 ? "día" : "días"}` : null),
          token: o.token,
        })),
      };
    } else if (result.mode === "envia" && !result.ok && result.reason === "zip") {
      shipping = { source: "cp_desconocido", zip: params.zip, place: null, options: [] };
    } else {
      shipping = {
        source: result.mode === "fijo" ? "fijo" : "respaldo",
        zip: params.zip,
        place: null,
        options: fixedOptions(quote.merchandise, settings),
      };
    }
  }
  return {
    merchandise: quote.merchandise,
    totalPairs: quote.totalPairs,
    unavailable: quote.unavailable,
    shipping,
  };
}

/**
 * Datos para el PDF: vuelve a calcular todo. El envío de Envia sale solo del
 * token firmado; si algo cambió desde la pantalla (precio del oro, tarifa o
 * vigencia del token) lanza BroquelOrderError para volver a cotizar.
 */
export async function adminQuoteForPdf(
  admin: SupabaseClient,
  params: {
    cart: CartInput;
    zip: string | null;
    place: string | null;
    carrier: string | null;
    method: ShippingMethod;
    token: string | null;
    expectedTotal: number;
    customerName: string;
    locale: "es" | "en";
  }
): Promise<{ order: BroquelOrder; quote: OrderQuote; insurance: number }> {
  const base = await quoteBroquelCart(admin, params.cart, params.locale, params.method, params.zip);
  let quote = base.quote;
  let insurance = 0;
  if (quote.unavailable.length > 0 || quote.summary.empty) {
    throw new BroquelOrderError("unavailable", "Algunos modelos o paquetes ya no están disponibles. Revisa la cotización.");
  }
  if (!params.zip) {
    // Sin C. P. no hay envío: el PDF lo muestra «por confirmar»
    quote = { ...withShippingPrice(quote, 0, "estandar"), shippingPending: true };
  } else if (params.token) {
    const resolved = await resolveCheckoutShipping(admin, {
      token: params.token,
      zip: params.zip,
      method: params.method,
      pieces: quote.totalPairs,
      merchandise: quote.merchandise,
    });
    if (resolved.kind !== "envia") {
      throw new BroquelOrderError("shipping_changed", "La tarifa de envío ya venció. Se volvió a cotizar: revisa el total.");
    }
    quote = withShippingPrice(quote, resolved.payload.p, resolved.payload.m);
    insurance = resolved.payload.i ?? 0;
  }
  if (Math.abs(quote.total - params.expectedTotal) > 0.5) {
    throw new BroquelOrderError("price_changed", "Los precios se actualizaron. Se volvió a cotizar: revisa el total.");
  }

  const items = buildOrderLines(quote, base.ctx, quote.pack).map((l) =>
    params.locale === "en" && l.line_kind === "modelo" && l.model_code
      ? { ...l, product_name: `${l.model_code} · ${base.ctx.modelData.get(l.model_code)?.name ?? l.model_code}` }
      : l
  );
  // Mismo formato que un pedido para reutilizar su PDF; no se guarda en la base
  const order = {
    order_number: "",
    created_at: new Date().toISOString(),
    customer_name: params.customerName,
    customer_email: "",
    customer_phone: "",
    shipping_address: params.place ?? "",
    shipping_zip_code: params.zip ?? "",
    shipping_carrier: params.token ? params.carrier : null,
    shipping_method: quote.shippingMethod,
    shipping_cost: quote.shipping,
    shipping_pending: quote.shippingPending,
    total: quote.total,
    total_pairs: quote.totalPairs,
    discount_percent: quote.discountAmount > 0 ? quote.summary.discount : 0,
    payment_status: "Pendiente",
    locale: params.locale,
    items,
  } as unknown as BroquelOrder;
  return { order, quote, insurance };
}
