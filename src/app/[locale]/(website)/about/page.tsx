import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { AboutView } from "@/components/about/about-view";
import { getBroquelCatalog } from "@/lib/broquel-catalog/server";
import { getSectionSlots } from "@/lib/site-content/server";
import { getSiteReferences } from "@/lib/site-content/media-server";

// Los conteos de modelos y familias se recalculan cada minuto como máximo (igual que el catálogo)
export const revalidate = 60;

/** Respaldo del diseño si el catálogo no responde. */
const FALLBACK_MODELS = 85;
const FALLBACK_FAMILIES = 14;

/** Nosotros del rediseño 2026 (Nosotros.dc.html). */
const AboutPage = async ({ params }: { params: Promise<{ locale: string }> }) => {
  const { locale } = await params;
  const [catalog, sections, references] = await Promise.all([
    getBroquelCatalog(),
    getSectionSlots("about"),
    // Contenido → Referencias (migración 065); null = las del diseño
    getSiteReferences(locale),
  ]);
  const withModels = catalog.families.filter((f) => f.disponibles.length > 0);
  const models = withModels.reduce((n, f) => n + f.disponibles.length, 0);

  return (
    <>
      <Navbar />
      <AboutView
        models={models || FALLBACK_MODELS}
        families={withModels.length || FALLBACK_FAMILIES}
        sections={sections}
        references={references}
      />
      <Footer />
    </>
  );
};

export default AboutPage;
