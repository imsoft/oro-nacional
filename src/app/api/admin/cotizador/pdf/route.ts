import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { parseCheckoutCart } from "@/lib/broquel-catalog/order";
import { BroquelOrderError } from "@/lib/orders/broquel";
import { adminQuoteForPdf } from "@/lib/orders/admin-quote";
import { buildBroquelOrderPdf } from "@/lib/orders/broquel-pdf";
import { getCachedSiteContact } from "@/lib/site-contact-cache";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** PDF de la cotización del panel. Recalcula precios y envío; no guarda nada. */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const body = await request.json().catch(() => null);
  const parsed = parseCheckoutCart(body?.cart);
  const zip = text(body?.zip, 10);
  const expectedTotal = Number(body?.expectedTotal);
  if (!parsed.ok || (zip && !/^\d{5}$/.test(zip)) || !(expectedTotal > 0)) {
    return NextResponse.json({ error: "La cotización no es válida." }, { status: 400 });
  }
  const locale: "es" | "en" = body?.locale === "en" ? "en" : "es";
  try {
    const { order, insurance } = await adminQuoteForPdf(guard.admin, {
      cart: parsed.cart,
      zip: zip || null,
      place: text(body?.place, 120) || null,
      carrier: text(body?.carrier, 40) || null,
      method: body?.method === "express" ? "express" : "estandar",
      token: text(body?.token, 1200) || null,
      expectedTotal,
      customerName: text(body?.customerName, 80),
      locale,
    });
    const bytes = await buildBroquelOrderPdf(order, null, null, await getCachedSiteContact(), { quote: true, insurance });
    const name = locale === "en" ? "Quote_Oro_Nacional.pdf" : "Cotizacion_Oro_Nacional.pdf";
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof BroquelOrderError) {
      return NextResponse.json({ error: error.message }, { status: error.code === "prices_unavailable" ? 503 : 409 });
    }
    console.error("[admin/cotizador/pdf]", error);
    return NextResponse.json({ error: "No se pudo generar el PDF" }, { status: 500 });
  }
}
