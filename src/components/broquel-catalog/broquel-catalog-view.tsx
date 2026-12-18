"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useBroquelCartStore, type CustomPackSize } from "@/stores/broquel-cart-store";
import { customPackSizes } from "@/lib/broquel-catalog/order";
import { applyDiscount, DEFAULT_PAIR_DISCOUNT_TIERS, firstDiscountPairs } from "@/lib/broquel-catalog/discounts";
import {
  displayDiscount,
  formatMxn,
  summarizeCart,
  whatsAppOrderMessage,
  type CartModelInfo,
  type PackageVariant,
} from "@/lib/broquel-catalog/cart";
import type { BroquelCatalog, BroquelFamily, BroquelModel, BroquelPackage } from "@/lib/broquel-catalog/types";
import { getWhatsAppHref } from "@/lib/whatsapp";
import { useSiteContact } from "@/contexts/site-contact-context";
import { EarGradients, EarViewer } from "./ear-viewer";
import { ZoomViewer, type ZoomPhoto } from "./zoom-viewer";
import { useSalesPaused } from "@/contexts/sales-status-context";
import { CartDrawer, CartTab } from "./cart-drawer";
import { AvisameForm } from "./avisame-form";
import { digitalCatalogPdfUrl, packagePdfUrl, upcomingPdfUrl } from "@/lib/broquel-catalog/pdfs";

type Vista = "disp" | "prox";

/** Filtros de «Diseño» del diseño (TAGS): se buscan en el nombre en español. */
const DESIGN_TAGS: ReadonlyArray<[string, RegExp]> = [
  ["heart", /coraz/i],
  ["beads", /bolit/i],
  ["diamond", /diamant/i],
  ["stone", /piedra/i],
  ["pearl", /perla/i],
  ["3d", /3d/i],
  ["florentine", /florentino/i],
  ["enamel", /esmalt/i],
  ["mini", /mini/i],
];


/** true cuando el carrito ya se leyó de localStorage (evita diferencias con el HTML del servidor). */
function useCartHydrated(): boolean {
  return useSyncExternalStore(
    (onChange) => useBroquelCartStore.persist.onFinishHydration(onChange),
    () => useBroquelCartStore.persist.hasHydrated(),
    () => false
  );
}

/** Foto del paquete con el zoom que sigue al cursor (_zoomAll del diseño, solo con mouse). */
/** Recuadro en lugar de la foto de un paquete que no tiene (paquetes creados en el panel). */
function PackagePlaceholder({ pairs, unit, alt, badge }: { pairs: number; unit: string; alt: string; badge: string }) {
  return (
    <div className="pkph pkph-empty" role="img" aria-label={alt}>
      <span className="pkph-num" aria-hidden="true">
        {pairs}
      </span>
      <span className="pkph-unit" aria-hidden="true">
        {unit}
      </span>
      <span className="pkbadge">{badge}</span>
    </div>
  );
}

function PackagePhoto({ src, alt, onOpen, openLabel, badge }: { src: string; alt: string; onOpen: () => void; openLabel: string; badge: string }) {
  const [origin, setOrigin] = useState<string | null>(null);
  const finePointer = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  return (
    <div
      className="pkph"
      onMouseMove={(e) => {
        if (!finePointer()) return;
        const r = e.currentTarget.getBoundingClientRect();
        setOrigin(`${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}% ${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
      }}
      onMouseLeave={() => setOrigin(null)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        style={origin ? { transform: "scale(2.2)", transformOrigin: origin, transition: "transform .35s ease-out" } : { transition: "transform .35s ease-out" }}
      />
      <button type="button" className="pkph-btn" aria-label={openLabel} onClick={onOpen} />
      <span className="pkbadge">{badge}</span>
    </div>
  );
}

/** Campo de pares de una tarjeta: se edita libre y se aplica al salir (onChange del diseño). */
function PairsInput({ code, value, label }: { code: string; value: number; label: string }) {
  const setPairs = useBroquelCartStore((s) => s.setPairs);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = parseInt(draft.replace(/\D/g, ""), 10);
    setPairs(code, Number.isNaN(v) ? 0 : v);
    setDraft(null);
  };
  return (
    <input
      className="qn"
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      aria-label={label}
      value={draft ?? String(value)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

export function BroquelCatalogView({ catalog }: { catalog: BroquelCatalog }) {
  const t = useTranslations("bcat");
  const tSales = useTranslations("sales");
  const locale = useLocale();
  // Teléfono y dirección de Configuración (site-contact.ts de respaldo)
  const contact = useSiteContact();
  const en = locale === "en";

  // ---------- Carrito ----------
  const hydrated = useCartHydrated();
  const storeQty = useBroquelCartStore((s) => s.qty);
  const storePack = useBroquelCartStore((s) => s.pack);
  const storePkgs = useBroquelCartStore((s) => s.pkgs);
  const cartOpen = useBroquelCartStore((s) => s.open);
  const setCartOpen = useBroquelCartStore((s) => s.setOpen);
  const toggleCart = useBroquelCartStore((s) => s.toggleOpen);
  const setPack = useBroquelCartStore((s) => s.setPack);
  const addPair = useBroquelCartStore((s) => s.addPair);
  const removePair = useBroquelCartStore((s) => s.removePair);
  const addPackage = useBroquelCartStore((s) => s.addPackage);
  // Ventas en pausa (Configuración): «Sin existencia» en lugar de agregar
  const salesPaused = useSalesPaused();
  const qty = useMemo(() => (hydrated ? storeQty : {}), [hydrated, storeQty]);
  const pack: CustomPackSize = hydrated ? storePack : 0;
  const pkgs = useMemo(() => (hydrated ? storePkgs : {}), [hydrated, storePkgs]);

  // ---------- Estado de la vista ----------
  // ?tab=proximos abre la pestaña de próximos (enlaces del pie y del inicio).
  // Se lee también al cambiar la URL estando ya en el catálogo.
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const wantsCart = searchParams.get("carrito") === "1";
  const [vista, setVista] = useState<Vista>(tabParam === "proximos" ? "prox" : "disp");
  const [seenTab, setSeenTab] = useState(tabParam);
  const [fam, setFam] = useState("ALL");
  if (tabParam !== seenTab) {
    // Ajuste durante el render (patrón de React para estado derivado de props)
    setSeenTab(tabParam);
    if (tabParam === "proximos" || tabParam === "disponibles") {
      setVista(tabParam === "proximos" ? "prox" : "disp");
      setFam("ALL");
    }
  }
  const [q, setQ] = useState("");
  const [dis, setDis] = useState("ALL");
  const [pminSel, setPminSel] = useState<number | null>(null);
  const [pmaxSel, setPmaxSel] = useState<number | null>(null);
  const [soloMed, setSoloMed] = useState(false);
  const [fopen, setFopen] = useState(false);
  const [earIdx, setEarIdx] = useState<Record<string, number>>({});
  const [earHidden, setEarHidden] = useState<Record<string, boolean>>({});
  const [zoom, setZoom] = useState<ZoomPhoto | null>(null);
  const closeZoom = useCallback(() => setZoom(null), []);

  // Al llegar con ?tab=proximos, lleva la vista a las pestañas
  useEffect(() => {
    if (tabParam !== "proximos") return;
    const id = requestAnimationFrame(() =>
      document.getElementById("vista-tabs")?.scrollIntoView({ block: "center" })
    );
    return () => cancelAnimationFrame(id);
  }, [tabParam]);

  // ?carrito=1 (botón «Carrito» de otras páginas) abre el panel y se quita de la URL
  useEffect(() => {
    if (!wantsCart) return;
    setCartOpen(true);
    const params = new URLSearchParams(window.location.search);
    params.delete("carrito");
    const qs = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash);
  }, [wantsCart, setCartOpen]);

  // El panel del carrito se cierra al salir del catálogo
  useEffect(() => () => setCartOpen(false), [setCartOpen]);

  // ---------- Datos ----------
  const modelName = useCallback((m: BroquelModel) => (en ? m.nameEn || m.name : m.name), [en]);
  const famName = (f: BroquelFamily) => (en ? f.nameEn || f.name : f.name);
  const packDiscount = useMemo(() => {
    // Descuento de cada tamaño, también de los paquetes quitados de la tienda (paquete personalizado)
    const byPairs = new Map<number, number>(
      Object.entries(catalog.packDiscounts ?? {}).map(([pairs, d]) => [Number(pairs), d])
    );
    for (const p of catalog.packages) byPairs.set(p.pairs, p.discount);
    return (pairs: number) => byPairs.get(pairs) ?? 0;
  }, [catalog.packages, catalog.packDiscounts]);
  // Opciones del paquete personalizado: pedido libre y los tamaños de los paquetes de la tienda
  const packSizes = useMemo(() => customPackSizes(catalog), [catalog]);

  const isDisp = vista === "disp";
  const families = useMemo(() => {
    if (isDisp) return catalog.families.filter((f) => f.disponibles.length > 0);
    return catalog.families
      .filter((f) => f.proximos.length > 0)
      .sort((a, b) => (a.sortProximos ?? 9999) - (b.sortProximos ?? 9999));
  }, [catalog.families, isDisp]);
  const modelsOf = useCallback((f: BroquelFamily) => (isDisp ? f.disponibles : f.proximos), [isDisp]);
  const all = useMemo(() => families.flatMap((f) => modelsOf(f)), [families, modelsOf]);

  const availableModels = useMemo(() => {
    const map = new Map<string, CartModelInfo>();
    for (const f of catalog.families) {
      for (const m of f.disponibles) map.set(m.code, { code: m.code, name: modelName(m), price: m.pricePerPair });
    }
    return map;
  }, [catalog.families, modelName]);

  const variants = useMemo(() => {
    const map = new Map<string, PackageVariant>();
    for (const p of catalog.packages) map.set(String(p.pairs), { key: String(p.pairs), pairs: p.pairs, option: 0, price: p.price, withBox: p.withBox });
    return map;
  }, [catalog.packages]);

  // Modelos o paquetes guardados que ya no están a la venta salen del carrito
  const prune = useBroquelCartStore((s) => s.prune);
  useEffect(() => {
    if (!hydrated) return;
    prune(new Set(availableModels.keys()), new Set(variants.keys()), new Set(packSizes));
  }, [hydrated, prune, availableModels, variants, packSizes]);

  // Escala por pares del servidor (editable en el panel)
  const tiers = catalog.discountTiers ?? DEFAULT_PAIR_DISCOUNT_TIERS;
  const summary = useMemo(
    () => summarizeCart({ qty, pack, pkgs }, availableModels, variants, packDiscount, tiers),
    [qty, pack, pkgs, availableModels, variants, packDiscount, tiers]
  );
  const total = summary.customPairs;
  const cartPairs = summary.packagePairs + total;
  const cap = pack || Infinity;
  const plusOk = total < cap;

  // Descuento que muestran las tarjetas y el filtro de precio
  const dCard = displayDiscount(pack, total, packDiscount, tiers);
  const finP = useCallback((p: number) => applyDiscount(p, dCard), [dCard]);

  // ---------- Filtros ----------
  const prices = all.map((m) => m.pricePerPair).filter((p): p is number => p != null).map(finP);
  const bmin = prices.length ? Math.floor(Math.min(...prices) / 10) * 10 : 250;
  const bmax = prices.length ? Math.ceil(Math.max(...prices) / 10) * 10 : 1000;
  const pmin = pminSel === null ? bmin : Math.min(Math.max(pminSel, bmin), bmax - 10);
  const pmax = pmaxSel === null ? bmax : Math.max(Math.min(pmaxSel, bmax), pmin + 10);
  const ql = q.trim().toLowerCase();
  const tagRe = (code: string) => DESIGN_TAGS.find(([k]) => k === code)?.[1];

  const pass = (m: BroquelModel, skipDis: boolean) => {
    if (ql && !`${m.code} ${m.name} ${m.nameEn ?? ""}`.toLowerCase().includes(ql)) return false;
    if (m.pricePerPair != null) {
      const p = finP(m.pricePerPair);
      if (p < pmin || p > pmax) return false;
    }
    if (soloMed && !m.measureLabel) return false;
    if (!skipDis && dis !== "ALL" && !tagRe(dis)?.test(m.name)) return false;
    return true;
  };
  const rows = all.filter((m) => pass(m, false));
  const rowSet = new Set(rows.map((m) => m.code));
  const inRows = (f: BroquelFamily) => modelsOf(f).filter((m) => rowSet.has(m.code));

  const clearFilters = () => {
    setQ("");
    setDis("ALL");
    setPminSel(null);
    setPmaxSel(null);
    setSoloMed(false);
    setFam("ALL");
  };
  const pickVista = (v: Vista) => {
    setVista(v);
    setFam("ALL");
  };

  const chips = [{ code: "ALL", label: t("filters.all"), n: rows.length }]
    .concat(families.map((f) => ({ code: f.key, label: famName(f), n: inRows(f).length })))
    .filter((c) => c.code === "ALL" || c.n > 0 || fam === c.code);

  const designChips = [{ code: "ALL", label: t("filters.all"), n: all.filter((m) => pass(m, true)).length }]
    .concat(
      DESIGN_TAGS.map(([code, re]) => ({
        code,
        label: t(`tags.${code}`),
        n: all.filter((m) => pass(m, true) && re.test(m.name)).length,
      }))
    )
    .filter((c) => c.code === "ALL" || c.n > 0 || c.code === dis);

  const fmoney = (n: number) => formatMxn(n) + (n >= 1000 ? "+" : "");
  const span = Math.max(bmax - bmin, 1);

  const sections = families.filter((f) => (fam === "ALL" || f.key === fam) && inRows(f).length > 0);

  // ---------- Barra «Tu paquete» ----------
  const dApl = pack && total === pack ? packDiscount(pack) : summary.discount;
  const falta = pack ? Math.max(pack - total, 0) : 0;
  const firstPairs = firstDiscountPairs(tiers);
  const barWidth = pack ? Math.min(100, (total / pack) * 100) : Math.min(100, (total / 90) * 100);
  const barMsg = pack
    ? total > pack
      ? t("bar.over", { n: total - pack })
      : falta === 0
        ? t("bar.complete", { d: dApl })
        : t("bar.missing", { n: falta })
    : firstPairs != null && total < firstPairs
      ? t("bar.fromMin", { n: firstPairs })
      : t("bar.current", { d: dApl });

  // ---------- WhatsApp ----------
  const waText = whatsAppOrderMessage(summary, pack, {
    greeting: t("wa.greeting"),
    packageName: (pairs, option) => t("cart.packageName", { pairs }) + (option ? ` · ${t("cart.option", { n: option })}` : ""),
    withBox: t("wa.withBox"),
    customPackHeader: (p) => t("wa.customPack", { pack: p }),
    freeOrderHeader: t("wa.freeOrder"),
    customPairsLabel: t("wa.customPairs"),
  });
  const whatsAppHref = getWhatsAppHref(contact.phone, waText);

  // ---------- Paquetes listos ----------
  const packageCard = (p: BroquelPackage) => {
    const key = String(p.pairs);
    const cnt = pkgs[key] || 0;
    const alt = t("packages.alt", { pairs: p.pairs });
    const badge = `${p.list} · ${p.discount}%`;
    return (
      <article key={p.pairs} className={`pkc${cnt > 0 ? " on" : ""}`}>
        {p.photo ? (
          <PackagePhoto
            src={p.photo}
            alt={alt}
            badge={badge}
            openLabel={t("packages.openPhoto", { alt })}
            onOpen={() =>
              setZoom({
                src: p.photo ?? "",
                alt,
                caption: t("packages.zoomCaption", { pairs: p.pairs, price: formatMxn(p.price), models: p.models }),
              })
            }
          />
        ) : (
          <PackagePlaceholder pairs={p.pairs} unit={t("packages.placeholderUnit")} alt={alt} badge={badge} />
        )}
        <div className="pkbd">
          <span className="pkn">{t("cart.packageName", { pairs: p.pairs })}</span>
          <span className="pkpr">{t("packages.from", { price: formatMxn(p.price) })}</span>
          <span className="pkpp">{t("packages.perPair", { price: formatMxn(p.price / p.pairs) })}</span>
          <span className="pkmeta">{t("packages.meta", { models: p.models, pairs: p.pairs })}</span>
          {p.withBox !== false && <span className="pkbox">{t("cart.withBox")}</span>}
          {salesPaused ? (
            <span className="pkbtn pkbtn-out" aria-disabled="true">
              {tSales("outOfStock")}
            </span>
          ) : (
            <button type="button" className="pkbtn" onClick={() => addPackage(key)}>
              {t("packages.add")}
            </button>
          )}
          {cnt > 0 && <span className="pkin">{t("packages.inCart", { count: cnt })}</span>}
          <a className="pklink" href={packagePdfUrl(p.pairs, locale)} target="_blank" rel="noopener">
            {t("packages.pdf", { option: t("packages.basic") })}
          </a>
        </div>
      </article>
    );
  };

  // ---------- Tarjeta de modelo ----------
  const modelCard = (m: BroquelModel, f: BroquelFamily, earItems: BroquelModel[], earCur: number, earOpen: boolean) => {
    const n = qty[m.code] || 0;
    const name = modelName(m);
    const ei = earItems.findIndex((x) => x.code === m.code);
    const caption = `${m.code} · ${name}`;
    const openZoom = () => setZoom({ src: m.photoFull || m.photo || "", alt: name, caption });
    const price = m.pricePerPair;
    return (
      <article key={m.code} id={isDisp ? m.code : undefined} className={`pcard2${n > 0 ? " sel" : ""}${earOpen && ei >= 0 && ei === earCur ? " ear" : ""}`}>
        <div className="pimgw">
          <button
            type="button"
            className="pimgb"
            aria-label={name}
            onClick={() => {
              // En disponibles, tocar un modelo con medida lo muestra en la oreja
              if (isDisp && ei >= 0) {
                setEarIdx((s) => ({ ...s, [f.key]: ei }));
                setEarHidden((s) => ({ ...s, [f.key]: false }));
                return;
              }
              openZoom();
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={m.photo ?? ""} alt={name} loading="lazy" />
          </button>
          <button type="button" className="pzm" aria-label={t("card.zoom", { name })} onClick={openZoom}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m15.5 15.5 5 5M10.5 8v5M8 10.5h5" />
            </svg>
          </button>
        </div>
        <div className="pcode">
          <b>{m.code}</b> · {name}
        </div>
        {isDisp && m.measureLabel && <span className="pmed">{m.measureLabel}</span>}
        {!isDisp && <span className="prx">{t("card.soon")}</span>}
        {isDisp && (
          <>
            <div className="pprice">
              {price == null ? (
                <em>{t("card.priceTbd")}</em>
              ) : (
                <>
                  {dCard > 0 && <s>{formatMxn(price)}</s>}
                  <strong>{formatMxn(dCard > 0 ? finP(price) : price)}</strong>
                </>
              )}
            </div>
            {salesPaused ? (
              <span className="qty-out">{tSales("outOfStock")}</span>
            ) : (
              <div className="qty">
                <button type="button" aria-label={t("card.minus")} className={n > 0 ? "" : "dim"} onClick={() => removePair(m.code)}>
                  −
                </button>
                <PairsInput code={m.code} value={n} label={t("card.pairs")} />
                <button type="button" aria-label={t("card.plus")} className={plusOk ? "" : "dim"} onClick={() => addPair(m.code)}>
                  +
                </button>
              </div>
            )}
          </>
        )}
      </article>
    );
  };

  const famSection = (f: BroquelFamily) => {
    const its = inRows(f);
    // En el visor: los que se pueden dibujar (forma de la familia y medida) y los que tienen foto real en la oreja
    const earItems = isDisp ? f.disponibles.filter((m) => m.earPhoto || (f.viewerShape && m.measureMm != null)) : [];
    const hasEar = earItems.length > 0;
    const earOpen = hasEar && !earHidden[f.key];
    const defIdx = Math.max(0, earItems.findIndex((m) => m.code === f.viewerDefaultCode));
    const earCur = hasEar ? Math.min(earIdx[f.key] ?? defIdx, earItems.length - 1) : -1;
    const selN = its.reduce((a, m) => a + (qty[m.code] || 0), 0);
    const countTxt = t("section.models", { count: its.length }) + (isDisp && selN > 0 ? ` · ${t("section.pairs", { count: selN })}` : "");
    return (
      <section key={f.key} className="fam-sec" aria-label={famName(f)}>
        <div className="pill">
          <h2>{famName(f)}</h2>
          {hasEar && (
            <button
              type="button"
              className="medbtn"
              aria-expanded={earOpen}
              onClick={() => setEarHidden((s) => ({ ...s, [f.key]: earOpen }))}
            >
              {earOpen ? t("section.hideEar") : t("section.showEar")}
            </button>
          )}
          <span>{countTxt}</span>
        </div>
        <div className="fam">
          {earOpen && (
            <EarViewer model={earItems[earCur]} shape={f.viewerShape ?? "bola"} numbered={f.measureUnit === "numero"} />
          )}
          <div className="g5">{its.map((m) => modelCard(m, f, earItems, earCur, earOpen))}</div>
        </div>
      </section>
    );
  };

  const steps = (["1", "2", "3"] as const).map((n) => ({ n, title: t(`steps.${n}.title`), text: t(`steps.${n}.text`) }));

  return (
    <div className="on-site on-cat">
      {/* ---------- Encabezado del catálogo ---------- */}
      <section aria-label={t("aria")}>
        <div className="cat-hero">
          <div className="wrap cat-hero-in">
            {/* El h1 lleva las dos líneas del diseño: «Broquel» y «Catálogo» */}
            <h1 className="cat-h1">
              <span className="pf">{t("hero.kicker")}</span>{" "}
              <span className="gv">{t("hero.title")}</span>
            </h1>
          </div>
        </div>
        <div className="wrap cat-tabsrow">
          <div id="vista-tabs" className="vtabs" role="group" aria-label={t("tabs.aria")}>
            <button type="button" className="vtab" aria-pressed={isDisp} onClick={() => pickVista("disp")}>
              {t("tabs.available")} <span>· {catalog.counts.disponibles}</span>
            </button>
            <button type="button" className="vtab" aria-pressed={!isDisp} onClick={() => pickVista("prox")}>
              {t("tabs.upcoming")} <span>· {catalog.counts.proximos}</span>
            </button>
          </div>
          <a className="dl-link" href={isDisp ? digitalCatalogPdfUrl(locale) : upcomingPdfUrl(locale)} target="_blank" rel="noopener">
            {isDisp
              ? t("pdf.digital", { count: catalog.counts.disponibles })
              : t("pdf.upcoming", { count: catalog.counts.proximos })}
          </a>
        </div>
      </section>

      {/* ---------- Paquetes listos ---------- */}
      {isDisp && (
        <section id="paquetes" aria-label={t("packages.aria")}>
          <div className="wrap pk-sec-in">
            <div className="pk-head">
              <div>
                <div className="eyebrow">{t("packages.eyebrow")}</div>
                <h2 className="gv">{t("packages.title")}</h2>
              </div>
              <div className="pknote">
                <div className="pknote-t">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#B48F3B" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 8.5 12 4l9 4.5v8L12 21l-9-4.5z" />
                    <path d="M3 8.5 12 13l9-4.5M12 13v8" />
                  </svg>
                  <span className="gv">{t("packages.boxTitle")}</span>
                  <i />
                </div>
                <p>
                  {t.rich("packages.boxText", { strong: (c) => <strong>{c}</strong> })}
                </p>
              </div>
            </div>
            <div className="pkgrid">{catalog.packages.map(packageCard)}</div>
          </div>
        </section>
      )}

      {/* ---------- Barra fija «Tu paquete» ---------- */}
      {isDisp && (
        <section id="personalizado" className="pkbar" aria-label={t("bar.aria")}>
          <div className="wrap pkbar-in">
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="pkbar-lab">{t("bar.step1")}</span>
              <div className="pkopts">
                {[0, ...packSizes].map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`pkopt${pack === p ? " on" : ""}`}
                    aria-pressed={pack === p}
                    onClick={() => setPack(p)}
                  >
                    <b>{p ? t("bar.packOf", { n: p }) : t("bar.free")}</b>
                    <i>{p ? t("cart.withBox") : t("bar.fromOne")}</i>
                  </button>
                ))}
              </div>
            </div>
            <div className="pkbar-mid">
              <div className="pkbar-count">
                <span className="pkbar-lab">{t("bar.step2")}</span>
                <span>
                  <strong>{total}</strong>{" "}
                  {pack ? t("bar.ofPack", { n: pack }) : total === 1 ? t("cart.pair") : t("cart.pairs")}
                </span>
              </div>
              <div
                className="pkprog"
                role="progressbar"
                aria-label={t("bar.progress")}
                aria-valuemin={0}
                aria-valuemax={pack || 90}
                aria-valuenow={total}
              >
                <div style={{ width: `${barWidth}%` }} />
              </div>
              <span className="pkbar-msg" aria-live="polite">
                {barMsg}
              </span>
            </div>
            <button
              type="button"
              className="pkbar-cart"
              aria-expanded={cartOpen}
              aria-controls={cartOpen ? "carrito" : undefined}
              onClick={toggleCart}
            >
              {t("bar.viewCart", { count: cartPairs })}
            </button>
          </div>
        </section>
      )}

      {/* ---------- Búsqueda y filtros ---------- */}
      <section>
        <div className="wrap flt-in">
          <div className="flt-row">
            <input
              type="search"
              className="flt-q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("filters.search")}
              aria-label={t("filters.searchAria")}
            />
            <button type="button" className={`fbtn${fopen ? " on" : ""}`} aria-pressed={fopen} onClick={() => setFopen((v) => !v)}>
              {t("filters.more")}
            </button>
            <span className="flt-res" aria-live="polite">
              {rows.length === 0
                ? t("filters.none")
                : t("section.models", { count: rows.length }) + (rows.length === all.length ? "" : ` ${t("filters.of", { n: all.length })}`)}
            </span>
          </div>
          <div className="chips" role="group" aria-label={t("filters.families")}>
            {chips.map((c) => (
              <button key={c.code} type="button" className="chip" aria-pressed={fam === c.code} onClick={() => setFam(c.code)}>
                {c.label} <span>{c.n}</span>
              </button>
            ))}
          </div>
          {fopen && (
            <div className="fbar">
              <div className="fcell">
                <span className="flab">{t("filters.design")}</span>
                <div className="fchips">
                  {designChips.map((d) => (
                    <button key={d.code} type="button" className={`fbtn${dis === d.code ? " on" : ""}`} aria-pressed={dis === d.code} onClick={() => setDis(d.code)}>
                      {d.label} <span>{d.n}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="fcell">
                <span className="flab">{t("filters.price")}</span>
                <div className="range">
                  <div className="rtrack" />
                  <div className="rfill" style={{ left: `${((pmin - bmin) / span) * 100}%`, width: `${((pmax - pmin) / span) * 100}%` }} />
                  <input type="range" min={bmin} max={bmax} step={10} value={pmin} aria-label={t("filters.min")} onChange={(e) => setPminSel(Math.min(Number(e.target.value), pmax - 10))} />
                  <input type="range" min={bmin} max={bmax} step={10} value={pmax} aria-label={t("filters.max")} onChange={(e) => setPmaxSel(Math.max(Number(e.target.value), pmin + 10))} />
                </div>
                <div className="plab">
                  <span>{fmoney(pmin)}</span>
                  <span>{fmoney(pmax)}</span>
                </div>
                <div className="rnote">
                  {dCard > 0
                    ? pack
                      ? t("filters.notePack", { pack, d: dCard })
                      : t("filters.noteCurrent", { d: dCard })
                    : t("filters.noteNone")}
                </div>
              </div>
              <div className="fcell">
                <span className="flab">{t("filters.measures")}</span>
                <button type="button" className={`fbtn${soloMed ? " on" : ""}`} aria-pressed={soloMed} onClick={() => setSoloMed((v) => !v)}>
                  {t("filters.onlyMeasures")}
                </button>
                <button type="button" className="fclear" onClick={clearFilters}>
                  {t("filters.clear")}
                </button>
              </div>
            </div>
          )}
          {isDisp && <p className="howto">{t.rich("filters.howto", { strong: (c) => <strong>{c}</strong> })}</p>}
        </div>
      </section>

      {/* ---------- Próximos: aviso y «Avísame» ---------- */}
      {!isDisp && (
        <section>
          <div className="wrap prox-in">
            <div className="prox-note">{t.rich("upcoming.note", { strong: (c) => <strong>{c}</strong> })}</div>
            <AvisameForm />
          </div>
        </section>
      )}

      {/* ---------- Modelos por familia ---------- */}
      <main id="modelos" className="wrap modelos">
        <EarGradients />
        {rows.length === 0 && (
          <div className="empty">
            <div className="gv">{t("empty.title")}</div>
            <p>{t("empty.text")}</p>
            <button type="button" className="fclear" onClick={clearFilters}>
              {t("filters.clear")}
            </button>
          </div>
        )}
        {sections.map(famSection)}
      </main>

      {/* ---------- Cómo comprar ---------- */}
      <section>
        <div className="wrap steps-in">
          <div className="steps-head">
            <div className="eyebrow">{t("steps.eyebrow")}</div>
            <h2 className="gv">{t("steps.title")}</h2>
          </div>
          <div className="g3c">
            {steps.map((s) => (
              <div key={s.n} className="step">
                <span className="gt step-n">{s.n}</span>
                <span className="step-t">{s.title}</span>
                <span className="step-x">{s.text}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Carrito ---------- */}
      <CartTab pairs={cartPairs} />
      {cartOpen && <CartDrawer summary={summary} pack={pack} whatsAppHref={whatsAppHref} />}
      {zoom && <ZoomViewer photo={zoom} onClose={closeZoom} />}
    </div>
  );
}
