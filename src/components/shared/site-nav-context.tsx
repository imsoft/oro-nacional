"use client";

// Menú principal y columnas del pie editables (migración 068). El layout lee
// en el servidor los enlaces publicados (o el borrador en el modo edición) con
// getSiteNav y los pasa aquí. Una ubicación sin enlaces guardados devuelve
// null y el componente pinta los del código, igual que antes.
import { createContext, useContext, type ReactNode } from "react";
import { useLocale } from "next-intl";
import { Link } from "@/i18n/routing";
import { navHrefKind, navPdfUrl, type NavLink, type NavLocation, type SiteNavValues } from "@/lib/site-content/nav";

const SiteNavContext = createContext<SiteNavValues>({});

export function SiteNavProvider({ nav, children }: { nav: SiteNavValues; children: ReactNode }) {
  return <SiteNavContext.Provider value={nav}>{children}</SiteNavContext.Provider>;
}

/** Enlaces guardados de una ubicación, o null si usa los del código. */
export function useSiteNavLinks(location: NavLocation): NavLink[] | null {
  return useContext(SiteNavContext)[location] ?? null;
}

/**
 * Enlace guardado: rutas del sitio con el Link con idioma; PDF del catálogo en
 * el idioma actual y externos (https, mailto, tel) en otra pestaña.
 */
export function NavItemLink({
  item,
  editAttrs,
  ariaCurrent,
}: {
  item: NavLink;
  editAttrs?: Record<string, string>;
  ariaCurrent?: "page";
}) {
  const locale = useLocale();
  const kind = navHrefKind(item.href);
  if (kind === "internal") {
    return (
      <Link {...editAttrs} href={item.href} aria-current={ariaCurrent}>
        {item.label}
      </Link>
    );
  }
  if (kind === "pdf") {
    return (
      <a {...editAttrs} href={navPdfUrl(item.href, locale)} target="_blank" rel="noopener noreferrer">
        {item.label}
      </a>
    );
  }
  const newTab = /^https:/i.test(item.href);
  return (
    <a
      {...editAttrs}
      href={item.href}
      target={newTab ? "_blank" : undefined}
      rel={newTab ? "noopener noreferrer" : undefined}
    >
      {item.label}
    </a>
  );
}
