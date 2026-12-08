import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildAlternates, localizedUrl, ogLocale, toSiteLocale } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "aboutPage.meta" });

  return {
    title: t("title"),
    description: t("description"),
    openGraph: {
      title: t("ogTitle"),
      description: t("ogDescription"),
      type: "website",
      locale: ogLocale(locale),
      url: localizedUrl("/about", locale),
      siteName: "Oro Nacional",
    },
    alternates: buildAlternates("/about", locale),
  };
}

export default function NosotrosLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <>{children}</>;
}
