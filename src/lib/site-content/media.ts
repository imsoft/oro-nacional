// Fotos, enlaces y referencias editables (migración 065): tipos, registro de
// espacios y validaciones compartidas entre el servidor, el editor en la
// página y el panel. Sin dependencias de servidor.
//
// Cada foto o enlace editable de las páginas lleva una clave de espacio
// («slot»): <EditableImage slot="home.hero.main" …/> o <EditableLink …/>
// (src/components/site-editor/site-media.tsx). La foto o el enlace del código
// es el original; lo publicado va encima y el borrador solo lo ve el admin en
// el modo edición.
//
// Video (migración 069): algunos espacios de foto tienen un espacio
// compañero «<espacio>.video» (p. ej. home.hero.main.video). Si tiene video,
// se pinta encima de la foto, que queda como póster y como respaldo
// (movimiento reducido, ahorro de datos o video pausado).
import { isStorageUrl, parseVideoValue, type VideoValue } from "@/lib/media/video";

export type { VideoValue };

export type MediaKind = "image" | "link" | "video";

/** Foto de un espacio: ruta del sitio o URL de Storage y encuadre vertical (0 arriba, 100 abajo). */
export interface ImageValue {
  src: string;
  y?: number;
}

export interface LinkValue {
  href: string;
}

/** Valores que pinta el sitio (lo publicado, o el borrador en el modo edición). */
export interface SiteMediaValues {
  images: Record<string, ImageValue>;
  links: Record<string, LinkValue>;
  /** Videos (migración 069), por espacio «<foto>.video» */
  videos: Record<string, VideoValue>;
}

export const EMPTY_MEDIA: SiteMediaValues = { images: {}, links: {}, videos: {} };

/**
 * Espacios editables. La etiqueta sale en el editor de la página; el valor
 * original está en el código de cada vista (prop src o href).
 */
export const MEDIA_SLOTS: Record<string, { kind: MediaKind; label: string }> = {
  // Inicio
  "home.hero.main": { kind: "image", label: "Portada: foto principal" },
  "home.hero.side1": { kind: "image", label: "Portada: foto 2" },
  "home.hero.side2": { kind: "image", label: "Portada: foto 3" },
  "home.board.winter": { kind: "image", label: "Aviso de temporada: foto" },
  "home.promo": { kind: "image", label: "Promoción por pares: foto" },
  "home.downloads.cover": { kind: "image", label: "Portada del catálogo digital" },
  "home.looks.1": { kind: "image", label: "Así se ven en la modelo: foto 1" },
  "home.looks.2": { kind: "image", label: "Así se ven en la modelo: foto 2" },
  "home.looks.3": { kind: "image", label: "Así se ven en la modelo: foto 3" },
  "home.looks.4": { kind: "image", label: "Así se ven en la modelo: foto 4" },
  "home.looks.5": { kind: "image", label: "Así se ven en la modelo: foto 5" },
  "home.looks.6": { kind: "image", label: "Así se ven en la modelo: foto 6" },
  "home.board.a1": { kind: "link", label: "Aviso 1: enlace" },
  "home.board.a2": { kind: "link", label: "Aviso 2: enlace" },
  "home.board.a3": { kind: "link", label: "Aviso 3: enlace" },
  "home.board.winterCta": { kind: "link", label: "Aviso de temporada: botón" },
  "home.packages.customCta": { kind: "link", label: "Paquete personalizado: botón" },
  "home.winter.cta": { kind: "link", label: "Temporada: botón" },
  // Nosotros
  "about.hero": { kind: "image", label: "Nosotros: foto de portada" },
  "about.pillars.history": { kind: "image", label: "Artículo Historia: foto" },
  "about.pillars.families": { kind: "image", label: "Artículo Familias: foto" },
  "about.pillars.making": { kind: "image", label: "Artículo Fabricación: foto" },
  "about.visit": { kind: "image", label: "Visítanos: foto" },
  "about.visit.cta": { kind: "link", label: "Visítanos: botón" },
  // Contacto y blog
  "contact.hero": { kind: "image", label: "Contacto: foto de portada" },
  "contact.maps": { kind: "link", label: "Contacto: botón del mapa" },
  "blog.hero": { kind: "image", label: "Blog: foto de portada" },
  "blog.emptyCta": { kind: "link", label: "Blog sin artículos: botón" },
  // Videos en lugar de la foto (migración 069); la foto queda como póster
  "home.hero.main.video": { kind: "video", label: "Portada: video de fondo" },
  "about.hero.video": { kind: "video", label: "Nosotros: video de portada" },
  "contact.hero.video": { kind: "video", label: "Contacto: video de portada" },
  "blog.hero.video": { kind: "video", label: "Blog: video de portada" },
};

/** Espacio de video que acompaña a un espacio de foto, o null si esa foto no admite video. */
export function videoSlotFor(imageSlot: string): string | null {
  const slot = `${imageSlot}.video`;
  return isMediaSlot(slot, "video") ? slot : null;
}

export const isMediaSlot = (slot: unknown, kind?: MediaKind): slot is string =>
  typeof slot === "string" &&
  Object.prototype.hasOwnProperty.call(MEDIA_SLOTS, slot) &&
  (!kind || MEDIA_SLOTS[slot].kind === kind);

/** Fotos del sitio para «O elige una del sitio» (además de las subidas). */
export const SITE_IMAGE_LIBRARY = [
  "/rediseno/inicio/hero-modelo.jpg",
  "/rediseno/inicio/hero-calabaza.jpg",
  "/rediseno/inicio/hero-flor.jpg",
  "/rediseno/inicio/promo-perfil.jpg",
  "/rediseno/inicio/portada-catalogo.jpg",
  "/rediseno/inicio/look-1.jpg",
  "/rediseno/inicio/look-2.jpg",
  "/rediseno/inicio/look-3.jpg",
  "/rediseno/inicio/look-4.jpg",
  "/rediseno/inicio/look-5.jpg",
  "/rediseno/inicio/look-6.jpg",
  "/rediseno/inicio/personalizado-1.jpg",
  "/rediseno/inicio/personalizado-2.jpg",
  "/rediseno/inicio/personalizado-3.jpg",
  "/rediseno/inicio/personalizado-4.jpg",
  "/rediseno/inicio/personalizado-5.jpg",
  "/rediseno/inicio/personalizado-6.jpg",
  "/rediseno/nosotros/ref-caja.jpg",
  "/rediseno/nosotros/ref-gracias.jpg",
  "/rediseno/nosotros/ref-envio.jpg",
];

/**
 * Solo fotos del propio sitio (/rediseno/…) o subidas al bucket de medios de
 * Storage (carpetas sitio/, broqueles/ o de productos de la biblioteca).
 */
export function isAllowedImageSrc(src: unknown): src is string {
  if (typeof src !== "string" || src.length > 500 || /\s|\.\.|["'<>\\]/.test(src)) return false;
  if (/^\/rediseno\/[A-Za-z0-9_\-/]+\.(jpe?g|png|webp)$/i.test(src)) return true;
  return isStorageUrl(src, /\.(jpe?g|png|webp)$/i);
}

/**
 * Enlace permitido: ruta del sitio (/catalog, /catalog?tab=proximos#x),
 * ancla de la misma página (#paquetes), https://, mailto: o tel:.
 * Devuelve el enlace limpio o null.
 */
export function normalizeHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const href = value.trim();
  if (!href || href.length > 500 || /[\s"'<>\\]/.test(href)) return null;
  if (/^\/(?!\/)[A-Za-z0-9_\-./?=&%#:+~]*$/.test(href)) return href;
  if (/^#[A-Za-z0-9_-]+$/.test(href)) return href;
  if (/^mailto:[^@\s]+@[^@\s]+$/i.test(href)) return href;
  if (/^tel:\+?[0-9 ()-]{6,20}$/i.test(href)) return href;
  if (/^https?:\/\//i.test(href)) {
    try {
      const url = new URL(href);
      return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** Tipo de enlace: interno (se conserva el idioma), ancla o externo (pestaña nueva). */
export function hrefKind(href: string): "internal" | "anchor" | "external" {
  if (href.startsWith("#")) return "anchor";
  if (href.startsWith("/")) return "internal";
  return "external";
}

const clampY = (y: unknown): number | undefined => {
  const n = typeof y === "number" ? y : Number(y);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : undefined;
};

/** Valor de foto válido o null. */
export function parseImageValue(raw: unknown): ImageValue | null {
  if (!raw || typeof raw !== "object") return null;
  const { src, y } = raw as { src?: unknown; y?: unknown };
  if (!isAllowedImageSrc(src)) return null;
  const yy = clampY(y);
  return yy === undefined ? { src } : { src, y: yy };
}

/** Valor de video válido o null (archivo de Storage, YouTube o Vimeo). */
export const parseSlotVideo = (raw: unknown): VideoValue | null => parseVideoValue(raw);

/** Valor de enlace válido o null. */
export function parseLinkValue(raw: unknown): LinkValue | null {
  if (!raw || typeof raw !== "object") return null;
  const href = normalizeHref((raw as { href?: unknown }).href);
  return href ? { href } : null;
}

export const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Posición CSS: horizontal del original y vertical del encuadre elegido. */
export function objectPositionFor(defaultPos: string | undefined, y: number | undefined): string | undefined {
  if (y === undefined) return defaultPos;
  const x = defaultPos?.trim().split(/\s+/)[0] || "50%";
  return `${x} ${y}%`;
}

/** Vertical de una posición CSS («50% 55%» → 55), o 50. */
export function yOf(pos: string | undefined): number {
  const m = /\s(-?\d+(?:\.\d+)?)%\s*$/.exec(pos ?? "");
  return m ? Math.round(Number(m[1])) : 50;
}

// ---------- Referencias ----------

export interface ReferenceText {
  /** Etiqueta u origen («Clienta», «Conversación real») */
  tag: string;
  /** Nombre o título («Paola L.») */
  title: string;
  text: string;
  /** Texto alternativo de la captura */
  alt: string;
}

export interface ReferenceData {
  img: string;
  /** Encuadre vertical 0-100 */
  y: number;
  /** Captura completa (sin recortar), para chats */
  fit: boolean;
  /** 0 = sin estrellas */
  stars: number;
  visible: boolean;
  sort: number;
  es: ReferenceText;
  en: ReferenceText;
}

/** Referencia lista para pintar en un idioma. */
export interface PublicReference {
  id: string;
  img: string;
  y: number;
  fit: boolean;
  stars: number;
  tag: string;
  title: string;
  text: string;
  alt: string;
}

/** Fila del panel (Contenido → Referencias). */
export interface ReferenceRow {
  id: string;
  /** Lo que se ve en el panel: borrador si lo hay, si no lo publicado */
  data: ReferenceData;
  /** ¿Ya está en el sitio? */
  published: boolean;
  pending: boolean;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function parseText(raw: unknown): ReferenceText {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { tag: str(o.tag, 60), title: str(o.title, 120), text: str(o.text, 600), alt: str(o.alt, 200) };
}

/** Datos de una referencia validados, o null si la foto no es válida. */
export function parseReference(raw: unknown): ReferenceData | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (!isAllowedImageSrc(o.img)) return null;
  const stars = Number(o.stars);
  const sort = Number(o.sort);
  return {
    img: o.img,
    y: clampY(o.y) ?? 50,
    fit: o.fit === true,
    stars: Number.isFinite(stars) ? Math.min(5, Math.max(0, Math.round(stars))) : 5,
    visible: o.visible !== false,
    sort: Number.isFinite(sort) ? Math.round(sort) : 0,
    es: parseText(o.es),
    en: parseText(o.en),
  };
}

/** Referencia en un idioma; lo que falte en inglés se toma del español. */
export function localizeReference(id: string, data: ReferenceData, locale: string): PublicReference {
  const main = locale === "en" ? data.en : data.es;
  const pick = (k: keyof ReferenceText) => main[k] || data.es[k] || data.en[k];
  return { id, img: data.img, y: data.y, fit: data.fit, stars: data.stars, tag: pick("tag"), title: pick("title"), text: pick("text"), alt: pick("alt") };
}
