import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseCheckoutCart } from "@/lib/broquel-catalog/order";
import { BroquelOrderError, quoteBroquelCart } from "@/lib/orders/broquel";
import { quoteCheckoutShipping } from "@/lib/shipping/server";
import { getClientIp, rateLimit, retryAfterHeaders } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

// Cotización de envío del checkout con Envia (modo envia, migración 074).
// El navegador manda solo el CP y el carrito (cantidades); el servidor calcula
// la mercancía y el peso, cotiza con Envia y devuelve Estándar y Exprés con un
// quoteToken firmado. /api/pedidos solo acepta el precio de ese token.
// Cada cotización hace hasta una llamada a Envia por paquetería: límite por IP.
const LIMIT_IP = { limit: 20, windowSec: 10 * 60 };
const LIMIT_IP_DAY = { limit: 150, windowSec: 24 * 60 * 60 };

export async function POST(request: NextRequest) {
  const ip = getClientIp(request.headers);
  const limited = await rateLimit([
    { key: `shipquote:ip:${ip}`, ...LIMIT_IP },
    { key: `shipquote:ipday:${ip}`, ...LIMIT_IP_DAY },
  ]);
  if (!limited.ok) {
    return NextResponse.json(
      { error: "Hiciste demasiados intentos seguidos. Espera unos minutos e inténtalo de nuevo.", code: "rate_limited" },
      { status: 429, headers: retryAfterHeaders(limited) }
    );
  }

  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ mode: "fijo" });

  const body = await request.json().catch(() => null);
  const zip = typeof body?.zip === "string" ? body.zip.replace(/\D/g, "") : "";
  if (!/^\d{5}$/.test(zip)) {
    return NextResponse.json({ error: "El código postal tiene 5 dígitos.", code: "invalid_zip" }, { status: 400 });
  }
  const parsed = parseCheckoutCart(body?.cart);
  if (!parsed.ok) {
    return NextResponse.json({ error: "El carrito no es válido.", code: parsed.error }, { status: 400 });
  }
  const locale: "es" | "en" = body?.locale === "en" ? "en" : "es";

  try {
    const { quote, shipping } = await quoteBroquelCart(admin, parsed.cart, locale);
    if (quote.summary.empty || !(quote.merchandise > 0)) {
      return NextResponse.json({ error: "Tu carrito está vacío.", code: "empty" }, { status: 400 });
    }
    const result = await quoteCheckoutShipping(admin, {
      zip,
      merchandise: quote.merchandise,
      pieces: quote.totalPairs,
      freeShippingFrom: shipping.freeShippingFrom,
    });
    if (result.mode === "fijo") return NextResponse.json({ mode: "fijo" });
    if (!result.ok) {
      if (result.reason === "zip") {
        return NextResponse.json(
          { mode: "envia", ok: false, code: "unknown_zip", error: "No encontramos ese código postal." },
          { status: 400 }
        );
      }
      // Envia no respondió o no hay tarifas: el navegador usa la tarifa fija
      return NextResponse.json({ mode: "envia", ok: false, code: "fallback" });
    }
    return NextResponse.json(
      {
        mode: "envia",
        ok: true,
        zip,
        state: result.zip.stateName,
        city: result.zip.city,
        options: result.options.map((o) => ({
          method: o.method,
          price: o.price,
          free: o.free,
          carrier: o.carrierName,
          days: o.days,
          estimate: o.deliveryEstimate,
          token: o.token,
        })),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof BroquelOrderError && error.code === "prices_unavailable") {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 503 });
    }
    console.error("[Envíos] Cotización del checkout:", error);
    return NextResponse.json({ mode: "envia", ok: false, code: "fallback" });
  }
}
