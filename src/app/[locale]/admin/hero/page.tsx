import { redirect } from "@/i18n/routing";

// El inicio del rediseño ya no usa las «Fotos de la portada» (hero_images):
// sus fotos se cambian con «Editar en la página» (migración 065).
export default async function HeroRedirect({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect({ href: "/admin/paginas", locale });
}
