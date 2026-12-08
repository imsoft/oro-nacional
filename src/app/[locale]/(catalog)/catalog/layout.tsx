import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildAlternates, localizedUrl } from "@/lib/seo";

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.oronacional.com';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: 'es' | 'en' }>;
}): Promise<Metadata> {
  const { locale } = await params;

  const t = await getTranslations({ locale, namespace: "bcat.meta" });
  const title = t("title");
  const description = t("description");

  const catalogUrl = localizedUrl("/catalog", locale);

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      locale: locale === 'es' ? 'es_MX' : 'en_US',
      url: catalogUrl,
      siteName: 'Oro Nacional',
      images: [
        {
          url: `${baseUrl}/logos/logo-oro-nacional.png`,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [`${baseUrl}/logos/logo-oro-nacional.png`],
      creator: '@OroNacional',
      site: '@OroNacional',
    },
    alternates: buildAlternates("/catalog", locale),
  };
}

export default function CatalogoLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <>{children}</>;
}
