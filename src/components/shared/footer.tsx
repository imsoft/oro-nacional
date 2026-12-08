"use client";

import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/routing";
import { useSiteContact, useSiteHours } from "@/contexts/site-contact-context";
import { footerAddress } from "@/lib/site-contact-settings";
import { catalogPdfUrl } from "@/lib/broquel-catalog/pdfs";
import { SITE_LOGO_HEIGHT, SITE_LOGO_SRC, SITE_LOGO_WIDTH } from "./site-nav";

const ICON_PROPS = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

/**
 * file: PDF del catálogo generado (pdfs.ts); `href` es el nombre del documento y
 * se abre en otra pestaña en el idioma actual.
 */
type FooterLink = { key: string; href: string; file?: boolean };

const COLUMNS: { title: string; links: FooterLink[] }[] = [
  {
    title: "shop",
    links: [
      { key: "available", href: "/catalog" },
      { key: "upcoming", href: "/catalog?tab=proximos" },
      // Mientras el inicio nuevo (etapa 3) no tenga sus secciones, van al catálogo
      { key: "packages", href: "/catalog#paquetes" },
      { key: "digitalCatalog", href: "catalogo-digital", file: true },
    ],
  },
  {
    title: "company",
    links: [
      { key: "about", href: "/about" },
      { key: "contact", href: "/contact" },
      { key: "blog", href: "/blog" },
      { key: "catalog", href: "/catalog" },
    ],
  },
  {
    title: "service",
    links: [
      { key: "shipping", href: "/shipping" },
      { key: "care", href: "/care" },
      { key: "faq", href: "/faq" },
    ],
  },
  {
    title: "legal",
    links: [
      { key: "privacy", href: "/privacy" },
      { key: "terms", href: "/terms" },
      // La página Legal unificada llega en una etapa posterior
      { key: "cookies", href: "/privacy#cookies" },
    ],
  },
];

/**
 * Pie del rediseño 2026 (Main.dc.html). Los datos de contacto son los de
 * Configuración (useSiteContact), con site-contact.ts de respaldo.
 */
const Footer = () => {
  const t = useTranslations("site");
  const locale = useLocale();
  const pathname = usePathname();
  const year = new Date().getFullYear();
  const contact = useSiteContact();
  const hours = useSiteHours(t("footer.hours"));

  const goTop = (e: React.MouseEvent) => {
    if (pathname !== "/") return;
    e.preventDefault();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <footer className="on-site ftr">
      <div className="wrap ftr-top">
        <div className="ftr-brand">
          <Link href="/" aria-label={t("homeAria")} className="ftr-logo" onClick={goTop}>
            <Image
              src={SITE_LOGO_SRC}
              alt={t("logoAlt")}
              width={SITE_LOGO_WIDTH}
              height={SITE_LOGO_HEIGHT}
            />
          </Link>
          <p className="ftr-tag">{t("footer.tagline")}</p>
          <div className="ftr-socs">
            <a className="soc" href={contact.facebookUrl} target="_blank" rel="noopener noreferrer" aria-label="Facebook">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 21v-7.5H16l.5-3h-3V8.6c0-.9.3-1.6 1.6-1.6h1.5V4.3C16.3 4.2 15.4 4 14.4 4 12.2 4 10.5 5.4 10.5 8v2.5H8v3h2.5V21h3z" /></svg>
            </a>
            <a className="soc" href={contact.instagramUrl} target="_blank" rel="noopener noreferrer" aria-label="Instagram">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r=".9" fill="currentColor" /></svg>
            </a>
            <a className="soc" href={contact.tiktokUrl} target="_blank" rel="noopener noreferrer" aria-label="TikTok">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.5 3c.3 2.2 1.6 3.6 3.8 3.9v3c-1.4 0-2.7-.4-3.8-1.2v5.6a5.6 5.6 0 1 1-5.6-5.6c.3 0 .6 0 .9.1v3.1a2.6 2.6 0 1 0 1.8 2.4V3h2.9z" /></svg>
            </a>
          </div>
          <div className="ftr-info">
            <div>
              <svg {...ICON_PROPS}><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
              <span>{footerAddress(contact)}</span>
            </div>
            <div>
              <svg {...ICON_PROPS}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></svg>
              <a href={contact.phoneHref}>{contact.phoneIntlDisplay}</a>
            </div>
            <div>
              <svg {...ICON_PROPS}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
              <a href={contact.emailHref}>{contact.email}</a>
            </div>
            <div>
              <svg {...ICON_PROPS}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
              <span>{hours}</span>
            </div>
          </div>
        </div>
        {COLUMNS.map((col) => (
          <div className="fcol" key={col.title}>
            <h4>{t(`footer.${col.title}`)}</h4>
            {col.links.map((l) =>
              l.file ? (
                <a key={l.key} href={catalogPdfUrl(l.href, locale)} target="_blank" rel="noopener">
                  {t(`footer.${l.key}`)}
                </a>
              ) : (
                <Link key={l.key} href={l.href}>
                  {t(`footer.${l.key}`)}
                </Link>
              )
            )}
          </div>
        ))}
      </div>
      <div className="wrap ftr-bot">{t("footer.copyright", { year })}</div>
    </footer>
  );
};

export default Footer;
