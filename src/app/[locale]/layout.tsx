import { Geist, Geist_Mono, Inter, Playfair_Display, Great_Vibes, Montserrat } from "next/font/google";
import "../globals.css";
import { Analytics } from "@vercel/analytics/next";
import type { Metadata } from "next";
import { getCachedDiscountTiers } from "@/lib/broquel-catalog/discount-tiers-cache";
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { CurrencyProvider } from '@/contexts/currency-context';
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { GoogleAnalytics } from "@/components/analytics/google-analytics";
import { ogLocale } from "@/lib/seo";
import { isEditMode } from "@/lib/site-content/server";
import { SiteEditorLoader } from "@/components/site-editor/site-editor-loader";
import { getSiteMedia } from "@/lib/site-content/media-server";
import { SiteMediaProvider } from "@/components/site-editor/site-media";
import { getCachedSiteContact } from "@/lib/site-contact-cache";
import { SiteContactProvider } from "@/contexts/site-contact-context";
import { getSiteNav } from "@/lib/site-content/nav-server";
import { SiteNavProvider } from "@/components/shared/site-nav-context";
import { HoverZoom } from "@/components/shared/hover-zoom";
import { getCachedSalesPaused } from "@/lib/sales/status";
import { SalesStatusProvider } from "@/contexts/sales-status-context";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Tipografías del rediseño 2026 (sitio público, ver src/styles/on-site.css).
// Solo exponen variables CSS: el panel admin sigue usando Geist.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

const greatVibes = Great_Vibes({
  variable: "--font-great-vibes",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  // Rediseño 2026: la tienda vende broqueles de oro 10K por mayoreo
  const titles = {
    es: "Oro Nacional | Broqueles de oro 10K por mayoreo en Guadalajara",
    en: "Oro Nacional | 10K gold stud earrings wholesale from Guadalajara"
  };

  // Descuento máximo vigente (Configuración), no el del diseño escrito a mano
  const maxPct = Math.max(0, ...(await getCachedDiscountTiers()).map((t) => t.percent));
  const descriptions = {
    es: `Broqueles de oro 10K por mayoreo desde Guadalajara: más de 100 modelos, paquetes con caja y hasta ${maxPct} % de descuento por volumen. Envíos a todo México.`,
    en: `10K gold stud earrings wholesale from Guadalajara: over 100 models, boxed packages and up to ${maxPct}% off by volume. Shipping throughout Mexico.`
  };

  const keywords = {
    es: "broqueles de oro 10K, broqueles por mayoreo, aretes de oro mayoreo, joyería de oro Guadalajara, paquetes de broqueles, oro 10K Jalisco",
    en: "10K gold stud earrings, wholesale stud earrings, wholesale gold earrings, gold jewelry Guadalajara, stud earring packages, 10K gold Jalisco"
  };

  return {
    // absolute: sin la plantilla «%s | Oro Nacional», que repetía la marca
    title: { absolute: titles[locale as 'es' | 'en'] || titles.es },
    description: descriptions[locale as 'es' | 'en'] || descriptions.es,
    keywords: keywords[locale as 'es' | 'en'] || keywords.es,
    openGraph: {
      title: titles[locale as 'es' | 'en'] || titles.es,
      description: descriptions[locale as 'es' | 'en'] || descriptions.es,
      type: "website",
      locale: ogLocale(locale),
      siteName: 'Oro Nacional',
      images: [
        {
          url: '/rediseno/og-catalogo.jpg',
          width: 1200,
          height: 630,
          alt: locale === 'en'
            ? 'Oro Nacional 10K gold stud earring packages'
            : 'Paquetes de broqueles de oro 10K de Oro Nacional',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: titles[locale as 'es' | 'en'] || titles.es,
      description: descriptions[locale as 'es' | 'en'] || descriptions.es,
      images: ['/rediseno/og-catalogo.jpg'],
      creator: '@OroNacional',
      site: '@OroNacional',
    },
    // Sin `alternates` ni `openGraph.url`: los heredaría cada ruta hija y
    // todas declararían el inicio como canonical. Cada ruta define los suyos
    // con buildAlternates() de src/lib/seo.ts (el inicio en [locale]/page.tsx).
  };
}

export default async function LocaleLayout({
  children,
  params
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  // Ensure that the incoming `locale` is valid
  if (!routing.locales.includes(locale as 'es' | 'en')) {
    notFound();
  }

  // Providing all messages to the client
  // side is the easiest way to get started
  const messages = await getMessages();
  // «Editar en la página»: solo con Draft Mode, que activa un admin desde el panel
  const editing = await isEditMode();
  // Fotos y enlaces cambiados desde la página (migración 065; sin ella, los del código)
  const media = await getSiteMedia();
  // Teléfono, correo, dirección, redes y horario de Configuración (migración 066)
  const siteContact = await getCachedSiteContact();
  const salesPaused = await getCachedSalesPaused();
  // Menú principal y columnas del pie (migración 068; sin ella, los del código)
  const siteNav = await getSiteNav(locale);

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        {/* Favicon */}
        <link rel="icon" href="/favicon.png" sizes="32x32" type="image/png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />

        {/* Preconnect para recursos críticos */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://www.googletagmanager.com" />
        <link rel="preconnect" href="https://www.google-analytics.com" />

        {/* DNS Prefetch para recursos externos */}
        <link rel="dns-prefetch" href="https://vercel.live" />
        <link rel="dns-prefetch" href="https://vitals.vercel-insights.com" />

        {/* Preconnect para Supabase */}
        <link rel="preconnect" href={process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://xrcbrkgihksnzkntupxe.supabase.co'} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} ${playfair.variable} ${greatVibes.variable} ${montserrat.variable} antialiased`}
      >
        <GoogleAnalytics />
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          forcedTheme="light"
          enableSystem={false}
          disableTransitionOnChange
        >
          <NextIntlClientProvider messages={messages}>
            <SiteContactProvider value={siteContact}>
              <SiteMediaProvider media={media} editing={editing}>
                <SiteNavProvider nav={siteNav}>
                  <CurrencyProvider>
                    <SalesStatusProvider paused={salesPaused}>
                      {children}
                    </SalesStatusProvider>
                  </CurrencyProvider>
                </SiteNavProvider>
                {editing && <SiteEditorLoader />}
              </SiteMediaProvider>
            </SiteContactProvider>
          </NextIntlClientProvider>
          <Toaster />
          <HoverZoom />
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  );
}
