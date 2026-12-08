// Secciones que el admin puede ordenar y ocultar (Contenido → «Páginas y
// orden» y «Secciones ▾» del modo edición). Compartido entre servidor y cliente.
// El orden de cada lista es el del código (predeterminado). Las secciones
// fijas (la portada con el h1) no se mueven ni se ocultan.

export type SitePage = "home" | "about" | "contact" | "blog";

export interface SectionDef {
  id: string;
  label: string;
  /** Portada con el título principal: siempre visible y primero */
  fixed?: boolean;
}

export const PAGE_SECTIONS: Record<SitePage, { label: string; path: string; sections: SectionDef[] }> = {
  home: {
    label: "Inicio",
    path: "/",
    sections: [
      { id: "hero", label: "Portada y novedades", fixed: true },
      { id: "avisos", label: "Tablero de avisos" },
      { id: "paquetes", label: "Paquetes listos" },
      { id: "promo", label: "Promoción por pares" },
      { id: "descargas", label: "Catálogos" },
      { id: "looks", label: "Así se ven en la modelo" },
      { id: "invierno", label: "Temporada" },
      { id: "whys", label: "Por qué Oro Nacional" },
    ],
  },
  about: {
    label: "Nosotros",
    path: "/about",
    sections: [
      { id: "hero", label: "Portada", fixed: true },
      { id: "facts", label: "Cifras" },
      { id: "contrast", label: "Sello de contraste GV-332" },
      { id: "pillars", label: "Artículos: historia, familias y fabricación" },
      { id: "refs", label: "Referencias" },
      { id: "visit", label: "Visítanos" },
    ],
  },
  blog: {
    label: "Blog",
    path: "/blog",
    sections: [
      { id: "hero", label: "Portada", fixed: true },
      { id: "posts", label: "Lista de artículos" },
      { id: "newsletter", label: "Avísame de los próximos modelos" },
    ],
  },
  contact: {
    label: "Contacto",
    path: "/contact",
    sections: [
      { id: "hero", label: "Portada", fixed: true },
      { id: "main", label: "Formulario y datos de contacto" },
      { id: "faq", label: "Preguntas frecuentes" },
    ],
  },
};

export const SITE_PAGES = Object.keys(PAGE_SECTIONS) as SitePage[];

export const isSitePage = (v: unknown): v is SitePage =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(PAGE_SECTIONS, v);

/** Lo que se guarda en site_sections.published / draft. */
export interface StoredSections {
  order: string[];
  hidden: string[];
}

/** Sección ya resuelta para pintar: en orden, con su visibilidad. */
export interface SectionSlot {
  id: string;
  hidden: boolean;
}

/** Normaliza lo guardado: ignora ids desconocidos y agrega los que falten. */
export function normalizeSections(page: SitePage, stored: unknown): StoredSections {
  const defs = PAGE_SECTIONS[page].sections;
  const known = new Set(defs.map((d) => d.id));
  const fixed = defs.filter((d) => d.fixed).map((d) => d.id);
  const raw = (typeof stored === "object" && stored !== null ? stored : {}) as Partial<StoredSections>;
  const order = Array.isArray(raw.order) ? raw.order.filter((id): id is string => typeof id === "string" && known.has(id)) : [];
  const seen = new Set<string>();
  const movable = order.filter((id) => !fixed.includes(id) && !seen.has(id) && seen.add(id));
  // Las que no venían se insertan después de su vecina anterior del orden predeterminado
  defs.forEach((d, i) => {
    if (d.fixed || seen.has(d.id)) return;
    const prev = defs.slice(0, i).reverse().find((p) => movable.includes(p.id));
    movable.splice(prev ? movable.indexOf(prev.id) + 1 : 0, 0, d.id);
    seen.add(d.id);
  });
  const hidden = Array.isArray(raw.hidden)
    ? [...new Set(raw.hidden.filter((id): id is string => typeof id === "string" && known.has(id) && !fixed.includes(id)))]
    : [];
  return { order: [...fixed, ...movable], hidden };
}

export const defaultSections = (page: SitePage): StoredSections => normalizeSections(page, null);

export const sameSections = (a: StoredSections, b: StoredSections) =>
  a.order.join() === b.order.join() && [...a.hidden].sort().join() === [...b.hidden].sort().join();

/**
 * Lista para pintar. Fuera del modo edición las ocultas no se incluyen; en el
 * modo edición sí, marcadas, para verlas atenuadas como en el diseño.
 */
export function toSlots(sections: StoredSections, includeHidden: boolean): SectionSlot[] {
  const hidden = new Set(sections.hidden);
  return sections.order
    .map((id) => ({ id, hidden: hidden.has(id) }))
    .filter((s) => includeHidden || !s.hidden);
}

/** Página de secciones según la ruta sin idioma ("/", "/about"…). */
export function pageForPath(pathname: string): SitePage | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  return SITE_PAGES.find((p) => PAGE_SECTIONS[p].path === path) ?? null;
}
