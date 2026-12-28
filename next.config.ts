import type { NextConfig } from "next";
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

// Origen de Supabase (Storage) para los videos subidos a la biblioteca
const supabaseOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return "https://*.supabase.co";
  }
})();

// CSP acotada a marcos y medios (no restringe scripts, estilos ni conexiones):
// - frame-src: reproductores de video permitidos (YouTube sin cookies y
//   Vimeo, migración 069) y los marcos que ya usaba el sitio: Stripe
//   (Payment Element y 3D Secure), Google Tag Manager, la barra de
//   comentarios de las vistas previas de Vercel y Cloudflare Turnstile
//   (verificación opcional de contacto, Avísame y pedidos; su widget es un
//   iframe de challenges.cloudflare.com).
// - media-src: videos del propio sitio y de Supabase Storage (blob: para la
//   vista previa antes de subir).
const contentSecurityPolicy = [
  [
    "frame-src 'self'",
    "https://www.youtube-nocookie.com",
    "https://player.vimeo.com",
    "https://js.stripe.com",
    "https://*.js.stripe.com",
    "https://hooks.stripe.com",
    "https://www.googletagmanager.com",
    "https://td.doubleclick.net",
    "https://vercel.live",
    "https://challenges.cloudflare.com",
  ].join(" "),
  `media-src 'self' blob: ${supabaseOrigin}`,
].join("; ");

// Cabeceras de seguridad para todas las rutas
const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "X-DNS-Prefetch-Control", value: "on" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // El PDF del pedido lee del disco las fotos de los modelos (~7 MB con las de zoom),
  // las de los paquetes y el logo: incluirlas en la función de Vercel.
  outputFileTracingIncludes: {
    "/api/pedidos/\\[orderId\\]/pdf": [
      "./public/rediseno/modelos/*.jpg",
      "./public/rediseno/paquetes/*.jpg",
      "./public/rediseno/logo-oro-nacional-10k.png",
    ],
    // PDFs del catálogo, próximos, paquetes y cotización: fotos, cajas, portada y logo
    "/api/catalogo/pdf/\\[locale\\]/\\[doc\\]": [
      "./public/rediseno/modelos/*.jpg",
      "./public/rediseno/paquetes/*.jpg",
      "./public/rediseno/inicio/portada-catalogo.jpg",
      "./public/rediseno/logo-oro-nacional-10k.png",
    ],
    "/api/admin/cotizador/pdf": [
      "./public/rediseno/modelos/*.jpg",
      "./public/rediseno/paquetes/*.jpg",
      "./public/rediseno/logo-oro-nacional-10k.png",
    ],
    "/api/admin/catalog/opciones/pdf": [
      "./public/rediseno/modelos/*.jpg",
      "./public/rediseno/paquetes/*.jpg",
      "./public/rediseno/logo-oro-nacional-10k.png",
    ],
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  // Rediseño 2026: las categorías viejas se reemplazan por el catálogo de
  // broqueles. Redirección permanente para conservar el posicionamiento.
  async redirects() {
    const old = ["rings", "necklaces", "earrings", "bracelets"];
    return old.flatMap((c) => [
      { source: `/${c}`, destination: "/catalog", permanent: true },
      { source: `/en/${c}`, destination: "/en/catalog", permanent: true },
    ]);
  },
  images: {
    // Sin optimizador de Vercel: el plan Hobby agota su cuota de imágenes
    // optimizadas y responde 402, dejando el sitio sin imágenes. Se sirven
    // directo desde Supabase Storage.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "tailwindcss.com",
      },
      {
        protocol: "https",
        hostname: "*.supabase.co",
      },
      {
        protocol: "https",
        hostname: "supabase.co",
      },
    ],
  },
};

export default withNextIntl(nextConfig);
