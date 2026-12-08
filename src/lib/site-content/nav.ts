// Menú principal y columnas del pie editables (migración 068).
// Sin dependencias de servidor: lo usan el sitio, el panel y las rutas de API.
//
// Cada ubicación (menú principal o una columna del pie) pinta los enlaces
// guardados en site_nav; si no tiene ninguno (tabla vacía o migración sin
// correr) pinta los del código (NAV_DEFAULTS), exactamente como antes.
import { CATALOG_PDF_DOCS, catalogPdfUrl } from "@/lib/broquel-catalog/pdfs";
import { MARK_CHARS_RE } from "./messages";

export const NAV_LOCATIONS = ["header", "footer.shop", "footer.company", "footer.service", "footer.legal"] as const;
export type NavLocation = (typeof NAV_LOCATIONS)[number];

export const isNavLocation = (v: unknown): v is NavLocation =>
  typeof v === "string" && (NAV_LOCATIONS as readonly string[]).includes(v);

/** Nombre en el panel. */
export const NAV_LOCATION_LABELS: Record<NavLocation, string> = {
  header: "Menú principal",
  "footer.shop": "Pie · Tienda",
  "footer.company": "Pie · Empresa",
  "footer.service": "Pie · Servicio",
  "footer.legal": "Pie · Legal",
};

/** Columna del pie de cada ubicación (el título se edita como texto: site.footer.<columna>). */
export const FOOTER_COLUMNS = ["shop", "company", "service", "legal"] as const;
export type FooterColumn = (typeof FOOTER_COLUMNS)[number];

export const MAX_NAV_ITEMS = 12;
export const MAX_NAV_LABEL = 80;

/**
 * Enlace del código. `key` es la clave del texto en messages (dentro de
 * «site»); `href` puede ser pdf:<documento> para los PDF del catálogo.
 */
export interface DefaultNavLink {
  id: string;
  key: string;
  href: string;
}

export const NAV_DEFAULTS: Record<NavLocation, DefaultNavLink[]> = {
  header: [
    { id: "d-home", key: "nav.home", href: "/" },
    { id: "d-catalog", key: "nav.catalog", href: "/catalog" },
    { id: "d-about", key: "nav.about", href: "/about" },
    { id: "d-blog", key: "nav.blog", href: "/blog" },
    { id: "d-contact", key: "nav.contact", href: "/contact" },
  ],
  "footer.shop": [
    { id: "d-available", key: "footer.available", href: "/catalog" },
    { id: "d-upcoming", key: "footer.upcoming", href: "/catalog?tab=proximos" },
    { id: "d-packages", key: "footer.packages", href: "/catalog#paquetes" },
    { id: "d-digital", key: "footer.digitalCatalog", href: "pdf:catalogo-digital" },
  ],
  "footer.company": [
    { id: "d-about", key: "footer.about", href: "/about" },
    { id: "d-contact", key: "footer.contact", href: "/contact" },
    { id: "d-blog", key: "footer.blog", href: "/blog" },
    { id: "d-catalog", key: "footer.catalog", href: "/catalog" },
  ],
  "footer.service": [
    { id: "d-shipping", key: "footer.shipping", href: "/shipping" },
    { id: "d-care", key: "footer.care", href: "/care" },
    { id: "d-faq", key: "footer.faq", href: "/faq" },
  ],
  "footer.legal": [
    { id: "d-privacy", key: "footer.privacy", href: "/privacy" },
    { id: "d-terms", key: "footer.terms", href: "/terms" },
    { id: "d-cookies", key: "footer.cookies", href: "/privacy#cookies" },
  ],
};

/** Datos guardados de un enlace (published / draft de site_nav). */
export interface NavItemData {
  es: string;
  en: string;
  href: string;
  visible: boolean;
  sort: number;
}

/** Enlace listo para pintar en un idioma. */
export interface NavLink {
  id: string;
  label: string;
  href: string;
}

/** Enlaces guardados por ubicación (solo las que tienen alguno; las demás usan los del código). */
export type SiteNavValues = Partial<Record<NavLocation, NavLink[]>>;

/** Destinos sugeridos en el panel. */
export const NAV_SUGGESTIONS: { href: string; label: string }[] = [
  { href: "/", label: "Inicio" },
  { href: "/catalog", label: "Catálogo" },
  { href: "/catalog?tab=proximos", label: "Próximos modelos" },
  { href: "/catalog#paquetes", label: "Paquetes listos" },
  { href: "/about", label: "Nosotros" },
  { href: "/blog", label: "Blog" },
  { href: "/contact", label: "Contacto" },
  { href: "/shipping", label: "Envíos" },
  { href: "/care", label: "Cuidados" },
  { href: "/faq", label: "Preguntas frecuentes" },
  { href: "/privacy", label: "Política de privacidad" },
  { href: "/terms", label: "Aviso legal y términos" },
  { href: "/privacy#cookies", label: "Política de cookies" },
  { href: "pdf:catalogo-digital", label: "PDF · Catálogo digital" },
  { href: "pdf:proximos", label: "PDF · Próximos modelos" },
];

/**
 * Destino permitido: ruta del sitio (/catalog, /catalog?tab=proximos#x),
 * https://, mailto:, tel: o pdf:<documento del catálogo>. Nada de
 * javascript:, data:, http:// ni //. Devuelve el destino limpio o null.
 */
export function normalizeNavHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let href = value.trim();
  // Teléfono escrito con espacios (tel:+52 33 1608 3664)
  if (/^tel:/i.test(href)) href = href.replace(/\s+/g, "");
  if (!href || href.length > 500 || /[\s"'<>\\`]/.test(href)) return null;
  if (/^\/(?!\/)[A-Za-z0-9_\-./?=&%#:+~]*$/.test(href)) return href;
  if (/^mailto:[^@\s/]+@[^@\s/]+\.[^@\s/]+$/i.test(href)) return href;
  if (/^tel:\+?[0-9 ()-]{6,20}$/i.test(href)) return href;
  if (/^pdf:[a-z0-9-]+$/.test(href)) {
    const doc = href.slice(4);
    // Paquetes: cualquier tamaño (067); si ya no está a la venta, la ruta del PDF responde 404
    return CATALOG_PDF_DOCS.includes(doc) || /^paquete-\d{1,3}$/.test(doc) ? href : null;
  }
  if (/^https:\/\//i.test(href)) {
    try {
      const url = new URL(href);
      return url.protocol === "https:" && url.hostname ? url.toString() : null;
    } catch {
      return null;
    }
  }
  return null;
}

export type NavHrefKind = "internal" | "pdf" | "external";

export function navHrefKind(href: string): NavHrefKind {
  if (href.startsWith("pdf:")) return "pdf";
  if (href.startsWith("/")) return "internal";
  return "external";
}

/** URL del PDF de un destino pdf:<documento> en un idioma. */
export const navPdfUrl = (href: string, locale: string) => catalogPdfUrl(href.slice(4), locale);

const cleanLabel = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const s = Array.from(v.replace(MARK_CHARS_RE, ""))
    .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return s && s.length <= MAX_NAV_LABEL ? s : null;
};

/** Datos de un enlace válidos o null (también sirve para lo que manda el panel). */
export function parseNavItem(raw: unknown): NavItemData | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const es = cleanLabel(r.es);
  const en = cleanLabel(r.en);
  const href = normalizeNavHref(r.href);
  if (!es || !en || !href) return null;
  const sort = typeof r.sort === "number" && Number.isFinite(r.sort) ? Math.round(r.sort) : 0;
  return { es, en, href, visible: r.visible !== false, sort };
}

/** Enlace del menú principal activo en la ruta actual (sin idioma). */
export function isNavActive(href: string, pathname: string): boolean {
  if (!href.startsWith("/")) return false;
  const path = href.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (path === "/") return pathname === "/";
  if (path === "/catalog") return /^\/(catalog|product|rings|necklaces|bracelets|earrings)(\/|$)/.test(pathname);
  return pathname === path || pathname.startsWith(path + "/");
}

/** Enlace del panel (GET /api/admin/site-content/nav). id null = aún no guardado. */
export interface NavEditItem {
  id: string | null;
  es: string;
  en: string;
  href: string;
  visible: boolean;
}

export interface NavEditLocation {
  location: NavLocation;
  /** true = tiene enlaces guardados; false = usa los del código */
  custom: boolean;
  /** Cambios sin publicar en esta ubicación */
  pending: boolean;
  items: NavEditItem[];
}

export interface NavEditState {
  /** false si la migración 068 aún no se corre */
  available: boolean;
  locations: NavEditLocation[];
  pending: number;
}
