import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildPageMetadata, toSiteLocale } from "@/lib/seo";

// Título y descripción propios (mis pedidos); sin indexar, como todo (user).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "profile.meta" });
  return buildPageMetadata({
    path: "/my-orders",
    locale,
    title: t("ordersTitle"),
    description: t("ordersDescription"),
    robots: { index: false, follow: false },
  });
}

export default function MyOrdersLayout({ children }: { children: React.ReactNode }) {
  return children;
}
