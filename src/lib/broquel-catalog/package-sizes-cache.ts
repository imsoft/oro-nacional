// Tamaños de los paquetes de la tienda con caché, para los textos que los citan
// ([[paquetes]] y [[paquetes-o]], discount-text.ts). SOLO servidor.
// Se invalida con PACKAGE_SIZES_TAG al crear, borrar o quitar de la tienda un
// paquete (/api/admin/packages).
import { unstable_cache } from "next/cache";
import { getBroquelPackages } from "./server";
import { DESIGN_PACKAGE_SIZES_TEXT, type PackageSizesText } from "./discount-text";

export const PACKAGE_SIZES_TAG = "store-packages";

export const getCachedPackageSizes = unstable_cache(
  async (): Promise<PackageSizesText> => {
    try {
      const packages = await getBroquelPackages();
      return {
        sale: packages.filter((p) => p.active).map((p) => p.pairs),
        custom: packages.map((p) => p.pairs),
      };
    } catch {
      return DESIGN_PACKAGE_SIZES_TEXT;
    }
  },
  ["store-package-sizes-v1"],
  { tags: [PACKAGE_SIZES_TAG], revalidate: 600 }
);
