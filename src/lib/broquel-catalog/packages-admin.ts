// Escritura de los paquetes listos desde el panel (broquel_packages, migraciones
// 064 y 067). SOLO servidor: lo usan /api/admin/packages y su ruta de fotos,
// que ya verificaron el rol con guardAdmin y usan el service role.
import { revalidatePath, revalidateTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CATALOG_PATHS, revalidateCatalogPdfs, revalidateLocalized } from "@/lib/admin/server";
import { readBroquelPackages } from "./server";
import { designPackage, isDesignContents, packagePdfFileName, type StorePackage } from "./packages";
import { PACKAGE_SIZES_TAG } from "./package-sizes-cache";

if (typeof window !== "undefined") {
  throw new Error("broquel-catalog/packages-admin solo puede usarse en el servidor");
}

export const MISSING_064 = "Falta correr la migración 064 en Supabase para editar los paquetes.";

/**
 * Fila de broquel_packages para un paquete. Los del diseño conservan su
 * precio base solo con su contenido y su descuento; los demás calculan el
 * precio con sus modelos (base_price NULL).
 */
export function packageRow(pkg: Omit<StorePackage, "models" | "basePrice">) {
  const def = designPackage(pkg.pairs);
  const designPrice = !!def && isDesignContents(pkg.pairs, pkg.contents) && pkg.discount === def.discount;
  return {
    pairs: pkg.pairs,
    list_label: pkg.list,
    discount: pkg.discount,
    base_price: designPrice && def ? def.basePrice : null,
    contents: pkg.contents,
    with_box: pkg.withBox,
    active: pkg.active,
    photo_path: pkg.photo || null,
    pdf_path: pkg.pdf || def?.pdf || null,
    pdf_file_name: pkg.pdfFileName || def?.pdfFileName || packagePdfFileName(pkg.pairs),
    sort_order: pkg.pairs,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Lee los paquetes y, si la tabla existe pero está vacía, guarda primero los 5
 * del diseño: así crear, editar o borrar uno no hace desaparecer a los demás
 * (con la tabla vacía la tienda usa los del diseño).
 */
export async function readStoredPackages(
  admin: SupabaseClient
): Promise<{ ok: true; packages: StorePackage[] } | { ok: false; status: number; error: string }> {
  const pk = await readBroquelPackages(admin);
  if (!pk.hasTable) return { ok: false, status: 409, error: MISSING_064 };
  if (pk.stored) return { ok: true, packages: pk.packages };
  const { error } = await admin
    .from("broquel_packages")
    .upsert(pk.packages.map(packageRow), { onConflict: "pairs", ignoreDuplicates: true });
  if (error) {
    console.error("[admin/packages] guardar los del diseño:", error);
    return { ok: false, status: 500, error: "No se pudieron preparar los paquetes" };
  }
  const next = await readBroquelPackages(admin);
  return { ok: true, packages: next.packages };
}

/**
 * Regenera lo que muestra los paquetes: catálogo, inicio y PDF (también los de
 * los tamaños tocados). Con `sizesChanged` (crear, borrar, quitar de la tienda
 * o volver a ella) también los textos que citan los tamaños ([[paquetes]]),
 * que salen en varias páginas.
 */
export function revalidatePackages(sizes: readonly number[], sizesChanged = false) {
  revalidateLocalized(CATALOG_PATHS);
  revalidateCatalogPdfs(sizes);
  if (sizesChanged) {
    revalidateTag(PACKAGE_SIZES_TAG, { expire: 0 });
    revalidatePath("/[locale]", "layout");
  }
}
