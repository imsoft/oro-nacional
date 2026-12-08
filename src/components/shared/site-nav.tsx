"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/routing";
import { isNavActive } from "@/lib/site-content/nav";
import { useSiteEditing } from "@/components/site-editor/site-media";
import { NavItemLink, useSiteNavLinks } from "./site-nav-context";

/** Logo del rediseño (blob 1a323537… del diseño). */
export const SITE_LOGO_SRC = "/rediseno/logo-oro-nacional-10k.png";
export const SITE_LOGO_WIDTH = 408;
export const SITE_LOGO_HEIGHT = 300;

const NAV_ITEMS = [
  { key: "home", href: "/", match: (p: string) => p === "/" },
  {
    key: "catalog",
    href: "/catalog",
    match: (p: string) =>
      /^\/(catalog|product|rings|necklaces|bracelets|earrings)(\/|$)/.test(p),
  },
  { key: "about", href: "/about", match: (p: string) => p.startsWith("/about") },
  { key: "blog", href: "/blog", match: (p: string) => p.startsWith("/blog") },
  { key: "contact", href: "/contact", match: (p: string) => p.startsWith("/contact") },
] as const;

/**
 * Menú principal del diseño (Inicio, Catálogo, Nosotros, Blog, Contacto).
 * La opción activa lleva el subrayado #7E6637 mediante aria-current.
 * Si el admin cambió el menú (Contenido → «Menú y pie», migración 068) se
 * pintan esos enlaces; si no, los del código.
 */
export function SiteNavLinks({ label }: { label: string }) {
  const t = useTranslations("site.nav");
  const pathname = usePathname();
  const custom = useSiteNavLinks("header");
  const editing = useSiteEditing();
  // En el modo edición, clic en un enlace del menú = abrir su editor
  const editAttrs = editing ? { "data-onp-nav": "header" } : undefined;

  return (
    <nav className="nav" aria-label={label}>
      {custom
        ? custom.map((item) => (
            <NavItemLink
              key={item.id}
              item={item}
              editAttrs={editAttrs}
              ariaCurrent={isNavActive(item.href, pathname) ? "page" : undefined}
            />
          ))
        : NAV_ITEMS.map((item) => (
            <Link
              key={item.key}
              {...editAttrs}
              href={item.href}
              aria-current={item.match(pathname) ? "page" : undefined}
            >
              {t(item.key)}
            </Link>
          ))}
    </nav>
  );
}

/** Icono de carrito del diseño. */
export function CartIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.8a1 1 0 0 0 1-.8L20 8H6.2" />
      <circle cx="9.5" cy="20" r="1.2" />
      <circle cx="17" cy="20" r="1.2" />
    </svg>
  );
}

/** Flecha pequeña de los menús desplegables del diseño. */
export function Chevron() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
