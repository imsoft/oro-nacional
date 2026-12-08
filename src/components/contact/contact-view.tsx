"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useSiteContact, useSiteHours } from "@/contexts/site-contact-context";
import { getWhatsAppHref } from "@/lib/whatsapp";
import { ContactForm } from "@/components/contact/contact-form";
import { CONTACT_FAQ_COUNT } from "@/components/contact/faq";
import { OrderedSections } from "@/components/site-editor/ordered-sections";
import { EditableImage, EditableLink } from "@/components/site-editor/site-media";
import { defaultSections, toSlots, type SectionSlot } from "@/lib/site-content/sections";

const Icon = ({ children }: { children: ReactNode }) => (
  <span className="whyi">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  </span>
);

const DEFAULT_SLOTS = toSlots(defaultSections("contact"), false);

/** Contacto del rediseño 2026 (Contacto.dc.html). Orden de secciones: getSectionSlots("contact"). */
export function ContactView({ sections = DEFAULT_SLOTS }: { sections?: SectionSlot[] }) {
  const t = useTranslations("contactPage");
  const tSite = useTranslations("site");
  const [open, setOpen] = useState(0);
  // Datos de Configuración (migración 066) con site-contact.ts de respaldo
  const contact = useSiteContact();
  const whatsapp = getWhatsAppHref(contact.phone);
  const hours = useSiteHours(tSite("footer.hours")).split(" · ");

  // Secciones en el orden de Contenido → «Páginas y orden» (ver OrderedSections)
  const blocks: Record<string, ReactNode> = {
    // ---------- Portada ----------
    hero: (
      <section className="ct-hero">
        <EditableImage slot="contact.hero" className="ct-hero-img" src="/rediseno/inicio/promo-perfil.jpg" alt="" fetchPriority="high" />
        <div className="ct-hero-fade" />
        <div className="wrap ct-hero-in">
          <div className="eyebrow">{t("hero.eyebrow")}</div>
          <h1>{t("hero.title")}</h1>
          <p>{t("hero.text")}</p>
        </div>
      </section>
    ),
    // ---------- Formulario y datos ----------
    main: (
      <section className="wrap ct-main">
        <ContactForm />

        <aside className="ct-aside" aria-labelledby="ct-info-t">
          <div className="ct-card">
            <h2 id="ct-info-t">{t("info.title")}</h2>
            <div className="ct-item">
              <Icon><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></Icon>
              <div>
                <span className="eyebrow sm">{t("info.phone")}</span>
                <a className="ct-v" href={contact.phoneHref}>{contact.phoneIntlDisplay}</a>
                {whatsapp && (
                  <a className="ct-wa" href={whatsapp} target="_blank" rel="noopener noreferrer">
                    {t("info.whatsapp")} <span aria-hidden="true">→</span>
                  </a>
                )}
              </div>
            </div>
            <div className="ct-item">
              <Icon><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></Icon>
              <div>
                <span className="eyebrow sm">{t("info.email")}</span>
                <a className="ct-v" href={contact.emailHref}>{contact.email}</a>
              </div>
            </div>
            <div className="ct-item">
              <Icon><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Icon>
              <div>
                <span className="eyebrow sm">{t("info.hours")}</span>
                <span className="ct-v">
                  {hours.map((h, i) => (
                    <span key={`${i}-${h}`}>
                      {i > 0 && <br />}
                      {h}
                    </span>
                  ))}
                </span>
              </div>
            </div>
            <div className="ct-item">
              <Icon><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></Icon>
              <div>
                <span className="eyebrow sm">{t("info.store")}</span>
                <span className="ct-v">{contact.fullAddress}</span>
              </div>
            </div>
            <div className="ct-soc">
              <span className="eyebrow sm">{t("info.follow")}</span>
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
            <EditableLink slot="contact.maps" className="btn btn-gold ct-maps" href={contact.mapsUrl} target="_blank" rel="noopener noreferrer">
              {t("info.maps")}
            </EditableLink>
          </div>
        </aside>
      </section>
    ),
    // ---------- Preguntas frecuentes ----------
    faq: (
      <section className="wrap ct-faq" aria-labelledby="ct-faq-t">
        <div className="eyebrow">{t("faq.eyebrow")}</div>
        <h2 id="ct-faq-t" className="h2">{t("faq.title")}</h2>
        <div className="ct-faq-list">
          {Array.from({ length: CONTACT_FAQ_COUNT }, (_, i) => {
            const isOpen = open === i;
            return (
              <div key={i} className="ct-faq-it">
                <h3>
                  <button
                    type="button"
                    className="faq-btn"
                    id={`faq-${i}`}
                    aria-expanded={isOpen}
                    aria-controls={`faq-${i}-a`}
                    onClick={() => setOpen(isOpen ? -1 : i)}
                  >
                    <span>{t(`faq.q${i + 1}` as "faq.q1")}</span>
                    <span aria-hidden="true" className="faq-mark">{isOpen ? "–" : "+"}</span>
                  </button>
                </h3>
                <p id={`faq-${i}-a`} role="region" aria-labelledby={`faq-${i}`} hidden={!isOpen}>
                  {t(`faq.a${i + 1}` as "faq.a1")}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    ),
  };

  return (
    <div className="on-site on-contact">
      <OrderedSections slots={sections} blocks={blocks} />
    </div>
  );
}
