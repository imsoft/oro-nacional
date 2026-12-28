// Secciones del panel (Panel.dc.html): menú lateral, título y pestañas.
// Las rutas no llevan idioma: Link y usePathname de @/i18n/routing lo agregan.

export type PanelSectionKey =
  | "resumen"
  | "productos"
  | "precios"
  | "cotizador"
  | "pedidos"
  | "link"
  | "clientes"
  | "contenido"
  | "config";

export interface PanelTab {
  label: string;
  href: string;
}

export interface PanelSection {
  key: PanelSectionKey;
  label: string;
  /** Destino del botón del menú */
  href: string;
  /** Rutas que pertenecen a la sección (prefijos) */
  match: string[];
  /** Trazo SVG del icono (24×24), copiado del diseño */
  icon: string;
  /** Pestañas que se muestran bajo la barra superior */
  tabs?: PanelTab[];
}

export const PANEL_SECTIONS: PanelSection[] = [
  { key: "resumen", label: "Resumen", href: "/admin", match: [], icon: "M3 12l9-8 9 8M5 10v10h14V10" },
  {
    key: "productos",
    label: "Productos",
    href: "/admin/catalogo",
    match: ["/admin/catalogo"],
    icon: "M3 8l9-5 9 5-9 5-9-5zM3 8v8l9 5 9-5V8",
  },
  {
    key: "precios",
    label: "Precios",
    href: "/admin/calculadora-precios/broquel",
    match: ["/admin/calculadora-precios"],
    icon: "M12 3v18M16 7.5c0-1.7-1.8-3-4-3s-4 1.1-4 2.8 1.8 2.4 4 3 4 1.3 4 3-1.8 2.8-4 2.8-4-1.2-4-3",
    tabs: [
      { label: "Broqueles", href: "/admin/calculadora-precios/broquel" },
      { label: "Por gramo", href: "/admin/calculadora-precios/gramo" },
    ],
  },
  {
    key: "cotizador",
    label: "Cotizador",
    href: "/admin/cotizador",
    match: ["/admin/cotizador"],
    icon: "M6 3h12v18H6zM9 7h6M9 11.5h.01M12 11.5h.01M15 11.5h.01M9 15h.01M12 15h.01M15 15v2.5",
  },
  {
    key: "pedidos",
    label: "Pedidos",
    href: "/admin/pedidos",
    match: ["/admin/pedidos"],
    icon: "M3 4h2l2.4 11h10.2L20 8H6.2M8.2 19.5a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 0 0-2.6 0M15.7 19.5a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 0 0-2.6 0",
  },
  {
    key: "link",
    label: "Link de pago",
    href: "/admin/enlaces-pago",
    match: ["/admin/enlaces-pago"],
    icon: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  },
  {
    key: "clientes",
    label: "Clientes",
    href: "/admin/clientes",
    match: ["/admin/clientes", "/admin/prospectos"],
    icon: "M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2.3.7 3.5 2.7 3.5 5.5M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z",
    tabs: [
      { label: "Clientes", href: "/admin/clientes" },
      { label: "Avísame (seguimiento)", href: "/admin/prospectos" },
    ],
  },
  {
    key: "contenido",
    label: "Contenido",
    href: "/admin/blog",
    match: ["/admin/blog", "/admin/hero", "/admin/paginas", "/admin/menu", "/admin/referencias", "/admin/medios"],
    icon: "M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h8",
    tabs: [
      { label: "Blog", href: "/admin/blog" },
      { label: "Categorías del blog", href: "/admin/blog/categorias" },
      { label: "Páginas y orden", href: "/admin/paginas" },
      { label: "Menú y pie", href: "/admin/menu" },
      { label: "Referencias", href: "/admin/referencias" },
      { label: "Biblioteca de medios", href: "/admin/medios" },
    ],
  },
  {
    key: "config",
    label: "Configuración",
    href: "/admin/configuracion",
    match: ["/admin/configuracion"],
    icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1",
  },
];

/** Pantallas de la tienda por tallas y otras herramientas («Más secciones» en el menú). */
export const LEGACY_LINKS: { label: string; href: string; title: string }[] = [
  { label: "Productos anteriores", href: "/admin/productos", title: "Productos" },
  { label: "Importar desde Excel", href: "/admin/productos/importar", title: "Importar productos" },
  { label: "Categorías de productos", href: "/admin/productos/categorias", title: "Categorías de productos" },
  { label: "Categorías internas", href: "/admin/categorias-internas", title: "Categorías internas" },
  { label: "Mensajes de contacto", href: "/admin/mensajes", title: "Mensajes" },
  { label: "Usuarios", href: "/admin/usuarios", title: "Usuarios" },
];

const startsWithPath = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + "/");

/** Sección del menú a la que pertenece la ruta actual (null si es de la tienda anterior). */
export function sectionFor(pathname: string): PanelSection | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/admin") return PANEL_SECTIONS[0];
  return PANEL_SECTIONS.find((s) => s.match.some((m) => startsWithPath(path, m))) ?? null;
}

/** Título de la barra superior para una ruta. */
export function titleFor(pathname: string): string {
  const section = sectionFor(pathname);
  if (section) return section.label;
  const path = pathname.replace(/\/+$/, "");
  const legacy = [...LEGACY_LINKS]
    .sort((a, b) => b.href.length - a.href.length)
    .find((l) => startsWithPath(path, l.href));
  return legacy?.title ?? "Panel";
}

/** Pestaña activa: la de la ruta más larga que coincida. */
export function activeTab(tabs: PanelTab[], pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "");
  const match = [...tabs]
    .sort((a, b) => b.href.length - a.href.length)
    .find((t) => startsWithPath(path, t.href));
  return match?.href ?? null;
}

export function isLegacyActive(pathname: string, href: string): boolean {
  const path = pathname.replace(/\/+$/, "");
  // "Productos anteriores" no se marca en sus subpáginas que tienen su propio enlace
  const longer = LEGACY_LINKS.filter((l) => l.href.length > href.length && startsWithPath(path, l.href));
  return startsWithPath(path, href) && longer.length === 0;
}
