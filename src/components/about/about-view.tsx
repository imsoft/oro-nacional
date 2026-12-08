"use client";

import { useCallback, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { useSiteContact } from "@/contexts/site-contact-context";
import { DocViewer, type ViewerDoc } from "@/components/about/doc-viewer";
import { OrderedSections } from "@/components/site-editor/ordered-sections";
import { EditableImage, EditableLink, useSiteEditing } from "@/components/site-editor/site-media";
import { defaultSections, toSlots, type SectionSlot } from "@/lib/site-content/sections";
import { yOf, type PublicReference } from "@/lib/site-content/media";

const IMG = "/rediseno/nosotros";
const HOME_IMG = "/rediseno/inicio";

/** Artículos de «Lo que nos distingue» (principios del diseño). */
const PILLARS = [
  { key: "history", img: `${HOME_IMG}/look-4.jpg`, pos: "50% 55%", pages: [`${IMG}/historia-1.jpg`, `${IMG}/historia-2.jpg`] },
  { key: "families", img: `${HOME_IMG}/look-5.jpg`, pos: "40% 45%", pages: [`${IMG}/familias-1.jpg`, `${IMG}/familias-2.jpg`] },
  { key: "making", img: `${HOME_IMG}/look-3.jpg`, pos: "50% 52%", pages: [`${IMG}/fabricacion-1.jpg`, `${IMG}/fabricacion-2.jpg`] },
] as const;

/**
 * Referencias de clientes del diseño, para cuando falta la migración 065
 * (con ella se administran en Contenido → Referencias y llegan por props).
 * `fit`: capturas de chat completas.
 */
const REFS = [
  { n: 1, img: `${IMG}/ref-caja.jpg`, pos: "50% 55%", fit: false, stars: true },
  { n: 2, img: `${IMG}/ref-gracias.jpg`, pos: "50% 50%", fit: false, stars: false },
  { n: 3, img: `${IMG}/ref-envio.jpg`, pos: "50% 40%", fit: false, stars: false },
  { n: 4, img: `${IMG}/chat-entrega.jpg`, pos: "50% 50%", fit: true, stars: false },
  { n: 5, img: `${IMG}/chat-pago.jpg`, pos: "50% 50%", fit: true, stars: false },
] as const;

const Star = ({ off = false }: { off?: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
    <path fill={off ? "none" : "#C5AB78"} stroke="#A38A56" strokeWidth={off ? 1.2 : 0.6} strokeLinejoin="round" d="M12 2.6l2.9 6 6.5.9-4.8 4.6 1.2 6.5L12 17.4l-5.8 3.2 1.2-6.5L2.6 9.5l6.5-.9z" />
  </svg>
);

/** Referencia que se pinta (de la base o del diseño). */
interface RefCard extends PublicReference {
  /** Título del visor al ampliar */
  doc: string;
}

const DEFAULT_SLOTS = toSlots(defaultSections("about"), false);

/**
 * Nosotros del rediseño 2026 (Nosotros.dc.html). Los conteos llegan del
 * catálogo; el orden de las secciones, de getSectionSlots("about").
 */
export function AboutView({
  models,
  families,
  sections = DEFAULT_SLOTS,
  references = null,
}: {
  models: number;
  families: number;
  sections?: SectionSlot[];
  /** Referencias de Contenido → Referencias; null = las del diseño (sin migración 065) */
  references?: PublicReference[] | null;
}) {
  const t = useTranslations("aboutPage");
  // Teléfono y dirección de Configuración (site-contact.ts de respaldo)
  const contact = useSiteContact();
  const tSite = useTranslations("site");
  const [doc, setDoc] = useState<ViewerDoc | null>(null);
  const closeDoc = useCallback(() => setDoc(null), []);
  const editing = useSiteEditing();

  const refCards: RefCard[] = references
    ? references.map((r) => ({ ...r, doc: r.title }))
    : REFS.map((r) => {
        const title = t(`refs.r${r.n}Title` as "refs.r1Title");
        return {
          id: `r${r.n}`,
          img: r.img,
          y: yOf(r.pos),
          fit: r.fit,
          stars: r.stars ? 5 : 0,
          tag: t(`refs.r${r.n}Tag` as "refs.r1Tag"),
          title,
          text: t(`refs.r${r.n}Text` as "refs.r1Text"),
          alt: t(`refs.r${r.n}Alt` as "refs.r1Alt"),
          doc: r.n === 1 ? t("refs.r1Doc") : title,
        };
      });

  const facts = [
    { n: "1990", label: t("facts.origin") },
    { n: "30+", label: t("facts.years") },
    { n: "GV-332", label: t("facts.contrast") },
    { n: String(models), label: t("facts.models", { families }) },
  ];

  // Secciones en el orden de Contenido → «Páginas y orden» (ver OrderedSections)
  const blocks: Record<string, ReactNode> = {
    // ---------- Portada ----------
    hero: (
      <section className="ab-hero">
        <EditableImage slot="about.hero" className="ab-hero-img" src={`${HOME_IMG}/look-2.jpg`} alt="" fetchPriority="high" />
        <div className="ab-hero-fade" />
        <div className="wrap ab-hero-in">
          <div className="eyebrow">{t("hero.eyebrow")}</div>
          <h1>{t("hero.title")}</h1>
          <p>{t("hero.text")}</p>
          <div className="ab-chips">
            <span className="chipk">{t("hero.chip1")}</span>
            <span className="chipk">{t("hero.chip2")}</span>
            <span className="chipk">{t("hero.chip3")}</span>
          </div>
        </div>
      </section>
    ),
    // ---------- Cifras ----------
    facts: (
      <section className="ab-facts">
        <div className="wrap">
          <div className="facts">
            {facts.map((f) => (
              <div key={f.n} className="fact">
                <span className="gt fact-n">{f.n}</span>
                <span className="fact-t">{f.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    ),
    // ---------- Registro de contraste ----------
    contrast: (
      <section className="ab-contrast" aria-labelledby="contraste-t">
        <div className="wrap ab-contrast-in">
          <div className="ab-seal">
            <svg viewBox="0 0 300 300" width="300" height="300" role="img" aria-label={t("seal.aria")}>
              <defs>
                <linearGradient id="ab-sg" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#DCCBA0" />
                  <stop offset=".5" stopColor="#BDA46F" />
                  <stop offset="1" stopColor="#A38A56" />
                </linearGradient>
                <path id="ab-arc" d="M150,150 m-108,0 a108,108 0 1,1 216,0 a108,108 0 1,1 -216,0" />
              </defs>
              <circle cx="150" cy="150" r="144" fill="#fff" stroke="url(#ab-sg)" strokeWidth="3" />
              <circle cx="150" cy="150" r="132" fill="none" stroke="#E7E2D8" strokeWidth="1" />
              <circle cx="150" cy="150" r="82" fill="#F7F5F0" stroke="url(#ab-sg)" strokeWidth="1.5" />
              <text fontFamily="Inter,sans-serif" fontSize="13" fontWeight="600" letterSpacing="3.4" fill="#7E6637">
                <textPath href="#ab-arc" startOffset="2%">{t("seal.ring")}</textPath>
              </text>
              <text x="150" y="138" textAnchor="middle" fontFamily="Inter,sans-serif" fontSize="12" fontWeight="600" letterSpacing="3" fill="#6F675E">
                {t("seal.label")}
              </text>
              <text x="150" y="176" textAnchor="middle" fontFamily="Inter,sans-serif" fontSize="40" fontWeight="800" letterSpacing="-1" fill="#7E6637">
                GV-332
              </text>
              <text x="150" y="198" textAnchor="middle" fontFamily="Inter,sans-serif" fontSize="12" fontWeight="600" letterSpacing="3" fill="#A38A56">
                {t("seal.gold")}
              </text>
            </svg>
          </div>
          <div className="ab-contrast-txt">
            <div className="eyebrow">{t("contrast.eyebrow")}</div>
            <h2 id="contraste-t" className="h2">{t("contrast.title")}</h2>
            <p>{t.rich("contrast.text", { b: (chunks) => <strong>{chunks}</strong> })}</p>
            <div className="ab-chips">
              <span className="chipk">{t("contrast.chip1")}</span>
              <span className="chipk">{t("contrast.chip2")}</span>
              <span className="chipk">{t("contrast.chip3")}</span>
            </div>
          </div>
        </div>
      </section>
    ),
    // ---------- Lo que nos distingue ----------
    pillars: (
      <section className="pilsec" aria-labelledby="distingue-t">
        <div className="wrap ab-pil-in">
          <div className="ab-head">
            <div className="eyebrow">{t("pillars.eyebrow")}</div>
            <h2 id="distingue-t" className="h2">{t("pillars.title")}</h2>
          </div>
          <div className="g3">
            {PILLARS.map((p) => {
              const title = t(`pillars.${p.key}Title`);
              const open = () => setDoc({ title: t(`pillars.${p.key}Doc`), pages: [...p.pages] });
              return (
                <article key={p.key} className="pil" onClick={open}>
                  <EditableImage
                    slot={`about.pillars.${p.key}`}
                    src={p.img}
                    alt={t(`pillars.${p.key}Alt`)}
                    loading="lazy"
                    style={{ objectPosition: p.pos, transformOrigin: p.pos }}
                  />
                  <div className="sh" />
                  <span className="tag">{p.key === "families" ? t("pillars.familiesTag", { count: families }) : t(`pillars.${p.key}Tag`)}</span>
                  <div className="bd">
                    <b />
                    <h3>{title}</h3>
                    <p>{t(`pillars.${p.key}Text`)}</p>
                    <button
                      type="button"
                      className="rd"
                      onClick={(e) => {
                        e.stopPropagation();
                        open();
                      }}
                    >
                      {t("pillars.read")} <span aria-hidden="true">→</span>
                      <span className="sr-only">: {title}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>
    ),
    // ---------- Referencias ----------
    // Sin referencias visibles la sección no se pinta (salvo en el modo edición)
    refs: refCards.length === 0 && !editing ? null : (
      <section className="ab-refs" aria-labelledby="referencias-t">
        <div className="wrap ab-refs-in">
          <div className="ab-head ab-head-c">
            <div className="eyebrow">{t("refs.eyebrow")}</div>
            <h2 id="referencias-t" className="h2">{t("refs.title")}</h2>
          </div>
          {editing && references && (
            <p className="ab-refs-edit" data-onp-ui="1">
              <Link href="/admin/referencias" prefetch={false}>
                ✎ Las referencias se cambian en el panel: Contenido → Referencias
              </Link>
            </p>
          )}
          <div className="rg">
            {refCards.map((r) => (
              <button
                key={r.id}
                type="button"
                className="rc"
                aria-label={t("refs.open", { title: r.title })}
                onClick={() => setDoc({ title: r.doc, pages: [r.img] })}
              >
                <span className={`ri${r.fit ? " fit" : ""}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.img} alt={r.alt} loading="lazy" style={{ objectPosition: `50% ${r.y}%` }} />
                </span>
                <span className="rb">
                  {r.tag && <span className="rt">{r.tag}</span>}
                  {r.stars > 0 && (
                    <span className="rs" role="img" aria-label={r.stars === 5 ? t("refs.stars") : t("refs.starsN", { n: r.stars })}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star key={n} off={n > r.stars} />
                      ))}
                    </span>
                  )}
                  <strong>{r.title}</strong>
                  {r.text && <span className="rx">{r.text}</span>}
                  <em>{t("refs.tap")}</em>
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>
    ),
    // ---------- Visítanos ----------
    visit: (
      <section className="ab-visit" aria-labelledby="visitanos-t">
        <div className="wrap ab-visit-in">
          <div className="ab-visit-pic">
            <EditableImage slot="about.visit" src={`${HOME_IMG}/promo-perfil.jpg`} alt={t("visit.alt")} loading="lazy" />
          </div>
          <div className="ab-visit-txt">
            <div className="eyebrow">{t("visit.eyebrow")}</div>
            <h2 id="visitanos-t" className="h2">{t("visit.title")}</h2>
            <p>{contact.fullAddress}</p>
            <p>{tSite("footer.hours")}</p>
            <EditableLink slot="about.visit.cta" className="btn btn-gold" href={contact.mapsUrl} target="_blank" rel="noopener noreferrer">
              {t("visit.cta")}
            </EditableLink>
          </div>
        </div>
      </section>
    ),
  };

  return (
    <div className="on-site on-about">
      <OrderedSections slots={sections} blocks={blocks} />

      {doc && <DocViewer doc={doc} onClose={closeDoc} />}
    </div>
  );
}
