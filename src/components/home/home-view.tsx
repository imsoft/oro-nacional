"use client";

import { useCallback, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { useBroquelCartStore } from "@/stores/broquel-cart-store";
import { formatMxn } from "@/lib/broquel-catalog/cart";
import { DEFAULT_PAIR_DISCOUNT_TIERS } from "@/lib/broquel-catalog/discounts";
import { digitalCatalogPdfUrl, packagePdfUrl, upcomingPdfUrl } from "@/lib/broquel-catalog/pdfs";
import type { BroquelCatalog, BroquelModel } from "@/lib/broquel-catalog/types";
import { AvisameForm } from "@/components/broquel-catalog/avisame-form";
import { ZoomViewer, type ZoomPhoto } from "@/components/broquel-catalog/zoom-viewer";
import { useSalesPaused } from "@/contexts/sales-status-context";
import { OrderedSections } from "@/components/site-editor/ordered-sections";
import { EditableImage, EditableLink, useSiteImageSrc } from "@/components/site-editor/site-media";
import { defaultSections, toSlots, type SectionSlot } from "@/lib/site-content/sections";

const IMG = "/rediseno/inicio";

/** Modelo de ejemplo de la escala de descuentos y su precio de respaldo (diseño). */
const EXAMPLE_CODE = "BR-2";
const EXAMPLE_FALLBACK = 377;

/**
 * Fotos de «Así se ven en la modelo» (lookDef del diseño): tamaño de la
 * celda, posición y acercamiento de la foto, clave del modelo y precio de
 * respaldo si el catálogo no trae precio.
 */
const LOOKS = [
  { cls: "t4", n: 1, pos: "50% 45%", zoom: 1.25, origin: "55% 48%", code: "BF-VI2", fallback: 762 },
  { cls: "t4", n: 2, pos: "50% 40%", zoom: 1.25, origin: "55% 45%", code: "BR-B3", fallback: 453 },
  { cls: "t4", n: 3, pos: "50% 50%", zoom: 1.7, origin: "50% 49%", code: "BF-CR1", fallback: 571 },
  { cls: "t5", n: 4, pos: "50% 55%", zoom: 1, origin: "50% 55%", code: "BR-CO3", fallback: 499 },
  { cls: "t4", n: 5, pos: "40% 45%", zoom: 1, origin: "50% 50%", code: "BR-CU4", fallback: 472 },
  { cls: "t3", n: 6, pos: "50% 50%", zoom: 1, origin: "50% 50%", code: "BA-M1", fallback: 712 },
] as const;

/** Acercamiento de las fotos de la galería al pasar el cursor (Z del diseño). */
const HOVER_ZOOM = 2.4;

const Svg = ({ size = 22, sw = 1.6, children }: { size?: number; sw?: number; children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

const IconClock = () => (<Svg><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>);
const IconShield = ({ size, sw }: { size?: number; sw?: number }) => (<Svg size={size} sw={sw}><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" /><path d="m9 12 2 2 4-4" /></Svg>);
const IconTruck = ({ size, sw }: { size?: number; sw?: number }) => (<Svg size={size} sw={sw}><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></Svg>);
const IconStore = () => (<Svg><path d="M4 9h16l-1.2-4.2a1 1 0 0 0-1-.8H6.2a1 1 0 0 0-1 .8z" /><path d="M5 9v10h14V9" /><path d="M10 19v-5h4v5" /></Svg>);
const IconBox = () => (<Svg size={26} sw={1.7}><path d="M3 8.5 12 4l9 4.5v8L12 21l-9-4.5z" /><path d="M3 8.5 12 13l9-4.5M12 13v8" /></Svg>);
const IconStar = () => (<Svg size={26} sw={1.7}><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8L3.5 9.7l5.9-.9z" transform="translate(0 .5)" /></Svg>);
const IconDoc = () => (<Svg size={26} sw={1.7}><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M10 12h5M10 15.5h5" /></Svg>);
const IconDownload = () => (<Svg><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M12 11v6m-3-3 3 3 3-3" /></Svg>);
const IconMedal = () => (<Svg size={28} sw={1.5}><circle cx="12" cy="9" r="5" /><path d="m9 13.5-1.5 7L12 18l4.5 2.5-1.5-7" /></Svg>);
const IconCard = () => (<Svg size={28} sw={1.5}><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="M3 10h18M7 15h4" /></Svg>);

/** Inicio del rediseño 2026 (Main.dc.html). Los precios llegan calculados del servidor. */
const DEFAULT_SLOTS = toSlots(defaultSections("home"), false);

export function HomeView({
  catalog,
  sections = DEFAULT_SLOTS,
}: {
  catalog: BroquelCatalog;
  /** Orden y visibilidad de las secciones (getSectionSlots("home")) */
  sections?: SectionSlot[];
}) {
  const t = useTranslations("home");
  const tSite = useTranslations("site");
  const locale = useLocale();
  const addPackage = useBroquelCartStore((s) => s.addPackage);
  const salesPaused = useSalesPaused();
  const tSales = useTranslations("sales");
  const [zoom, setZoom] = useState<ZoomPhoto | null>(null);
  const closeZoom = useCallback(() => setZoom(null), []);

  const nameOf = (m: BroquelModel) => (locale === "en" ? m.nameEn || m.name : m.name);

  const { byCode, disponibles, proximos, families } = useMemo(() => {
    const disp = catalog.families.flatMap((f) => f.disponibles);
    const prox = catalog.families.flatMap((f) => f.proximos);
    return {
      byCode: new Map(disp.map((m) => [m.code, m])),
      disponibles: disp,
      proximos: prox,
      families: catalog.families.filter((f) => f.disponibles.length > 0).length,
    };
  }, [catalog]);

  const hasUpcoming = proximos.length > 0;
  const upcomingNames = proximos.map(nameOf);
  const namesText =
    upcomingNames.length > 1
      ? `${upcomingNames.slice(0, -1).join(", ")} ${t("board.and")} ${upcomingNames[upcomingNames.length - 1]}`
      : upcomingNames.join("");

  const exampleBase = byCode.get(EXAMPLE_CODE)?.pricePerPair ?? EXAMPLE_FALLBACK;
  // Escala del servidor (editable en el panel), de menor a mayor descuento.
  // Antes del primer escalón va el menudeo (sin descuento).
  const ascending = catalog.discountTiers ?? DEFAULT_PAIR_DISCOUNT_TIERS;
  const steps = ascending[0]?.minPairs === 1 ? [...ascending] : [{ minPairs: 1, percent: 0 }, ...ascending];
  const tiers = steps.map((tier, i) => {
    const next = steps[i + 1];
    return {
      key: tier.minPairs,
      pct: tier.percent === 0 ? "—" : `${tier.percent}%`,
      h: 24 + tier.percent * 4,
      range: next
        ? t("promo.rangeSpan", { from: tier.minPairs, to: next.minPairs - 1 })
        : t("promo.rangeUp", { from: tier.minPairs }),
      list: tier.percent === 0 ? t("promo.retail") : t("promo.list", { n: steps.length - i }),
      price: formatMxn(exampleBase * (1 - tier.percent / 100)),
    };
  });

  // Acercamiento que sigue al cursor en la galería (solo con mouse). Se aplica
  // directo al elemento, como en el diseño, para no volver a pintar la página.
  const onTileMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const w = e.currentTarget.querySelector<HTMLElement>(".zw");
    if (!w) return;
    const r = e.currentTarget.getBoundingClientRect();
    w.style.transformOrigin = `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}% ${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`;
    w.style.transform = `scale(${HOVER_ZOOM})`;
  };
  const onTileLeave = (e: MouseEvent<HTMLDivElement>) => {
    const w = e.currentTarget.querySelector<HTMLElement>(".zw");
    if (w) w.style.transform = "scale(1)";
  };

  // Fotos de la portada (editables desde la página): la del zoom es la misma que se ve
  const imageSrc = useSiteImageSrc();
  const heroMain = imageSrc("home.hero.main", `${IMG}/hero-modelo.jpg`);
  const heroSide1 = imageSrc("home.hero.side1", `${IMG}/hero-calabaza.jpg`);
  const heroSide2 = imageSrc("home.hero.side2", `${IMG}/hero-flor.jpg`);
  const promoPic = imageSrc("home.promo", `${IMG}/promo-perfil.jpg`);

  const zoomable = (src: string, alt: string, caption = alt) => (
    <button type="button" className="zbtn" aria-label={t("gallery.openPhoto", { alt })} onClick={() => setZoom({ src, alt, caption })} />
  );

  // Secciones en el orden de Contenido → «Páginas y orden» (ver OrderedSections)
  const blocks: Record<string, ReactNode> = {
    // ---------- Portada ----------
    hero: (
      <section className="hero">
        <div className="wrap hero-in">
          <div className="hero-txt">
            <div className="eyebrow">{t("hero.eyebrow")}</div>
            <h1>
              {t("hero.titleA")} <span className="gt">{t("hero.titleB")}</span>
            </h1>
            <p className="hero-lead">{t("hero.text")}</p>
            <div className="hero-facts">
              <span>{t("hero.f1")}</span>
              <span>{t("hero.f2")}</span>
              <span>{t("hero.f3")}</span>
            </div>
          </div>
          <div className="hero-pics">
            <div className="hmos">
              <div className="hmos-main">
                <EditableImage slot="home.hero.main" src={`${IMG}/hero-modelo.jpg`} alt={t("hero.alt1")} fetchPriority="high" />
                {zoomable(heroMain, t("hero.alt1"))}
              </div>
              <div className="hmos-side">
                <EditableImage slot="home.hero.side1" src={`${IMG}/hero-calabaza.jpg`} alt={t("hero.alt2")} style={{ objectPosition: "50% 70%" }} />
                {zoomable(heroSide1, t("hero.alt2"))}
              </div>
              <div className="hmos-side">
                <EditableImage slot="home.hero.side2" src={`${IMG}/hero-flor.jpg`} alt={t("hero.alt3")} style={{ objectPosition: "60% 55%" }} />
                {zoomable(heroSide2, t("hero.alt3"))}
              </div>
            </div>
          </div>
        </div>
      </section>
    ),
    // ---------- Tablero de avisos ----------
    avisos: (
      <section id="avisos" className="board" aria-labelledby="avisos-t">
        <div className="wrap board-in">
          <div className="sec-head">
            <div>
              <div className="eyebrow">{t("board.eyebrow")}</div>
              <h2 id="avisos-t" className="h2">{t("board.title")}</h2>
            </div>
          </div>
          <div className="board-row">
            {hasUpcoming && (
              <article id="invierno-aviso" className="wnotice">
                <div className="wnotice-pic">
                  <EditableImage slot="home.board.winter" src={`${IMG}/hero-flor.jpg`} alt={t("hero.alt3")} loading="lazy" />
                </div>
                <div className="wnotice-txt">
                  <span className="chipk">{t("board.winterChip")}</span>
                  <h3>{t("board.winterTitle")}</h3>
                  <p>{t("board.winterText", { count: proximos.length, names: namesText })}</p>
                  <div>
                    <EditableLink slot="home.board.winterCta" className="btn btn-ghost" href="#invierno">{t("board.winterCta")}</EditableLink>
                  </div>
                </div>
              </article>
            )}
            <div className="avisos">
              <EditableLink slot="home.board.a1" className="aviso" href="#paquetes">
                <span className="chipk">{t("board.a1Chip")}</span>
                <span className="avt">{t("board.a1Title")}</span>
                <span className="avd">{t("board.a1Text")}</span>
                <span className="avl">{t("board.a1Link")}</span>
              </EditableLink>
              <EditableLink slot="home.board.a2" className="aviso" href="#promo">
                <span className="chipk">{t("board.a2Chip")}</span>
                <span className="avt">{t("board.a2Title")}</span>
                <span className="avd">{t("board.a2Text")}</span>
                <span className="avl">{t("board.a2Link")}</span>
              </EditableLink>
              <EditableLink slot="home.board.a3" className="aviso" href="#descargas">
                <span className="chipk">{t("board.a3Chip")}</span>
                <span className="avt">{t("board.a3Title")}</span>
                <span className="avd">{t("board.a3Text")}</span>
                <span className="avl">{t("board.a3Link")}</span>
              </EditableLink>
            </div>
          </div>
          <div className="g4 infos">
            <div className="info">
              <div className="whyi sm"><IconClock /></div>
              <div><strong>{t("board.i1Title")}</strong><span>{tSite("footer.hours")}</span></div>
            </div>
            <div className="info">
              <div className="whyi sm"><IconShield /></div>
              <div><strong>{t("board.i2Title")}</strong><span>{t("board.i2Text")}</span></div>
            </div>
            <div className="info">
              <div className="whyi sm"><IconTruck /></div>
              <div><strong>{t("board.i3Title")}</strong><span>{t("board.i3Text")}</span></div>
            </div>
            <div className="info hl">
              <div className="whyi sm"><IconStore /></div>
              <div><strong>{t("board.i4Title")}</strong><span>{t("board.i4Text")}</span></div>
            </div>
          </div>
        </div>
      </section>
    ),
    // ---------- Paquetes listos ----------
    paquetes: (
      <section id="paquetes" className="sec" aria-labelledby="paquetes-t">
        <div className="wrap sec-in">
          <div className="sec-head pkhead">
            <div>
              <div className="eyebrow">{t("packages.eyebrow")}</div>
              <h2 id="paquetes-t" className="h2">{t("packages.title")}</h2>
            </div>
          </div>
          <div className="pkfeat">
            <div><span className="pkfeat-i"><IconBox /></span><div><strong>{t("packages.f1Title")}</strong><span>{t("packages.f1Text")}</span></div></div>
            <div><span className="pkfeat-i"><IconStar /></span><div><strong>{t("packages.f2Title")}</strong><span>{t("packages.f2Text")}</span></div></div>
            <div><span className="pkfeat-i"><IconDoc /></span><div><strong>{t("packages.f3Title")}</strong><span>{t("packages.f3Text")}</span></div></div>
          </div>
          <div className="pkg5">
            {catalog.packages.map((p) => {
              const alt = t("packages.alt", { pairs: p.pairs });
              const price = formatMxn(p.price);
              return (
                <article key={p.pairs} className="pk">
                  <div
                    className={p.photo ? "pk-ph" : "pk-ph pk-ph-empty"}
                    {...(p.photo ? {} : { role: "img", "aria-label": alt })}
                  >
                    {!p.photo && (
                      <>
                        <span className="pk-ph-num" aria-hidden="true">
                          {p.pairs}
                        </span>
                        <span className="pk-ph-unit" aria-hidden="true">
                          {t("packages.placeholderUnit")}
                        </span>
                      </>
                    )}
                    {p.photo && (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.photo} alt={alt} loading="lazy" />
                        <button
                          type="button"
                          className="zbtn"
                          aria-label={t("packages.openPhoto", { alt })}
                          onClick={() => setZoom({ src: p.photo ?? "", alt, caption: t("packages.zoomCaption", { pairs: p.pairs, price }) })}
                        />
                      </>
                    )}
                    <span className="pk-badge">{t("packages.badge", { list: p.list, discount: p.discount })}</span>
                  </div>
                  <div className="pk-bd">
                    <h3>{t("packages.name", { pairs: p.pairs })}</h3>
                    {catalog.pricesAvailable && (
                      <>
                        <span className="gt pk-pr">{price}</span>
                        <span className="pk-pp">{t("packages.perPair", { price: formatMxn(p.price / p.pairs) })}</span>
                      </>
                    )}
                    <span className="pk-meta">{t("packages.meta", { models: p.models, pairs: p.pairs })}</span>
                    <span className="pk-box">{t("packages.box")}</span>
                    <div className="pk-act">
                      {salesPaused ? (
                        <span className="btn pk-out" aria-disabled="true">{tSales("outOfStock")}</span>
                      ) : (
                        <Link className="btn btn-gold" href="/catalog#paquetes" onClick={() => addPackage(String(p.pairs))}>
                          {t("packages.cta")}
                        </Link>
                      )}
                      <a className="pk-pdf" href={packagePdfUrl(p.pairs, locale)} target="_blank" rel="noopener">
                        {t("packages.pdf")}
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          <article id="paquete-personalizado" className="pkcustom">
            <div className="pkcustom-pics" aria-hidden="true">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`${IMG}/personalizado-${n}.jpg`} alt="" loading="lazy" />
                </div>
              ))}
            </div>
            <div className="pkcustom-txt">
              <span className="pkcustom-tag">{t("packages.customChip")}</span>
              <h3>{t("packages.customTitle")}</h3>
              <p>{t("packages.customText")}</p>
            </div>
            <div className="pkcustom-cta">
              <EditableLink slot="home.packages.customCta" className="btn btn-gold" href="/catalog#personalizado">{t("packages.customCta")}</EditableLink>
              <span>{t("packages.customNote")}</span>
            </div>
          </article>
        </div>
      </section>
    ),
    // ---------- Promoción por pares ----------
    promo: (
      <section id="promo" className="sec" aria-labelledby="promo-t">
        <div className="wrap sec-in promo-in">
          <div className="promo-pic">
            <EditableImage slot="home.promo" src={`${IMG}/promo-perfil.jpg`} alt={t("promo.alt")} loading="lazy" />
            {zoomable(promoPic, t("promo.alt"))}
          </div>
          <div className="promo">
            <div className="promo-head">
              <div className="eyebrow">{t("promo.eyebrow")}</div>
              <h2 id="promo-t" className="h2">{t("promo.title")}</h2>
              <p>{t("promo.text", { price: formatMxn(exampleBase) })}</p>
            </div>
            <div className="trow">
              {tiers.map((tier) => (
                <div key={tier.key} className="tcol">
                  <div className="gt tpct">{tier.pct}</div>
                  <div className="tbar" style={{ height: tier.h }} />
                  <div className="tlbl">
                    <strong>{tier.range}</strong>
                    <br />
                    <span>{tier.list}</span>
                  </div>
                  <div className="tprice">
                    {tier.price}
                    <small>{t("promo.perPair")}</small>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    ),
    // ---------- Descargas ----------
    descargas: (
      <section id="descargas" className="dls" aria-labelledby="descargas-t">
        <div className="wrap sec-in">
          <div className="dls-head">
            <div className="eyebrow">{t("downloads.eyebrow")}</div>
            <h2 id="descargas-t" className="h2">{t("downloads.title")}</h2>
            <p>{t("downloads.text")}</p>
          </div>
          <div className="dls-row">
            <div className="dcat">
              <div className="dcat-cover">
                <EditableImage slot="home.downloads.cover" src={`${IMG}/portada-catalogo.jpg`} alt={t("downloads.coverAlt")} loading="lazy" />
              </div>
              <div className="dcat-txt">
                <span className="chipk">{t("downloads.catChip", { count: disponibles.length })}</span>
                <h3>{t("downloads.catTitle")}</h3>
                <p>{t("downloads.catText")}</p>
                <a className="btn btn-gold" href={digitalCatalogPdfUrl(locale)} target="_blank" rel="noopener">
                  {t("downloads.catCta")}
                </a>
              </div>
            </div>
            <div className="dmore">
              <div className="dmore-t">{t("downloads.more")}</div>
              {catalog.packages.map((p) => (
                <div key={p.pairs} className="dl">
                  <div className="whyi sm"><IconDownload /></div>
                  <div>
                    <strong>{t("downloads.pkName", { pairs: p.pairs })}</strong>
                    <span>{t("downloads.pkText", { models: p.models })}</span>
                  </div>
                  <a href={packagePdfUrl(p.pairs, locale)} target="_blank" rel="noopener" aria-label={`${t("downloads.pdf")} · ${t("downloads.pkName", { pairs: p.pairs })}`}>
                    {t("downloads.pdf")}
                  </a>
                </div>
              ))}
              {hasUpcoming && (
                <div className="dl hl">
                  <div className="whyi sm"><IconDownload /></div>
                  <div>
                    <strong>{t("downloads.winterName")}</strong>
                    <span>{t("downloads.winterText", { count: proximos.length })}</span>
                  </div>
                  <a href={upcomingPdfUrl(locale)} target="_blank" rel="noopener" aria-label={`${t("downloads.pdf")} · ${t("downloads.winterName")}`}>
                    {t("downloads.pdf")}
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    ),
    // ---------- Así se ven en la modelo ----------
    looks: (
      <section className="sec" aria-labelledby="looks-t">
        <div className="wrap sec-in">
          <div className="sec-head">
            <div>
              <div className="eyebrow">{t("gallery.eyebrow")}</div>
              <h2 id="looks-t" className="h2">{t("gallery.title")}</h2>
            </div>
            <p>{t("gallery.text")}</p>
          </div>
          <div className="gal">
            {LOOKS.map((l) => {
              const m = byCode.get(l.code);
              const alt = t(`gallery.l${l.n}` as "gallery.l1");
              const src = imageSrc(`home.looks.${l.n}`, `${IMG}/look-${l.n}.jpg`);
              const price = formatMxn(m?.pricePerPair ?? l.fallback);
              const name = m ? nameOf(m) : l.code;
              return (
                <div key={l.n} className={`tile ${l.cls}`} onMouseMove={onTileMove} onMouseLeave={onTileLeave}>
                  <div className="zw">
                    <EditableImage
                      slot={`home.looks.${l.n}`}
                      src={`${IMG}/look-${l.n}.jpg`}
                      alt={alt}
                      loading="lazy"
                      style={{ objectPosition: l.pos, transform: `scale(${l.zoom})`, transformOrigin: l.origin }}
                    />
                  </div>
                  <button
                    type="button"
                    className="zbtn"
                    aria-label={t("gallery.openPhoto", { alt })}
                    onClick={() => setZoom({ src, alt, caption: `${l.code} · ${name} · ${t("gallery.perPair", { price })}` })}
                  />
                  <span className="tile-see" aria-hidden="true">&#10530; {t("gallery.seePhoto")}</span>
                  <Link href={`/catalog#${encodeURIComponent(l.code)}`} className="tile-tag">
                    <div className="panel">
                      {m?.photo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.photo} alt={name} loading="lazy" />
                      )}
                    </div>
                    <div>
                      <div className="tile-code">{l.code}</div>
                      <div className="tile-name">{name}</div>
                      <div className="tile-price">{t("gallery.perPair", { price })}</div>
                    </div>
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    ),
    // ---------- Invierno: próximos modelos ----------
    invierno: hasUpcoming ? (
      <section id="invierno" className="sec" aria-labelledby="invierno-t">
        <div className="wrap sec-in">
          <div className="sec-head whead">
            <div>
              <div className="eyebrow">{t("winter.eyebrow")}</div>
              <h2 id="invierno-t" className="h2">{t("winter.title")}</h2>
              <p>{t("winter.text")}</p>
              <div className="wchips">
                <span className="chipk">{t("winter.chip1")}</span>
                <span className="chipk">{t("winter.chipN", { count: proximos.length })}</span>
                <span className="chipk">{t("winter.chipF", { count: families })}</span>
              </div>
            </div>
            <div>
              <EditableLink slot="home.winter.cta" className="btn btn-ghost" href="/catalog?tab=proximos">{t("winter.cta")}</EditableLink>
            </div>
          </div>
          <AvisameForm idPrefix="avh" variant="home" />
          <div className="g6">
            {proximos.slice(0, 12).map((m) => {
              const name = nameOf(m);
              return (
                <button
                  key={m.code}
                  type="button"
                  className="pxcard"
                  aria-label={t("winter.open", { name })}
                  onClick={() =>
                    setZoom({ src: m.photoFull || m.photo || "", alt: name, caption: t("winter.zoomCaption", { name }) })
                  }
                >
                  {m.photo && (
                    <span className="pxim">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.photo} alt={name} loading="lazy" />
                    </span>
                  )}
                  <div>
                    <strong>{name}</strong>
                    <span className="pxsoon">{t("winter.soon")}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    ) : null,
    // ---------- ¿Por qué comprar? ----------
    whys: (
      <section className="whys" aria-labelledby="why-t">
        <div className="wrap sec-in">
          <div className="whys-head">
            <div className="eyebrow">{t("why.eyebrow")}</div>
            <h2 id="why-t" className="h2">{t("why.title")}</h2>
            <p>{t("why.text")}</p>
          </div>
          <div className="g4">
            <div className="why">
              <div className="whyi"><IconShield size={28} sw={1.5} /></div>
              <h3>{t("why.w1Title")}</h3>
              <p>{t("why.w1Text")}</p>
              <span className="chipk">{t("why.w1Chip")}</span>
            </div>
            <div className="why">
              <div className="whyi"><IconTruck size={28} sw={1.5} /></div>
              <h3>{t("why.w2Title")}</h3>
              <p>{t("why.w2Text")}</p>
              <span className="chipk">{t("why.w2Chip")}</span>
            </div>
            <div className="why">
              <div className="whyi"><IconMedal /></div>
              <h3>{t("why.w3Title")}</h3>
              <p>{t("why.w3Text")}</p>
              <span className="chipk">{t("why.w3Chip")}</span>
            </div>
            <div className="why">
              <div className="whyi"><IconCard /></div>
              <h3>{t("why.w4Title")}</h3>
              <p>{t("why.w4Text")}</p>
              <span className="chipk">{t("why.w4Chip")}</span>
            </div>
          </div>
        </div>
      </section>
    ),
  };

  return (
    <div className="on-site on-home">
      <OrderedSections slots={sections} blocks={blocks} />

      {zoom && <ZoomViewer photo={zoom} onClose={closeZoom} />}
    </div>
  );
}
