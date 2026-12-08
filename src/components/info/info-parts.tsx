import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/routing";
import { getCachedSiteContact } from "@/lib/site-contact-cache";
import { getWhatsAppHref } from "@/lib/whatsapp";

/**
 * Piezas comunes de Envíos, Cuidados y Preguntas frecuentes (estilos en
 * src/styles/on-info.css). No vienen en el diseño del cliente: se arman con
 * el encabezado y las pestañas de Legal.dc.html y las tarjetas de Contacto.
 */

export type InfoPageKey = "shipping" | "care" | "faq";

const SERVICE_TABS: { key: InfoPageKey; href: string }[] = [
  { key: "shipping", href: "/shipping" },
  { key: "care", href: "/care" },
  { key: "faq", href: "/faq" },
];

/** Encabezado con el título de la página y las pestañas de Servicio. */
export async function InfoHeader({
  locale,
  current,
  eyebrow,
  title,
  lead,
}: {
  locale: string;
  current: InfoPageKey;
  eyebrow: string;
  title: string;
  lead: string;
}) {
  const tFooter = await getTranslations({ locale, namespace: "site.footer" });

  return (
    <header className="wrap in-head">
      <div className="eyebrow">{eyebrow}</div>
      <h1>{title}</h1>
      <p className="in-lead">{lead}</p>
      <nav className="in-tabs" aria-label={tFooter("service")}>
        {SERVICE_TABS.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            className="in-tab"
            aria-current={tab.key === current ? "page" : undefined}
          >
            {tFooter(tab.key)}
          </Link>
        ))}
      </nav>
    </header>
  );
}

/** Sección con filete superior, eyebrow y título (como .lg-box de Legal). */
export function InfoSection({
  id,
  eyebrow,
  title,
  intro,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <section className="wrap in-sec" id={id} aria-labelledby={`${id}-t`}>
      <div className="in-box">
        <div className="eyebrow">{eyebrow}</div>
        <h2 id={`${id}-t`} className="h2">
          {title}
        </h2>
        {intro ? <p className="in-intro">{intro}</p> : <div className="in-intro" />}
        {children}
      </div>
    </section>
  );
}

/** Icono en círculo (equivale a .whyi de Contacto.dc.html). */
export function InfoIcon({ children }: { children: ReactNode }) {
  return (
    <span className="in-ic">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </span>
  );
}

/** Trazos de los iconos usados en estas páginas. */
export const ICONS = {
  map: (
    <>
      <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </>
  ),
  tag: (
    <>
      <path d="M3 12V4h8l10 10-8 8L3 12z" />
      <circle cx="7.5" cy="7.5" r="1.5" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6l8-3z" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>
  ),
  truck: (
    <>
      <path d="M3 6h11v10H3z" />
      <path d="M14 10h4l3 3v3h-7" />
      <circle cx="7" cy="17.5" r="1.8" />
      <circle cx="17" cy="17.5" r="1.8" />
    </>
  ),
  gem: (
    <>
      <path d="M6 4h12l3 5-9 11L3 9l3-5z" />
      <path d="M3 9h18M12 20 8.5 9 12 4l3.5 5L12 20" />
    </>
  ),
  store: (
    <>
      <path d="M4 9h16l-1-4H5L4 9z" />
      <path d="M5 9v11h14V9M10 20v-6h4v6" />
    </>
  ),
  box: (
    <>
      <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9z" />
      <path d="m3 7.5 9 4.5 9-4.5M12 12v9" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
};

/** Llamado final con WhatsApp y Contacto. */
export async function InfoCta({
  title,
  text,
  whatsappLabel,
  contactLabel,
}: {
  title: string;
  text: string;
  whatsappLabel: string;
  contactLabel: string;
}) {
  const whatsapp = getWhatsAppHref((await getCachedSiteContact()).phone);
  return (
    <section className="wrap" aria-labelledby="in-cta-t">
      <div className="in-cta">
        <div>
          <h2 id="in-cta-t">{title}</h2>
          <p>{text}</p>
        </div>
        <div className="in-btns">
          {whatsapp && (
            <a className="btn btn-gold" href={whatsapp} target="_blank" rel="noopener noreferrer">
              {whatsappLabel}
            </a>
          )}
          <Link className="btn btn-ghost" href="/contact">
            {contactLabel}
          </Link>
        </div>
      </div>
    </section>
  );
}
