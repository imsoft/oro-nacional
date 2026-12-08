// Datos de los PDF del catálogo: getBroquelCatalog (modelos, fotos y precios
// del día) más la ficha de los modelos ocultos que vienen en algún paquete.
// SOLO servidor.
import { createAdminClient } from "@/lib/supabase/admin";
import { getBroquelCatalog } from "./server";
import type { CatalogPdfData, PdfModel } from "./catalog-pdf";
import type { BroquelCatalog } from "./types";
import { getCachedSiteContact } from "@/lib/site-contact-cache";

if (typeof window !== "undefined") {
  throw new Error("broquel-catalog/pdf-data solo puede usarse en el servidor");
}

interface HiddenRow {
  code: string;
  name_es: string;
  name_en: string | null;
  family_key: string;
  measure_label: string | null;
  photo_path: string | null;
}

/** Arma los datos de los PDF a partir de un catálogo ya leído. */
export async function catalogPdfData(catalog: BroquelCatalog): Promise<CatalogPdfData> {
  const models = new Map<string, PdfModel>();
  const families = new Map<string, { name: string; nameEn: string | null; sort: number }>();
  for (const f of catalog.families) {
    families.set(f.key, { name: f.name, nameEn: f.nameEn, sort: f.sortDisponibles });
    for (const m of [...f.disponibles, ...f.proximos]) {
      models.set(m.code, {
        code: m.code,
        name: m.name,
        nameEn: m.nameEn,
        family: m.family,
        measureLabel: m.measureLabel,
        photo: m.photo,
        pricePerPair: m.pricePerPair,
      });
    }
  }

  // Los paquetes pueden traer modelos ocultos (no salen en getBroquelCatalog):
  // su ficha se lee con el service role. Sin él quedan con su clave y la foto del diseño.
  const missing = Array.from(
    new Set(catalog.packages.flatMap((p) => Object.keys(p.contents)).filter((code) => !models.has(code)))
  );
  const admin = missing.length ? createAdminClient() : null;
  if (admin) {
    const [rowsRes, famRes] = await Promise.all([
      admin
        .from("broquel_catalog")
        .select("code, name_es, name_en, family_key, measure_label, photo_path")
        .in("code", missing),
      admin.from("broquel_families").select("key, name_es, name_en, sort_disponibles"),
    ]);
    if (rowsRes.error) console.error("[catalog-pdf] modelos ocultos:", rowsRes.error);
    for (const r of (rowsRes.data ?? []) as HiddenRow[]) {
      models.set(r.code, {
        code: r.code,
        name: r.name_es,
        nameEn: r.name_en,
        family: r.family_key,
        measureLabel: r.measure_label,
        photo: r.photo_path,
        pricePerPair: null,
      });
    }
    for (const f of (famRes.data ?? []) as { key: string; name_es: string; name_en: string | null; sort_disponibles: number }[]) {
      if (!families.has(f.key)) families.set(f.key, { name: f.name_es, nameEn: f.name_en, sort: f.sort_disponibles });
    }
  }

  return { catalog, models, families, date: new Date(), contact: await getCachedSiteContact() };
}

/** Catálogo del día listo para los PDF. */
export async function loadCatalogPdfData(): Promise<CatalogPdfData> {
  return catalogPdfData(await getBroquelCatalog());
}
