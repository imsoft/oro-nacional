import { getTranslations } from "next-intl/server";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { BroquelCatalogView } from "@/components/broquel-catalog/broquel-catalog-view";
import { JsonLd, getBreadcrumbSchema } from "@/components/seo/json-ld";
import { getBroquelCatalog } from "@/lib/broquel-catalog/server";
import type { BroquelCatalog } from "@/lib/broquel-catalog/types";
import { SITE_URL, localizedUrl, toSiteLocale } from "@/lib/seo";

// Los precios salen de la cotización del oro y los costos de cada modelo:
// se recalculan cada minuto como máximo.
export const revalidate = 60;

/**
 * Datos estructurados del catálogo: página de colección con la lista de
 * modelos disponibles (nombre, clave, foto y precio por par en MXN).
 */
function catalogSchema(catalog: BroquelCatalog, locale: "es" | "en", title: string, description: string) {
  const url = localizedUrl("/catalog", locale);
  const models = catalog.families.flatMap((f) => f.disponibles);
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: title,
    description,
    url,
    inLanguage: locale === "en" ? "en-US" : "es-MX",
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: models.length,
      itemListElement: models.map((m, i) => ({
        "@type": "ListItem",
        position: i + 1,
        item: {
          "@type": "Product",
          name: `${locale === "en" ? m.nameEn || m.name : m.name} (${m.code})`,
          sku: m.code,
          category: locale === "en" ? "Stud earrings" : "Broqueles",
          material: locale === "en" ? "10K gold" : "Oro 10K",
          brand: { "@type": "Brand", name: "Oro Nacional" },
          ...(m.photoFull || m.photo ? { image: `${SITE_URL}${m.photoFull || m.photo}` } : {}),
          url: `${url}#${encodeURIComponent(m.code)}`,
          ...(m.pricePerPair != null
            ? {
                offers: {
                  "@type": "Offer",
                  price: m.pricePerPair,
                  priceCurrency: "MXN",
                  availability: "https://schema.org/InStock",
                  url: `${url}#${encodeURIComponent(m.code)}`,
                  seller: { "@type": "Organization", name: "Oro Nacional" },
                },
              }
            : {}),
        },
      })),
    },
  };
}

/** Catálogo de broqueles del rediseño 2026 (Catalogo.dc.html). */
export default async function CatalogPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = toSiteLocale((await params).locale);
  const [catalog, t, tNav] = await Promise.all([
    getBroquelCatalog(),
    getTranslations({ locale, namespace: "bcat.meta" }),
    getTranslations({ locale, namespace: "site.nav" }),
  ]);
  return (
    <>
      <JsonLd data={catalogSchema(catalog, locale, t("title"), t("description"))} />
      <JsonLd
        data={getBreadcrumbSchema([
          { name: tNav("home"), url: localizedUrl("/", locale) },
          { name: tNav("catalog"), url: localizedUrl("/catalog", locale) },
        ])}
      />
      <Navbar />
      <BroquelCatalogView catalog={catalog} />
      <Footer />
    </>
  );
}
