import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { LegalView } from "@/components/legal/legal-view";
import { buildAlternates, localizedUrl, ogLocale, toSiteLocale } from "@/lib/seo";

// Razón social, RFC y domicilio vienen de Configuración: se regeneran al guardar
// (/api/admin/revalidate) y, por si acaso, cada hora.
export const revalidate = 3600;

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "legalPage.meta" });
  const title = t("termsTitle");
  const description = t("termsDescription");

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      locale: ogLocale(locale),
      url: localizedUrl("/terms", locale),
      siteName: "Oro Nacional",
    },
    alternates: buildAlternates("/terms", locale),
  };
}

/** Aviso legal y términos de uso (Legal.dc.html, con la sección de términos primero). */
const TermsPage = async ({ params }: { params: Params }) => {
  const locale = toSiteLocale((await params).locale);

  return (
    <>
      <Navbar />
      <LegalView locale={locale} focus="terms" />
      <Footer />
    </>
  );
};

export default TermsPage;
