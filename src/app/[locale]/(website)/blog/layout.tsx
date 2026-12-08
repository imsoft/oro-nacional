import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildAlternates, localizedUrl, ogLocale, toSiteLocale } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "blogPage.meta" });
  const title = t("title");
  const description = t("description");

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      locale: ogLocale(locale),
      url: localizedUrl("/blog", locale),
      siteName: "Oro Nacional",
    },
    alternates: buildAlternates("/blog", locale),
  };
}

export default function BlogLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <>{children}</>;
}
