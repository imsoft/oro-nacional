import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { DISCOUNT_TIERS_TAG } from "@/lib/broquel-catalog/discount-tiers-cache";
import { SITE_CONTACT_TAG } from "@/lib/site-contact-cache";
import { guardAdmin, revalidateLocalized, revalidateCatalogPdfs, CATALOG_PATHS, LEGAL_PATHS } from "@/lib/admin/server";

export const dynamic = "force-dynamic";

const TARGETS: Record<string, string[]> = {
  legal: LEGAL_PATHS,
  catalog: CATALOG_PATHS,
  // Solo los PDF del catálogo (botón «Regenerar PDFs» del panel)
  pdfs: [],
  // Teléfono, correo, dirección, redes y horario (pie de todas las páginas)
  contact: [],
};

/**
 * Regenera páginas públicas después de un cambio hecho desde el panel con el
 * cliente del navegador (p. ej. Ajustes de la tienda). Solo administradores.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const target = typeof body?.target === "string" ? body.target : "";
  const paths = TARGETS[target];
  if (!paths) return NextResponse.json({ error: "Destino no válido" }, { status: 400 });

  revalidateLocalized(paths);
  // Los PDF del catálogo también llevan teléfono, correo y dirección
  if (target === "catalog" || target === "pdfs" || target === "contact") revalidateCatalogPdfs();
  if (target === "catalog") {
    // La escala de descuento se cita en textos de todo el sitio (barra de avisos, FAQ…)
    revalidateTag(DISCOUNT_TIERS_TAG, { expire: 0 });
    revalidatePath("/[locale]", "layout");
  }
  if (target === "contact") {
    revalidateTag(SITE_CONTACT_TAG, { expire: 0 });
    revalidatePath("/[locale]", "layout");
  }
  return NextResponse.json({ success: true });
}
