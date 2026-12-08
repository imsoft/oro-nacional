import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { LegalView } from "@/components/legal/legal-view";
import { buildPageMetadata, toSiteLocale } from "@/lib/seo";

// Razón social, RFC y domicilio vienen de Configuración: se regeneran al guardar
// (/api/admin/revalidate) y, por si acaso, cada hora.
export const revalidate = 3600;

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "legalPage.meta" });
  return buildPageMetadata({
    path: "/privacy",
    locale,
    title: t("privacyTitle"),
    description: t("privacyDescription"),
  });
}

/** Política de privacidad (Legal.dc.html, con la sección de privacidad primero). */
const PrivacyPage = async ({ params }: { params: Params }) => {
  const locale = toSiteLocale((await params).locale);

  return (
    <>
      <Navbar />
      <LegalView locale={locale} focus="privacy" />
      <Footer />
    </>
  );
};

export default PrivacyPage;
