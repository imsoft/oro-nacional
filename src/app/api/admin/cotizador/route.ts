import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { getBroquelCatalog } from "@/lib/broquel-catalog/server";
import { parseCheckoutCart, toCheckoutCatalog } from "@/lib/broquel-catalog/order";
import { BroquelOrderError } from "@/lib/orders/broquel";
import { buildAdminQuote } from "@/lib/orders/admin-quote";
import { getShippingConfig } from "@/lib/shipping/server";
import { insuresShipments } from "@/lib/shipping/settings";
import type { AdminQuoteCatalog } from "@/lib/orders/admin-quote-types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Modelos y paquetes a la venta con el precio de hoy. Solo administradores. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const [catalog, { config }] = await Promise.all([getBroquelCatalog(), getShippingConfig(guard.admin)]);
  return NextResponse.json({
    pricesAvailable: catalog.pricesAvailable,
    catalog: toCheckoutCatalog(catalog),
    contents: Object.fromEntries(catalog.packages.map((p) => [p.pairs, p.contents])),
    storeInsures: insuresShipments(config),
  } satisfies AdminQuoteCatalog);
}

/**
 * Cotiza un carrito con envío. Body: { cart: { qty, pkgs, pack }, zip?, insure? }.
 * No crea pedidos ni guías: a Envia solo se le consultan tarifas.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const body = await request.json().catch(() => null);
  const parsed = parseCheckoutCart(body?.cart);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error === "empty" ? "Agrega al menos un producto." : "La cotización no es válida." }, { status: 400 });
  }
  const zip = typeof body?.zip === "string" ? body.zip.trim() : "";
  if (zip && !/^\d{5}$/.test(zip)) {
    return NextResponse.json({ error: "El código postal tiene 5 dígitos." }, { status: 400 });
  }
  try {
    return NextResponse.json(await buildAdminQuote(guard.admin, { cart: parsed.cart, zip: zip || null, insure: typeof body?.insure === "boolean" ? body.insure : undefined }));
  } catch (error) {
    if (error instanceof BroquelOrderError) return NextResponse.json({ error: error.message }, { status: 503 });
    console.error("[admin/cotizador] cotizar:", error);
    return NextResponse.json({ error: "No se pudo calcular la cotización" }, { status: 500 });
  }
}
