// PDFs del catálogo de broqueles generados con los modelos del día (pdf-lib):
// catálogo digital, próximos modelos, un PDF por paquete y la cotización de
// «3 opciones por presupuesto» del panel. Copia el formato de los PDF del
// diseño (_pdfDraw y _pkcDraw de Panel.dc.html y los PDF fijos de public/rediseno/pdf).
//
// SOLO servidor: lee las fotos de public/rediseno (incluidas en las funciones
// de Vercel con outputFileTracingIncludes en next.config.ts).
//
// Tipografías: el diseño usa Playfair Display, Great Vibes y Montserrat, pero
// el proyecto no tiene @pdf-lib/fontkit para incrustarlas. Se usan las fuentes
// estándar del PDF (codificación WinAnsi: acentos, ñ, $, × y · sí se ven):
// Times para los títulos (Playfair), Times cursiva para los títulos en
// manuscrita (Great Vibes) y Helvetica para el texto (Montserrat).

import { readFile } from "fs/promises";
import path from "path";
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type Color,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import { DEFAULT_SITE_CONTACT, type SiteContactInfo } from "@/lib/site-contact-settings";
import { DEFAULT_PAIR_DISCOUNT_TIERS } from "./discounts";
import type { BroquelCatalog, BroquelFamily, BroquelModel, BroquelPackage } from "./types";

if (typeof window !== "undefined") {
  throw new Error("broquel-catalog/catalog-pdf solo puede usarse en el servidor");
}

export type PdfLocale = "es" | "en";

/** Modelo tal como sale en los PDF (también los ocultos que vienen en un paquete). */
export interface PdfModel {
  code: string;
  name: string;
  nameEn: string | null;
  family: string;
  measureLabel: string | null;
  photo: string | null;
  pricePerPair: number | null;
}

/** Datos para armar los PDF: el catálogo del día y los modelos por clave. */
export interface CatalogPdfData {
  catalog: BroquelCatalog;
  models: Map<string, PdfModel>;
  /** Nombre es/en y orden de cada familia */
  families: Map<string, { name: string; nameEn: string | null; sort: number }>;
  /** Fecha de los precios */
  date: Date;
  /** Contacto vigente (Configuración con site-contact.ts de respaldo) */
  contact: SiteContactInfo;
}

/** Opción de la cotización por presupuesto: clave → pares. */
export interface QuoteOption {
  title: string;
  contents: Record<string, number>;
  /** Total con el descuento del paquete (MXN) */
  total: number;
}

// ---------- Colores y medidas del diseño ----------
const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const C = {
  band: hex("#F7EBC4"),
  bandLine: hex("#D9BC67"),
  title: hex("#D9BC67"),
  label: hex("#C9A949"),
  script: hex("#4A4A4A"),
  script2: hex("#3C3C3C"),
  codeBg: hex("#E8D9B5"),
  ink: hex("#1B1515"),
  ink2: hex("#2A2318"),
  text: hex("#555555"),
  text2: hex("#5E564B"),
  muted: hex("#6F675E"),
  measure: hex("#A8893F"),
  gold: hex("#7E6637"),
  rule: hex("#BDBDBD"),
  soft: hex("#F5F1E6"),
  white: rgb(1, 1, 1),
  cover: hex("#333333"),
  pill: hex("#F0D580"),
};

const PW = 595.28;
const PH = 841.89;
const X0 = 40;
const CW = 515;
const COLS = 3;
const CELL_W = CW / COLS;
const YMAX = PH - 70;

// ---------- Textos ----------
/** Textos con el contacto vigente (Configuración, migración 066). */
function makeTexts(SITE_CONTACT: SiteContactInfo) {
  return {
  es: {
    catalogTitle: "Catálogo digital",
    catalogLine: "MODELOS DISPONIBLES 2026",
    catalogPill: "PRECIO POR PAR",
    catalogLabel: "DISPONIBLES",
    upcomingTitle: "Próximos modelos",
    upcomingLine: "MODELOS NUEVOS 2026",
    upcomingPill: "PRÓXIMAMENTE",
    upcomingLabel: "PRÓXIMAMENTE",
    code: "CÓDIGO",
    models: (n: number) => `${n} ${n === 1 ? "MODELO" : "MODELOS"}`,
    pairsUp: (n: number) => `${n} ${n === 1 ? "PAR" : "PARES"}`,
    pairs: (n: number) => `${n} ${n === 1 ? "par" : "pares"}`,
    cont: "CONTINÚA",
    perPair: "por par",
    noPhoto: "Foto próximamente",
    page: (n: number) => `PÁGINA ${n}`,
    howTitle: "Cómo comprar",
    howLabel: "PRECIOS POR PAR",
    scaleTitle: "Descuento por volumen",
    scaleRight: "PEDIDO PERSONALIZADO",
    scaleText: "Arma tu pedido con los modelos que quieras: el descuento se calcula con el total de pares.",
    scaleRange: (a: number, b: number | null) => (b == null ? `${a} pares o más` : `${a} a ${b} pares`),
    scaleUnder: (n: number) => `Menos de ${n} pares: precio por par de este catálogo, sin descuento.`,
    off: "de descuento",
    pkTitle: "Paquetes listos",
    pkRight: "CON CAJA",
    pkName: (n: number) => `Paquete de ${n} pares`,
    pkMeta: (list: string, models: number, withBox = true) => `${list} · ${models} modelos${withBox ? " · con caja" : ""}`,
    pkNote: "Los paquetes traen su propio descuento y no suman pares para la escala.",
    orderTitle: "Cómo pedir",
    orderRight: "ORO 10K",
    order: [
      "Elige tus modelos en este catálogo o en www.oronacional.com/catalog.",
      `Compra en línea con tarjeta o transferencia, o envíanos por WhatsApp (${SITE_CONTACT.phoneDisplay}) la clave y los pares de cada modelo.`,
      "Enviamos a todo México.",
    ],
    prices: (d: string) => `Precios en pesos mexicanos (MXN) por par, IVA incluido. Vigentes al ${d}; cambian con la cotización del oro.`,
    noPrices: "Pide los precios del día por WhatsApp.",
    empty: "Por ahora no hay modelos en esta sección.",
    upcomingNoteTitle: "¿Quieres saber cuándo llegan?",
    upcomingNote: `Escríbenos por WhatsApp al ${SITE_CONTACT.phoneDisplay} o deja tus datos en «Avísame» en www.oronacional.com/catalog y te avisamos.`,
    pkLabel: (d: number) => `${d}% DE DESCUENTO`,
    included: "Modelos incluidos",
    discount: (d: number) => `${d}% de descuento`,
    pkLines: (list: string, models: number, pairs: number) => [
      { t: `${list} · el descuento aplica sobre el precio de menudeo.`, b: false },
      { t: `${models} modelos distintos · ${pairs} pares en total`, b: true },
      { t: "Modelos clasificados por familia, con la cantidad de pares de cada uno.", b: false },
      { t: "Incluye caja.", b: true },
      { t: "Paquete formado según el análisis de los modelos más vendidos del mercado.", b: false },
    ],
    pkPrice: "PRECIO DEL PAQUETE",
    pkPerPair: (v: string) => `${v} por par · MXN con IVA`,
    quoteLabel: "COTIZACIÓN",
    quoteTitle: (n: number) => `Paquete de ${n} pares`,
    quoteIntro: (b: string, d: number) => `3 opciones para un presupuesto de ${b}, con ${d}% de descuento de paquete.`,
    option: (i: number) => `Opción ${i}`,
    optionTotal: "TOTAL DE LA OPCIÓN",
    optionMeta: (pairs: number, models: number) => `${pairs} pares · ${models} modelos`,
    quoteNote: (d: string) => `Precios en pesos mexicanos (MXN), IVA incluido, vigentes al ${d}. Incluye caja.`,
    piece: (n: number) => `× ${n} ${n === 1 ? "par" : "pares"}`,
    docTitle: { catalog: "Catálogo digital 2026", upcoming: "Próximos modelos 2026" },
  },
  en: {
    catalogTitle: "Digital catalog",
    catalogLine: "AVAILABLE MODELS 2026",
    catalogPill: "PRICE PER PAIR",
    catalogLabel: "AVAILABLE",
    upcomingTitle: "Upcoming models",
    upcomingLine: "NEW MODELS 2026",
    upcomingPill: "COMING SOON",
    upcomingLabel: "COMING SOON",
    code: "CODE",
    models: (n: number) => `${n} ${n === 1 ? "MODEL" : "MODELS"}`,
    pairsUp: (n: number) => `${n} ${n === 1 ? "PAIR" : "PAIRS"}`,
    pairs: (n: number) => `${n} ${n === 1 ? "pair" : "pairs"}`,
    cont: "CONTINUED",
    perPair: "per pair",
    noPhoto: "Photo coming soon",
    page: (n: number) => `PAGE ${n}`,
    howTitle: "How to buy",
    howLabel: "PRICES PER PAIR",
    scaleTitle: "Volume discount",
    scaleRight: "CUSTOM ORDER",
    scaleText: "Build your order with any models you like: the discount is based on the total number of pairs.",
    scaleRange: (a: number, b: number | null) => (b == null ? `${a} pairs or more` : `${a} to ${b} pairs`),
    scaleUnder: (n: number) => `Fewer than ${n} pairs: price per pair from this catalog, no discount.`,
    off: "off",
    pkTitle: "Ready-made packages",
    pkRight: "WITH BOX",
    pkName: (n: number) => `Package of ${n} pairs`,
    pkMeta: (list: string, models: number, withBox = true) =>
      `${list.replace("Lista", "List")} · ${models} models${withBox ? " · with box" : ""}`,
    pkNote: "Packages have their own discount and do not count toward the volume scale.",
    orderTitle: "How to order",
    orderRight: "10K GOLD",
    order: [
      "Choose your models in this catalog or at www.oronacional.com/en/catalog.",
      `Buy online by card or bank transfer, or send us the code and pairs of each model by WhatsApp (${SITE_CONTACT.phoneIntlDisplay}).`,
      "We ship across Mexico.",
    ],
    prices: (d: string) => `Prices in Mexican pesos (MXN) per pair, VAT included. Valid as of ${d}; they change with the gold price.`,
    noPrices: "Ask for today's prices on WhatsApp.",
    empty: "There are no models in this section yet.",
    upcomingNoteTitle: "Want to know when they arrive?",
    upcomingNote: `Message us on WhatsApp at ${SITE_CONTACT.phoneIntlDisplay} or leave your details under "Notify me" at www.oronacional.com/en/catalog.`,
    pkLabel: (d: number) => `${d}% OFF`,
    included: "Included models",
    discount: (d: number) => `${d}% off`,
    pkLines: (list: string, models: number, pairs: number) => [
      { t: `${list.replace("Lista", "List")} · the discount applies to the retail price.`, b: false },
      { t: `${models} different models · ${pairs} pairs in total`, b: true },
      { t: "Models grouped by family, with the number of pairs of each.", b: false },
      { t: "Box included.", b: true },
      { t: "Package built from an analysis of the best-selling models on the market.", b: false },
    ],
    pkPrice: "PACKAGE PRICE",
    pkPerPair: (v: string) => `${v} per pair · MXN, VAT included`,
    quoteLabel: "QUOTE",
    quoteTitle: (n: number) => `Package of ${n} pairs`,
    quoteIntro: (b: string, d: number) => `3 options for a budget of ${b}, with a ${d}% package discount.`,
    option: (i: number) => `Option ${i}`,
    optionTotal: "OPTION TOTAL",
    optionMeta: (pairs: number, models: number) => `${pairs} pairs · ${models} models`,
    quoteNote: (d: string) => `Prices in Mexican pesos (MXN), VAT included, valid as of ${d}. Box included.`,
    piece: (n: number) => `× ${n} ${n === 1 ? "pair" : "pairs"}`,
    docTitle: { catalog: "Digital catalog 2026", upcoming: "Upcoming models 2026" },
  },
};
}
type Texts = ReturnType<typeof makeTexts>["es"];

// ---------- Utilidades ----------

// Las fuentes estándar usan WinAnsi: se cambian los caracteres que no tiene
const WINANSI_EXTRA = "–—‘’“”•€…";
function safe(text: string): string {
  return Array.from(text)
    .map((ch) => {
      const c = ch.charCodeAt(0);
      if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WINANSI_EXTRA.includes(ch)) return ch;
      if (ch === "«" || ch === "»") return '"';
      return "-";
    })
    .join("");
}

/** Pesos sin centavos, como en el catálogo ($1,234). */
export const pdfMoney = (n: number) => `$${Math.round(n).toLocaleString("es-MX")}`;

const pdfDate = (d: Date, locale: PdfLocale) =>
  d.toLocaleDateString(locale === "en" ? "en-US" : "es-MX", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/Mexico_City",
  });

const modelName = (m: PdfModel, locale: PdfLocale) => (locale === "en" ? m.nameEn || m.name : m.name);

/** Quita la medida si ya está en el nombre (como el diseño). */
function measureOf(m: PdfModel): string {
  if (!m.measureLabel) return "";
  const norm = (s: string) => s.toLowerCase().replace(/[\s.,]/g, "");
  return norm(m.name).includes(norm(m.measureLabel)) ? "" : m.measureLabel;
}

// ---------- Imágenes ----------

const SUPABASE_HOST = (() => {
  try {
    return process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host : null;
  } catch {
    return null;
  }
})();

/** Bytes de una imagen: archivo de public/rediseno o URL pública del Storage de Supabase. */
async function imageBytes(src: string): Promise<Uint8Array | null> {
  if (/^\/rediseno\/[A-Za-z0-9/_.-]+\.(jpe?g|png)$/i.test(src) && !src.includes("..")) {
    try {
      return await readFile(path.join(process.cwd(), "public", src));
    } catch {
      return null;
    }
  }
  // Fotos subidas desde el panel: solo del proyecto de Supabase (sin otros dominios)
  try {
    const url = new URL(src);
    if (url.protocol !== "https:" || !SUPABASE_HOST || url.host !== SUPABASE_HOST) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

class ImageCache {
  private cache = new Map<string, Promise<PDFImage | null>>();
  constructor(private doc: PDFDocument) {}

  get(src: string | null): Promise<PDFImage | null> {
    if (!src) return Promise.resolve(null);
    let hit = this.cache.get(src);
    if (!hit) {
      hit = (async () => {
        const bytes = await imageBytes(src);
        if (!bytes || bytes.length < 4) return null;
        try {
          // Se decide por la firma del archivo, no por la extensión (pdf-lib no lee WebP)
          if (bytes[0] === 0xff && bytes[1] === 0xd8) return await this.doc.embedJpg(bytes);
          if (bytes[0] === 0x89 && bytes[1] === 0x50) return await this.doc.embedPng(bytes);
        } catch {
          return null;
        }
        return null;
      })();
      this.cache.set(src, hit);
    }
    return hit;
  }

  /** Carga varias en paralelo (con límite para no abrir demasiadas conexiones). */
  async preload(srcs: (string | null)[]) {
    const list = Array.from(new Set(srcs.filter((s): s is string => !!s)));
    for (let i = 0; i < list.length; i += 12) {
      await Promise.all(list.slice(i, i + 12).map((s) => this.get(s)));
    }
  }
}

// ---------- Kit de dibujo (coordenadas desde arriba, como el canvas del diseño) ----------

type Align = "left" | "center" | "right";

class Kit {
  /** Contacto vigente para pies y portada */
  contact: SiteContactInfo = DEFAULT_SITE_CONTACT;
  page!: PDFPage;
  pages = 0;
  constructor(
    readonly doc: PDFDocument,
    readonly f: { serif: PDFFont; script: PDFFont; sans: PDFFont; bold: PDFFont },
    readonly img: ImageCache
  ) {}

  static async create(title: string) {
    const doc = await PDFDocument.create();
    doc.setTitle(safe(`${title} - Oro Nacional`));
    doc.setAuthor("Oro Nacional");
    doc.setCreator("oronacional.com");
    doc.setProducer("oronacional.com");
    const [serif, script, sans, bold] = await Promise.all([
      doc.embedFont(StandardFonts.TimesRoman),
      doc.embedFont(StandardFonts.TimesRomanItalic),
      doc.embedFont(StandardFonts.Helvetica),
      doc.embedFont(StandardFonts.HelveticaBold),
    ]);
    return new Kit(doc, { serif, script, sans, bold }, new ImageCache(doc));
  }

  addPage() {
    this.page = this.doc.addPage([PW, PH]);
    this.pages++;
    return this.page;
  }

  width(s: string, size: number, font: PDFFont, ls = 0) {
    const v = safe(s);
    return font.widthOfTextAtSize(v, size) + ls * Math.max(0, Array.from(v).length - 1);
  }

  /** Texto con su línea base en `top` (desde arriba) y espaciado entre letras opcional. */
  text(s: string, x: number, top: number, size: number, font: PDFFont, color: Color, align: Align = "left", ls = 0) {
    const v = safe(s);
    const w = this.width(v, size, font, ls);
    let cx = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    const y = PH - top;
    if (!ls) {
      this.page.drawText(v, { x: cx, y, size, font, color });
      return w;
    }
    for (const ch of Array.from(v)) {
      this.page.drawText(ch, { x: cx, y, size, font, color });
      cx += font.widthOfTextAtSize(ch, size) + ls;
    }
    return w;
  }

  rect(x: number, top: number, w: number, h: number, color: Color) {
    this.page.drawRectangle({ x, y: PH - top - h, width: w, height: h, color });
  }

  round(x: number, top: number, w: number, h: number, r: number, color: Color, border?: Color) {
    const p = `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
    this.page.drawSvgPath(p, { x, y: PH - top, color, borderColor: border, borderWidth: border ? 0.7 : 0 });
  }

  line(x1: number, top: number, x2: number, color: Color, thickness = 0.6) {
    this.page.drawLine({ start: { x: x1, y: PH - top }, end: { x: x2, y: PH - top }, thickness, color });
  }

  dot(x: number, top: number, r: number, color: Color) {
    this.page.drawCircle({ x, y: PH - top, size: r, color });
  }

  /** Destello de cuatro puntas (el ✦ del diseño, que WinAnsi no tiene). */
  sparkle(x: number, top: number, s: number, color: Color) {
    const k = s * 0.22;
    const p = `M 0 ${-s} Q ${k} ${-k} ${s} 0 Q ${k} ${k} 0 ${s} Q ${-k} ${k} ${-s} 0 Q ${-k} ${-k} 0 ${-s} Z`;
    this.page.drawSvgPath(p, { x, y: PH - top, color });
  }

  /** Imagen ajustada (contain) dentro de una caja. */
  fit(im: PDFImage, x: number, top: number, w: number, h: number) {
    const k = Math.min(w / im.width, h / im.height);
    const iw = im.width * k;
    const ih = im.height * k;
    this.page.drawImage(im, { x: x + (w - iw) / 2, y: PH - top - (h - ih) / 2 - ih, width: iw, height: ih });
  }

  /** Imagen que cubre la caja (cover); lo que sobra queda fuera de la página. */
  cover(im: PDFImage, x: number, top: number, w: number, h: number) {
    const k = Math.max(w / im.width, h / im.height);
    const iw = im.width * k;
    const ih = im.height * k;
    this.page.drawImage(im, { x: x + (w - iw) / 2, y: PH - top - (h - ih) / 2 - ih, width: iw, height: ih });
  }

  wrap(s: string, maxW: number, size: number, font: PDFFont, maxLines = 99): string[] {
    const out: string[] = [];
    let cur = "";
    for (const w of safe(s).split(/\s+/).filter(Boolean)) {
      const t = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(t, size) > maxW && cur) {
        out.push(cur);
        cur = w;
      } else cur = t;
    }
    if (cur) out.push(cur);
    if (out.length > maxLines) {
      const kept = out.slice(0, maxLines);
      let last = kept[maxLines - 1];
      while (last.length > 1 && font.widthOfTextAtSize(`${last}…`, size) > maxW) last = last.slice(0, -1);
      kept[maxLines - 1] = `${last}…`;
      return kept;
    }
    return out;
  }
}

// ---------- Piezas comunes ----------

async function drawLogo(k: Kit, x: number, top: number, h: number) {
  const logo = await k.img.get("/rediseno/logo-oro-nacional-10k.png");
  if (logo) k.page.drawImage(logo, { x, y: PH - top - h, width: (logo.width / logo.height) * h, height: h });
}

/** Encabezado de las páginas interiores (banda dorada, BROQUEL y título en manuscrita). */
function header(k: Kit, title: string, label: string): number {
  k.addPage();
  k.rect(0, 47, PW, 45, C.band);
  k.text("BROQUEL", PW / 2, 81, 44, k.f.serif, C.title, "center", 2);
  if (label) k.text(label, PW - 34, 62, 6.6, k.f.sans, C.label, "right", 2.2);
  let size = 30;
  while (size > 18 && k.width(title, size, k.f.script) > PW - 2 * X0) size -= 1;
  k.text(title, PW / 2, 122, size, k.f.script, C.script, "center");
  return 146;
}

/** Pie de las páginas interiores: contacto, número de página y logo. */
async function footer(k: Kit, t: Texts) {
  k.line(X0, 800, 461, C.rule);
  k.sparkle(473, 800, 4.5, C.title);
  const contact = `${k.contact.website.toUpperCase()}  ·  WHATSAPP ${k.contact.phoneDisplay}`;
  k.text(contact, X0, 815, 6.2, k.f.sans, C.gold, "left", 1.4);
  k.text(t.page(k.pages), 461, 815, 6.2, k.f.sans, C.measure, "right", 1.2);
  await drawLogo(k, 500, 782, 34);
}

/** Barra de familia: píldora dorada con el nombre en manuscrita y un dato a la derecha. */
function pill(k: Kit, y: number, name: string, right: string): number {
  k.round(X0, y, CW, 27, 13.5, C.band);
  k.dot(X0 + 16, y + 13.5, 3.4, C.bandLine);
  k.text(name, X0 + 28, y + 19, 17, k.f.script, C.script2);
  if (right) k.text(right, X0 + CW - 14, y + 16.6, 6.4, k.f.sans, C.label, "right", 2.2);
  return y + 27 + 14;
}

/**
 * Recuadro en lugar de la foto de un paquete que no tiene (paquetes creados en
 * el panel): fondo dorado claro con el número de pares.
 */
function packagePlaceholder(k: Kit, t: Texts, pairs: number, x: number, top: number, w: number, h: number) {
  k.round(x, top, w, h, Math.min(10, h / 5), C.band, C.bandLine);
  const size = Math.max(12, Math.min(h * 0.42, w * 0.36));
  k.text(String(pairs), x + w / 2, top + h / 2 + size * 0.28, size, k.f.serif, C.gold, "center");
  if (h >= 60) {
    k.text(t.pairsUp(pairs).replace(/^\d+\s/, ""), x + w / 2, top + h / 2 + size * 0.28 + 14, 6.4, k.f.sans, C.measure, "center", 2);
  }
}

/** Portada con la foto del catálogo y los datos de contacto actuales. */
async function coverPage(k: Kit, script: string, line: string, pillText: string) {
  k.addPage();
  const cover = await k.img.get("/rediseno/inicio/portada-catalogo.jpg");
  if (cover) k.cover(cover, 0, 0, PW, PH);
  else k.rect(0, 0, PW, PH, C.band);
  // La foto ya trae «BROQUEL Joyería»: debajo va el título del documento
  const mx = 393;
  let size = 32;
  while (size > 20 && k.width(script, size, k.f.script) > 360) size -= 1;
  k.text(script, mx, 232, size, k.f.script, C.script2, "center");
  k.text(line, mx, 256, 8, k.f.sans, C.cover, "center", 4);
  const pw = Math.max(110, k.width(pillText, 6.6, k.f.bold, 2.6) + 26);
  k.round(mx - pw / 2, 268, pw, 21, 10.5, C.pill);
  k.text(pillText, mx, 281.6, 6.6, k.f.bold, C.script, "center", 2.6);
  // Franja inferior: se tapa la de la foto (traía otro teléfono) con los datos de site-contact
  k.rect(0, 791, PW, PH - 791, C.white);
  k.text(k.contact.instagramHandle.replace("@", "").toUpperCase(), 30, 815, 6.6, k.f.sans, C.cover, "left", 4.4);
  k.text(`WHATSAPP ${k.contact.phoneDisplay}`, 196, 815, 6.6, k.f.sans, C.cover, "left", 3.4);
  k.text(k.contact.website.toUpperCase(), 372, 815, 6.6, k.f.sans, C.cover, "left", 2.4);
  await drawLogo(k, 526, 797, 32);
}

interface Cell {
  model: PdfModel;
  qty?: number;
  price?: number | null;
}

/** Alto de una celda de modelo (foto, código, nombre, medida y datos extra). */
function cellHeight(k: Kit, c: Cell, locale: PdfLocale) {
  const lines = k.wrap(modelName(c.model, locale), CELL_W - 22, 7.2, k.f.sans, 2);
  let extra = 0;
  if (measureOf(c.model)) extra++;
  if (c.qty) extra++;
  if (c.price != null) extra++;
  return { lines, h: 98 + (lines.length - 1) * 9 + extra * 10 + 14 };
}

async function drawCell(k: Kit, c: Cell, col: number, y0: number, lines: string[], t: Texts) {
  const mid = X0 + col * CELL_W + CELL_W / 2;
  const im = await k.img.get(c.model.photo);
  if (im) k.fit(im, mid - 75, y0, 150, 58);
  else {
    k.round(mid - 75, y0, 150, 58, 4, C.soft);
    k.text(t.noPhoto, mid, y0 + 32, 6.6, k.f.sans, C.muted, "center");
  }
  const lab = `${t.code}: ${c.model.code}`;
  const tw = k.width(lab, 8, k.f.sans);
  k.rect(mid - tw / 2 - 7, y0 + 66, tw + 14, 14, C.codeBg);
  k.text(lab, mid, y0 + 76.2, 8, k.f.sans, C.ink2, "center");
  let yy = y0 + 92;
  for (const l of lines) {
    k.text(l, mid, yy, 7.2, k.f.sans, C.text, "center");
    yy += 9;
  }
  yy += 1;
  const med = measureOf(c.model);
  if (med) {
    k.text(med, mid, yy, 6.8, k.f.bold, C.measure, "center");
    yy += 10;
  }
  if (c.qty) {
    k.text(t.piece(c.qty), mid, yy, 7.2, k.f.bold, C.gold, "center");
    yy += 10;
  }
  if (c.price != null) {
    const s = `${pdfMoney(c.price)} ${t.perPair}`;
    k.text(s, mid, yy + 1, 8.6, k.f.bold, C.ink, "center");
  }
}

interface Group {
  name: string;
  cells: Cell[];
  right: string;
}

/**
 * Familias en rejilla de 3 columnas con saltos de página.
 * `newPage` abre una página nueva (encabezado) y devuelve la y inicial.
 */
async function drawGroups(
  k: Kit,
  t: Texts,
  locale: PdfLocale,
  groups: Group[],
  startY: number,
  newPage: () => number
): Promise<number> {
  let y = startY;
  for (const g of groups) {
    const rows: Cell[][] = [];
    for (let i = 0; i < g.cells.length; i += COLS) rows.push(g.cells.slice(i, i + COLS));
    const infos = rows.map((r) => r.map((c) => cellHeight(k, c, locale)));
    const rh = infos.map((inf) => Math.max(...inf.map((q) => q.h)));
    if (y + 41 + rh[0] > YMAX) {
      await footer(k, t);
      y = newPage();
    }
    y = pill(k, y, g.name, g.right);
    for (let ri = 0; ri < rows.length; ri++) {
      if (y + rh[ri] > YMAX) {
        await footer(k, t);
        y = newPage();
        y = pill(k, y, g.name, t.cont);
      }
      for (let ci = 0; ci < rows[ri].length; ci++) await drawCell(k, rows[ri][ci], ci, y, infos[ri][ci].lines, t);
      y += rh[ri];
    }
    y += 8;
  }
  return y;
}

/**
 * Versión compacta (_pkcDraw del diseño): una fila por modelo con foto, código,
 * nombre, precio por par y pares. La usa la cotización, que trae muchos modelos.
 */
async function drawCompactGroups(
  k: Kit,
  t: Texts,
  locale: PdfLocale,
  groups: Group[],
  startY: number,
  newPage: () => number
): Promise<number> {
  const RH = 44;
  let y = startY;
  const smallPill = (name: string, right: string) => {
    k.round(X0, y, CW, 22, 11, C.band);
    k.dot(X0 + 13, y + 11, 3, C.bandLine);
    k.text(name, X0 + 24, y + 16, 14, k.f.script, C.script2);
    if (right) k.text(right, X0 + CW - 12, y + 14, 6.2, k.f.sans, C.label, "right", 2);
    y += 28;
  };
  for (const g of groups) {
    if (y + 28 + RH > YMAX) {
      await footer(k, t);
      y = newPage();
    }
    smallPill(g.name, g.right);
    for (const c of g.cells) {
      if (y + RH > YMAX) {
        await footer(k, t);
        y = newPage();
        smallPill(g.name, t.cont);
      }
      k.round(X0, y, CW, RH - 4, 6, C.white, C.codeBg);
      const im = await k.img.get(c.model.photo);
      if (im) k.fit(im, X0 + 8, y + 4, 100, RH - 12);
      else k.text(t.noPhoto, X0 + 58, y + 23, 5.8, k.f.sans, C.muted, "center");
      const lab = c.model.code;
      const tw = Math.max(54, k.width(lab, 8, k.f.bold) + 16);
      k.rect(X0 + 118, y + 11, tw, 17, C.codeBg);
      k.text(lab, X0 + 118 + tw / 2, y + 22.6, 8, k.f.bold, C.ink2, "center");
      const nx = X0 + 118 + tw + 12;
      const lines = k.wrap(modelName(c.model, locale), 190, 8, k.f.sans, 2);
      const med = measureOf(c.model);
      let ty = lines.length > 1 || med ? y + 16 : y + 23;
      for (const l of lines) {
        k.text(l, nx, ty, 8, k.f.sans, C.text, "left");
        ty += 10;
      }
      if (med) k.text(med, nx, ty, 6.6, k.f.bold, C.measure);
      if (c.price != null) {
        k.text(pdfMoney(c.price), X0 + CW - 96, y + 21, 9, k.f.bold, C.ink, "right");
        k.text(t.perPair, X0 + CW - 96, y + 30, 6.2, k.f.sans, C.muted, "right");
      }
      const q = c.qty ?? 1;
      k.text(`× ${q}`, X0 + CW - 16, y + 22, 15, k.f.serif, C.gold, "right");
      k.text(t.pairsUp(q).replace(/^\d+\s/, ""), X0 + CW - 16, y + 31, 5.6, k.f.sans, C.measure, "right", 1.4);
      y += RH;
    }
    y += 6;
  }
  return y;
}

const familyLabel = (data: CatalogPdfData, key: string, locale: PdfLocale) => {
  const f = data.families.get(key);
  if (!f) return key;
  return locale === "en" ? f.nameEn || f.name : f.name;
};

const toPdfModel = (m: BroquelModel): PdfModel => ({
  code: m.code,
  name: m.name,
  nameEn: m.nameEn,
  family: m.family,
  measureLabel: m.measureLabel,
  photo: m.photo,
  pricePerPair: m.pricePerPair,
});

/** Agrupa claves → pares por familia, en el orden de las familias del catálogo. */
function groupContents(data: CatalogPdfData, contents: Record<string, number>, locale: PdfLocale, t: Texts, withPrice: boolean): Group[] {
  const byFam = new Map<string, Cell[]>();
  for (const [code, qty] of Object.entries(contents)) {
    if (!(qty > 0)) continue;
    const model = data.models.get(code) ?? fallbackModel(code);
    const list = byFam.get(model.family) ?? [];
    list.push({ model, qty, price: withPrice ? model.pricePerPair : undefined });
    byFam.set(model.family, list);
  }
  const sortOf = (key: string) => data.families.get(key)?.sort ?? 9999;
  return Array.from(byFam.entries())
    .sort((a, b) => sortOf(a[0]) - sortOf(b[0]))
    .map(([key, cells]) => {
      const pairs = cells.reduce((s, c) => s + (c.qty ?? 0), 0);
      return { name: familyLabel(data, key, locale), cells, right: `${t.models(cells.length)} · ${t.pairsUp(pairs)}` };
    });
}

/** Modelo sin datos (p. ej. oculto sin acceso a su ficha): su clave y la foto del diseño. */
export function fallbackModel(code: string): PdfModel {
  return {
    code,
    name: code,
    nameEn: null,
    family: code.split("-")[0] ?? code,
    measureLabel: null,
    photo: /^[A-Za-z0-9-]+$/.test(code) ? `/rediseno/modelos/${code}.jpg` : null,
    pricePerPair: null,
  };
}

/** Escala de descuento en orden ascendente con su rango de pares. */
/** Escala vigente (Configuración, migración 064) con la del diseño como respaldo. */
function discountScale(data: CatalogPdfData) {
  const tiers = data.catalog.discountTiers?.length ? data.catalog.discountTiers : DEFAULT_PAIR_DISCOUNT_TIERS;
  const asc = [...tiers].sort((a, b) => a.minPairs - b.minPairs);
  return asc.map((tier, i) => ({
    from: tier.minPairs,
    to: i < asc.length - 1 ? asc[i + 1].minPairs - 1 : null,
    percent: tier.percent,
  }));
}

/** Página «Cómo comprar» del catálogo digital: escala de descuento, paquetes y contacto. */
async function howToBuyPage(k: Kit, data: CatalogPdfData, t: Texts, locale: PdfLocale) {
  let y = header(k, t.howTitle, t.howLabel);
  const withPrices = data.catalog.pricesAvailable;

  // Escala de descuento: una tarjeta por escalón
  y = pill(k, y, t.scaleTitle, t.scaleRight);
  for (const l of k.wrap(t.scaleText, CW, 8.4, k.f.sans)) {
    k.text(l, X0, y, 8.4, k.f.sans, C.text2);
    y += 12;
  }
  y += 4;
  const scale = discountScale(data);
  const gap = 8;
  const tw = (CW - gap * (scale.length - 1)) / Math.max(1, scale.length);
  scale.forEach((s, i) => {
    const x = X0 + i * (tw + gap);
    k.round(x, y, tw, 64, 8, C.white, C.codeBg);
    k.text(`${s.percent}%`, x + tw / 2, y + 30, 24, k.f.serif, C.label, "center");
    k.text(t.off, x + tw / 2, y + 42, 6.8, k.f.sans, C.measure, "center");
    k.text(t.scaleRange(s.from, s.to), x + tw / 2, y + 55, 7.6, k.f.bold, C.ink2, "center");
  });
  y += 76;
  if (scale.length) {
    k.text(t.scaleUnder(scale[0].from), X0, y, 7.6, k.f.sans, C.muted);
    y += 22;
  }

  // Paquetes listos
  // Con muchos paquetes la lista sigue en otra página
  const room = async (h: number) => {
    if (y + h <= YMAX) return;
    await footer(k, t);
    y = header(k, t.howTitle, t.howLabel);
  };
  await room(27 + 14 + 52);
  y = pill(k, y, t.pkTitle, data.catalog.packages.every((p) => p.withBox !== false) ? t.pkRight : "");
  for (const p of data.catalog.packages) {
    await room(52);
    const box = await k.img.get(p.photo);
    k.round(X0, y, CW, 46, 6, C.white, C.codeBg);
    if (box) k.fit(box, X0 + 8, y + 4, 38, 38);
    else packagePlaceholder(k, t, p.pairs, X0 + 8, y + 4, 38, 38);
    k.text(t.pkName(p.pairs), X0 + 56, y + 19, 10, k.f.bold, C.ink);
    k.text(t.pkMeta(p.list, p.models, p.withBox !== false), X0 + 56, y + 32, 7.4, k.f.sans, C.muted);
    k.text(`${p.discount}%`, X0 + 330, y + 25, 15, k.f.serif, C.label, "center");
    k.text(t.off, X0 + 330, y + 35, 6.4, k.f.sans, C.measure, "center");
    if (withPrices) {
      k.text(pdfMoney(p.price), X0 + CW - 12, y + 22, 13, k.f.bold, C.gold, "right");
      k.text(`${pdfMoney(p.pricePerPair)} ${t.perPair}`, X0 + CW - 12, y + 34, 7.4, k.f.sans, C.muted, "right");
    }
    y += 52;
  }
  k.text(t.pkNote, X0, y + 6, 7.6, k.f.sans, C.muted);
  y += 26;

  // Cómo pedir y contacto
  await room(27 + 14 + t.order.length * 28 + 80);
  y = pill(k, y, t.orderTitle, t.orderRight);
  t.order.forEach((line, i) => {
    const ls = k.wrap(line, CW - 22, 8.4, k.f.sans);
    k.text(`${i + 1}.`, X0 + 4, y, 8.4, k.f.bold, C.gold);
    ls.forEach((l, j) => k.text(l, X0 + 18, y + j * 12, 8.4, k.f.sans, C.text2));
    y += ls.length * 12 + 4;
  });
  y += 6;
  const contact = [
    `WhatsApp ${k.contact.phoneIntlDisplay}  ·  ${k.contact.email}  ·  ${k.contact.website}`,
    `${k.contact.streetAddress}, ${k.contact.city}, ${k.contact.state}`,
  ];
  contact.forEach((l) => {
    k.text(l, X0, y, 8.4, k.f.bold, C.ink2);
    y += 13;
  });
  y += 6;
  const note = withPrices ? t.prices(pdfDate(data.date, locale)) : t.noPrices;
  for (const l of k.wrap(note, CW, 7.6, k.f.sans)) {
    k.text(l, X0, y, 7.6, k.f.sans, C.muted);
    y += 11;
  }
  await footer(k, t);
}

// ---------- Documentos ----------

/** Catálogo digital: portada, cómo comprar (descuentos, paquetes y contacto) y modelos disponibles por familia con su precio por par. */
export async function buildDigitalCatalogPdf(data: CatalogPdfData, locale: PdfLocale): Promise<Uint8Array> {
  const t = makeTexts(data.contact)[locale];
  const k = await Kit.create(t.docTitle.catalog);
  k.contact = data.contact;
  const fams = [...data.catalog.families]
    .filter((f) => f.disponibles.length > 0)
    .sort((a, b) => a.sortDisponibles - b.sortDisponibles);
  await k.img.preload([
    "/rediseno/inicio/portada-catalogo.jpg",
    "/rediseno/logo-oro-nacional-10k.png",
    ...data.catalog.packages.map((p) => p.photo),
    ...fams.flatMap((f) => f.disponibles.map((m) => m.photo)),
  ]);

  await coverPage(k, t.catalogTitle, t.catalogLine, t.catalogPill);
  await howToBuyPage(k, data, t, locale);

  const groups: Group[] = fams.map((f: BroquelFamily) => ({
    name: locale === "en" ? f.nameEn || f.name : f.name,
    right: t.models(f.disponibles.length),
    cells: f.disponibles.map((m) => ({ model: toPdfModel(m), price: m.pricePerPair })),
  }));
  const newPage = () => header(k, t.docTitle.catalog, t.catalogLabel);
  let y = newPage();
  if (!groups.length) {
    k.text(t.empty, PW / 2, y + 40, 9, k.f.sans, C.muted, "center");
  } else {
    y = await drawGroups(k, t, locale, groups, y, newPage);
  }
  await footer(k, t);
  return k.doc.save();
}

/** Próximos modelos: portada y modelos próximos por familia, sin precio. */
export async function buildUpcomingPdf(data: CatalogPdfData, locale: PdfLocale): Promise<Uint8Array> {
  const t = makeTexts(data.contact)[locale];
  const k = await Kit.create(t.docTitle.upcoming);
  k.contact = data.contact;
  const fams = [...data.catalog.families]
    .filter((f) => f.proximos.length > 0)
    .sort((a, b) => (a.sortProximos ?? 9999) - (b.sortProximos ?? 9999) || a.sortDisponibles - b.sortDisponibles);
  await k.img.preload([
    "/rediseno/inicio/portada-catalogo.jpg",
    "/rediseno/logo-oro-nacional-10k.png",
    ...fams.flatMap((f) => f.proximos.map((m) => m.photo)),
  ]);

  await coverPage(k, t.upcomingTitle, t.upcomingLine, t.upcomingPill);
  const groups: Group[] = fams.map((f) => ({
    name: locale === "en" ? f.nameEn || f.name : f.name,
    right: t.models(f.proximos.length),
    cells: f.proximos.map((m) => ({ model: toPdfModel(m) })),
  }));
  const newPage = () => header(k, t.docTitle.upcoming, t.upcomingLabel);
  let y = newPage();
  if (!groups.length) {
    k.text(t.empty, PW / 2, y + 40, 9, k.f.sans, C.muted, "center");
    y += 70;
  } else {
    y = await drawGroups(k, t, locale, groups, y, newPage);
  }
  // Aviso para que pidan que les avisen
  const lines = k.wrap(t.upcomingNote, CW - 32, 8.4, k.f.sans);
  const bh = 34 + lines.length * 12;
  if (y + bh > YMAX) {
    await footer(k, t);
    y = newPage();
  }
  k.round(X0, y, CW, bh, 8, C.band);
  k.text(t.upcomingNoteTitle, X0 + 16, y + 21, 15, k.f.script, C.script2);
  lines.forEach((l, i) => k.text(l, X0 + 16, y + 36 + i * 12, 8.4, k.f.sans, C.text2));
  await footer(k, t);
  return k.doc.save();
}

/** Bloque de presentación del paquete (primera página): descuento, textos, caja y precio. */
async function packageIntro(k: Kit, t: Texts, pkg: BroquelPackage, y: number, withPrice: boolean, modelsCount: number): Promise<number> {
  const bw = 124;
  const bh = 100;
  const bx = PW - X0 - bw;
  const box = await k.img.get(pkg.photo);
  if (box) k.fit(box, bx, y + 2, bw, bh);
  else packagePlaceholder(k, t, pkg.pairs, bx, y + 2, bw, bh);
  k.text(t.included, X0, y + 22, 22, k.f.script, C.script2);
  k.text(t.discount(pkg.discount), X0, y + 48, 20, k.f.serif, C.label);
  let ly = y + 66;
  // Sin caja (Productos → paquetes) se quita la línea que la menciona
  const lines = t.pkLines(pkg.list, modelsCount, pkg.pairs).filter(
    (l) => pkg.withBox !== false || !/caja|box/i.test(l.t)
  );
  for (const l of lines) {
    for (const w of k.wrap(l.t, CW - bw - 20, 7.6, l.b ? k.f.bold : k.f.sans)) {
      k.text(w, X0, ly, 7.6, l.b ? k.f.bold : k.f.sans, l.b ? C.ink2 : C.text2);
      ly += 11;
    }
  }
  let ye = Math.max(ly, y + bh + 6) + 6;
  if (withPrice) {
    k.round(X0, ye, CW, 38, 8, C.band);
    k.text(t.pkPrice, X0 + 16, ye + 23, 6.8, k.f.sans, C.measure, "left", 2.4);
    k.text(`${pdfMoney(pkg.price)} MXN`, X0 + 150, ye + 25, 17, k.f.serif, C.gold);
    k.text(t.pkPerPair(pdfMoney(pkg.pricePerPair)), X0 + CW - 16, ye + 23, 7.6, k.f.sans, C.text2, "right");
    ye += 38;
  }
  return ye + 16;
}

/** PDF de un paquete listo: descuento, precio y modelos incluidos con sus pares. */
export async function buildPackagePdf(data: CatalogPdfData, locale: PdfLocale, pairs: number): Promise<Uint8Array | null> {
  const pkg = data.catalog.packages.find((p) => p.pairs === pairs);
  if (!pkg) return null;
  const t = makeTexts(data.contact)[locale];
  const title = t.pkName(pkg.pairs);
  const k = await Kit.create(title);
  k.contact = data.contact;
  const groups = groupContents(data, pkg.contents, locale, t, false);
  const modelsCount = groups.reduce((s, g) => s + g.cells.length, 0);
  await k.img.preload([
    "/rediseno/logo-oro-nacional-10k.png",
    pkg.photo,
    ...groups.flatMap((g) => g.cells.map((c) => c.model.photo)),
  ]);
  const newPage = () => header(k, title, t.pkLabel(pkg.discount));
  let y = newPage();
  y = await packageIntro(k, t, pkg, y, data.catalog.pricesAvailable, modelsCount);
  await drawGroups(k, t, locale, groups, y, newPage);
  await footer(k, t);
  return k.doc.save();
}

/**
 * Cotización de «3 opciones por presupuesto»: resumen de las opciones y luego
 * cada opción con sus modelos, pares y precio por par.
 */
export async function buildBudgetQuotePdf(
  data: CatalogPdfData,
  locale: PdfLocale,
  quote: { pairs: number; budget: number; discount: number; options: QuoteOption[] }
): Promise<Uint8Array> {
  const t = makeTexts(data.contact)[locale];
  const title = t.quoteTitle(quote.pairs);
  const k = await Kit.create(`${title} - ${t.quoteLabel}`);
  k.contact = data.contact;
  const pkg = data.catalog.packages.find((p) => p.pairs === quote.pairs) ?? null;
  const optionGroups = quote.options.map((o) => groupContents(data, o.contents, locale, t, true));
  await k.img.preload([
    "/rediseno/logo-oro-nacional-10k.png",
    pkg?.photo ?? null,
    ...optionGroups.flatMap((gs) => gs.flatMap((g) => g.cells.map((c) => c.model.photo))),
  ]);

  // Resumen
  let y = header(k, title, t.quoteLabel);
  const box = pkg ? await k.img.get(pkg.photo) : null;
  if (box) k.fit(box, PW - X0 - 100, y - 4, 100, 80);
  k.text(t.discount(quote.discount), X0, y + 22, 20, k.f.serif, C.label);
  for (const [i, l] of k.wrap(t.quoteIntro(pdfMoney(quote.budget), quote.discount), CW - 120, 8.6, k.f.sans).entries()) {
    k.text(l, X0, y + 42 + i * 12, 8.6, k.f.sans, C.text2);
  }
  k.text(pdfDate(data.date, locale), X0, y + 70, 7.6, k.f.sans, C.muted);
  y += 96;
  const gap = 10;
  const cw = (CW - gap * 2) / 3;
  quote.options.forEach((o, i) => {
    const x = X0 + i * (cw + gap);
    const pairs = Object.values(o.contents).reduce((s, q) => s + q, 0);
    const models = Object.keys(o.contents).length;
    k.round(x, y, cw, 128, 10, C.white, C.codeBg);
    k.text(t.option(i + 1), x + cw / 2, y + 28, 20, k.f.script, C.script2, "center");
    k.text(pdfMoney(o.total), x + cw / 2, y + 58, 22, k.f.serif, C.gold, "center");
    k.text("MXN", x + cw / 2, y + 70, 6.6, k.f.sans, C.measure, "center", 2);
    k.text(t.optionMeta(pairs, models), x + cw / 2, y + 88, 7.8, k.f.bold, C.ink2, "center");
    k.wrap(o.title, cw - 20, 7.2, k.f.sans, 2).forEach((l, j) => k.text(l, x + cw / 2, y + 102 + j * 10, 7.2, k.f.sans, C.text, "center"));
  });
  y += 146;
  for (const l of k.wrap(t.quoteNote(pdfDate(data.date, locale)), CW, 7.6, k.f.sans)) {
    k.text(l, X0, y, 7.6, k.f.sans, C.muted);
    y += 11;
  }
  await footer(k, t);

  // Cada opción en sus páginas
  for (const [i, o] of quote.options.entries()) {
    const label = `${t.option(i + 1).toUpperCase()} · ${t.pairsUp(quote.pairs)}`;
    const newPage = () => header(k, `${t.option(i + 1)} · ${title}`, label);
    let oy = newPage();
    k.round(X0, oy, CW, 34, 8, C.band);
    k.text(t.optionTotal, X0 + 16, oy + 21, 6.8, k.f.sans, C.measure, "left", 2.4);
    k.text(`${pdfMoney(o.total)} MXN`, X0 + 160, oy + 23, 16, k.f.serif, C.gold);
    k.text(o.title, X0 + CW - 16, oy + 21, 7.6, k.f.sans, C.text2, "right");
    oy += 50;
    await drawCompactGroups(k, t, locale, optionGroups[i], oy, newPage);
    await footer(k, t);
  }
  return k.doc.save();
}
