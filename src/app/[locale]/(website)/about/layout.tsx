import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildPageMetadata, toSiteLocale } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "aboutPage.meta" });
  return buildPageMetadata({
    path: "/about",
    locale,
    title: t("title"),
    description: t("description"),
  });
}

export default function NosotrosLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <>{children}</>;
}
