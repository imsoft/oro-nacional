import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildPageMetadata, toSiteLocale } from "@/lib/seo";

// Título y descripción propios (favoritos); sin indexar, como todo (user).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "favorites" });
  return buildPageMetadata({
    path: "/favorites",
    locale,
    title: t("metaTitle"),
    description: t("metaDescription"),
    robots: { index: false, follow: false },
  });
}

export default function FavoritesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
