import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { defaultOgImages } from "@/lib/seo";

/**
 * Metadatos de una página 404. Next agrega su propio «noindex», pero sin esto
 * la página también heredaba «index, follow» del layout raíz (dos etiquetas
 * robots contradictorias) y el título de la página que no existe.
 */
export async function notFoundMetadata(locale: string): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: "notFound" });
  return {
    title: { absolute: t("metaTitle") },
    description: t("metaDescription"),
    robots: { index: false, follow: true },
    // Sin esto, Open Graph y Twitter heredaban el título del inicio
    openGraph: { title: t("metaTitle"), description: t("metaDescription"), images: defaultOgImages(locale) },
    twitter: { title: t("metaTitle"), description: t("metaDescription") },
  };
}
