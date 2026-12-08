import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { loadBudgetContext, priceBudgetOption, validateContents } from "@/lib/broquel-catalog/budget-server";
import { buildBudgetQuotePdf, type PdfLocale } from "@/lib/broquel-catalog/catalog-pdf";
import { catalogPdfData } from "@/lib/broquel-catalog/pdf-data";

export const dynamic = "force-dynamic";

/**
 * PDF de la cotización «3 opciones por presupuesto».
 * Recibe { pairs, budget, locale, options: [{ title, contents }] } y vuelve a
 * calcular cada total con los precios del día. Solo administradores.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const pairs = Number(body?.pairs);
  const budget = Math.round(Number(body?.budget));
  const locale: PdfLocale = body?.locale === "en" ? "en" : "es";
  const rawOptions: unknown[] = Array.isArray(body?.options) ? body.options.slice(0, 3) : [];
  if (!Number.isFinite(budget) || budget <= 0 || rawOptions.length === 0) {
    return NextResponse.json({ error: "Faltan las opciones o el presupuesto" }, { status: 400 });
  }

  const ctx = await loadBudgetContext(guard.admin);
  const pkg = ctx.catalog.packages.find((p) => p.pairs === pairs);
  if (!pkg) return NextResponse.json({ error: "Paquete no válido" }, { status: 400 });

  const options = [];
  for (const raw of rawOptions) {
    const o = raw as { title?: unknown; contents?: unknown };
    const contents = validateContents(ctx, pkg, o?.contents);
    if (!contents) {
      return NextResponse.json(
        { error: "Una opción trae modelos que ya no están disponibles. Vuelve a generar las opciones." },
        { status: 409 }
      );
    }
    const title = typeof o.title === "string" ? o.title.slice(0, 120) : "";
    options.push(priceBudgetOption(ctx, pkg, title, contents));
  }

  try {
    const data = await catalogPdfData(ctx.catalog);
    const bytes = await buildBudgetQuotePdf(data, locale, { pairs: pkg.pairs, budget, discount: pkg.discount, options });
    const name = locale === "en" ? `Quote_package_${pkg.pairs}_pairs_Oro_Nacional.pdf` : `Cotizacion_paquete_${pkg.pairs}_pares_Oro_Nacional.pdf`;
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[admin/catalog/opciones/pdf] No se pudo generar:", error);
    return NextResponse.json({ error: "No se pudo generar el PDF" }, { status: 500 });
  }
}
