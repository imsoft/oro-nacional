import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { JsonLd, getFAQSchema, getBreadcrumbSchema } from "@/components/seo/json-ld";
import { buildPageMetadata, localizedUrl, toSiteLocale } from "@/lib/seo";
import { faqCategories, faqValues } from "./faq-data";
import { getCachedSiteContact } from "@/lib/site-contact-cache";

type Params = Promise<{
  locale: string;
}>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "faq.meta" });
  return buildPageMetadata({ path: "/faq", locale, title: t("title"), description: t("description") });
}

export default async function PreguntasFrecuentesLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Params;
}>) {
  const locale = toSiteLocale((await params).locale);

  // El schema se genera con las mismas preguntas y respuestas (y los mismos
  // datos de contacto) que muestra la página.
  const t = await getTranslations({ locale, namespace: "faq" });
  const tFooter = await getTranslations({ locale, namespace: "site.footer" });
  const contact = await getCachedSiteContact();
  const values = faqValues(contact.hours[locale] || tFooter("hours"), contact);
  const allFaqs = faqCategories.flatMap((category) =>
    category.questions.map((key) => ({
      question: t(`questions.${key}.q`),
      answer: t(`questions.${key}.a`, values),
    }))
  );

  const breadcrumbItems = [
    { name: t("home"), url: localizedUrl("", locale) },
    { name: t("breadcrumb"), url: localizedUrl("/faq", locale) },
  ];

  return (
    <>
      <JsonLd data={getFAQSchema(allFaqs)} />
      <JsonLd data={getBreadcrumbSchema(breadcrumbItems)} />
      {children}
    </>
  );
}
