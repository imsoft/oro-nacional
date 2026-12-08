import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildPageMetadata, toSiteLocale } from "@/lib/seo";

// Título y descripción propios (crear cuenta); sin indexar, como todo (auth).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "auth.meta" });
  return buildPageMetadata({
    path: "/register",
    locale,
    title: t("registerTitle"),
    description: t("registerDescription"),
    robots: { index: false, follow: false },
  });
}

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
