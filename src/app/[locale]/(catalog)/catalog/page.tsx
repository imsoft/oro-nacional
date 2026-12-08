import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { BroquelCatalogView } from "@/components/broquel-catalog/broquel-catalog-view";
import { getBroquelCatalog } from "@/lib/broquel-catalog/server";

// Los precios salen de la cotización del oro y los costos de cada modelo:
// se recalculan cada minuto como máximo.
export const revalidate = 60;

/** Catálogo de broqueles del rediseño 2026 (Catalogo.dc.html). */
export default async function CatalogPage() {
  const catalog = await getBroquelCatalog();
  return (
    <>
      <Navbar />
      <BroquelCatalogView catalog={catalog} />
      <Footer />
    </>
  );
}
