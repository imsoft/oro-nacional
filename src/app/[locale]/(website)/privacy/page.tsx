import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { LegalView } from "@/components/legal/legal-view";
import { buildAlternates, localizedUrl, ogLocale, toSiteLocale } from "@/lib/seo";

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "legalPage.meta" });
  const title = t("privacyTitle");
  const description = t("privacyDescription");

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      locale: ogLocale(locale),
      url: localizedUrl("/privacy", locale),
      siteName: "Oro Nacional",
    },
    alternates: buildAlternates("/privacy", locale),
  };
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
