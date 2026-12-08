import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildPageMetadata, toSiteLocale } from "@/lib/seo";

// Título y descripción propios (recuperar contraseña); sin indexar, como todo (auth).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "auth.meta" });
  return buildPageMetadata({
    path: "/reset-password",
    locale,
    title: t("resetTitle"),
    description: t("resetDescription"),
    robots: { index: false, follow: false },
  });
}

export default function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
  return children;
}
