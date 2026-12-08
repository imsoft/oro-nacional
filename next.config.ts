import type { NextConfig } from "next";
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

// Cabeceras de seguridad para todas las rutas
const securityHeaders = [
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
