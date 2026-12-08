import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildPageMetadata, toSiteLocale } from "@/lib/seo";

// Título y descripción propios (mi perfil); sin indexar, como todo (user).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "profile.meta" });
  return buildPageMetadata({
    path: "/profile",
    locale,
    title: t("profileTitle"),
    description: t("profileDescription"),
    robots: { index: false, follow: false },
  });
}

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
