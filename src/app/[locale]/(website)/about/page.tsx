import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { AboutView } from "@/components/about/about-view";
import { getBroquelCatalog } from "@/lib/broquel-catalog/server";
import { getSectionSlots } from "@/lib/site-content/server";

// Los conteos de modelos y familias se recalculan cada minuto como máximo (igual que el catálogo)
export const revalidate = 60;

/** Respaldo del diseño si el catálogo no responde. */
const FALLBACK_MODELS = 85;
const FALLBACK_FAMILIES = 14;

/** Nosotros del rediseño 2026 (Nosotros.dc.html). */
const AboutPage = async () => {
  const [catalog, sections] = await Promise.all([getBroquelCatalog(), getSectionSlots("about")]);
  const withModels = catalog.families.filter((f) => f.disponibles.length > 0);
  const models = withModels.reduce((n, f) => n + f.disponibles.length, 0);

  return (
    <>
      <Navbar />
      <AboutView
        models={models || FALLBACK_MODELS}
        families={withModels.length || FALLBACK_FAMILIES}
        sections={sections}
      />
      <Footer />
    </>
  );
};

export default AboutPage;
