import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { HomeView } from "@/components/home/home-view";
import { getBroquelCatalog } from "@/lib/broquel-catalog/server";
import { getSectionSlots } from "@/lib/site-content/server";
import { JsonLd, getOrganizationSchema, getWebsiteSchema, getLocalBusinessSchema } from "@/components/seo/json-ld";
import type { Metadata } from "next";
import { buildAlternates } from "@/lib/seo";
import { getCachedSiteContact } from "@/lib/site-contact-cache";

// Precios de paquetes, escala y galería: se recalculan cada minuto como máximo (igual que el catálogo)
export const revalidate = 60;

// Canonical + hreflang del inicio (antes se definían en [locale]/layout.tsx y
// los heredaban todas las rutas hijas).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return { alternates: buildAlternates("", locale) };
}

/** Inicio del rediseño 2026 (Main.dc.html). */
const Home = async ({ params }: { params: Promise<{ locale: string }> }) => {
  const { locale } = await params;
  const schemaLocale = locale === "en" ? "en" : "es";
  const [catalog, sections, contact] = await Promise.all([getBroquelCatalog(), getSectionSlots("home"), getCachedSiteContact()]);

  return (
    <>
      {/* SEO - Structured Data */}
      <JsonLd data={getOrganizationSchema(schemaLocale, contact)} />
      <JsonLd data={getWebsiteSchema(schemaLocale)} />
      <JsonLd data={getLocalBusinessSchema(schemaLocale, contact)} />

      <Navbar />
      <HomeView catalog={catalog} sections={sections} />
      <Footer />
    </>
  );
};

export default Home;
