"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { useBroquelCartStore } from "@/stores/broquel-cart-store";
import { formatMxn, type CartSummary } from "@/lib/broquel-catalog/cart";

interface CartDrawerProps {
  summary: CartSummary;
  pack: number;
  whatsAppHref: string | null;
}

/** Pestaña lateral «Ver mi carrito» (button.ctab del diseño). */
export function CartTab({ pairs }: { pairs: number }) {
  const t = useTranslations("bcat.cart");
  const toggle = useBroquelCartStore((s) => s.toggleOpen);
  return (
    <button type="button" className="ctab" aria-label={t("tab")} aria-controls="carrito" onClick={toggle}>
      {pairs > 0 && <span className="cbadge">{pairs}</span>}
      <span className="v">{t("tab")}</span>
    </button>
  );
}

/** Panel «Mi carrito» (aside.drawer del diseño). */
export function CartDrawer({ summary, pack, whatsAppHref }: CartDrawerProps) {
  const t = useTranslations("bcat.cart");
  const setOpen = useBroquelCartStore((s) => s.setOpen);
  const addPackage = useBroquelCartStore((s) => s.addPackage);
  const removePackage = useBroquelCartStore((s) => s.removePackage);
  const setPairs = useBroquelCartStore((s) => s.setPairs);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Foco en «cerrar» al abrir y Esc para cerrar
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [setOpen]);

  const pairsWord = (n: number) => (n === 1 ? t("pair") : t("pairs"));
  const hasPkgs = summary.packageLines.length > 0;
  const hasCustom = summary.modelLines.length > 0;

  return (
    <aside id="carrito" className="drawer" role="dialog" aria-label={t("title")}>
      <div className="dhead">
        <h2>{t("title")}</h2>
        <button ref={closeRef} type="button" className="dclose" aria-label={t("close")} onClick={() => setOpen(false)}>
          ×
        </button>
      </div>
      <div className="dbody">
        {summary.empty && <p className="dmuted">{t("empty")}</p>}

        {hasPkgs && <div className="dsec">{t("packages")}</div>}
        {summary.packageLines.map((l) => (
          <div key={l.key} className="dpk">
            <span>
              <strong>
                {t("packageName", { pairs: l.pairs })}
                {l.option ? ` · ${t("option", { n: l.option })}` : ""}
              </strong>
              <small>{t("withBox")}</small>
            </span>
            <span className="dstep">
              <button type="button" aria-label={t("lessPackage")} onClick={() => removePackage(l.key)}>
                −
              </button>
              <strong>{l.count}</strong>
              <button type="button" aria-label={t("morePackage")} onClick={() => addPackage(l.key)}>
                +
              </button>
            </span>
            <strong>{formatMxn(l.subtotal)}</strong>
          </div>
        ))}

        {hasCustom && <div className="dsec">{t("custom")}</div>}
        {summary.modelLines.map((l) => (
          <div key={l.code} className="dln">
            <span className="dcode">{l.code}</span>
            <span>{l.name}</span>
            <strong>
              {l.pairs} {pairsWord(l.pairs)}
            </strong>
            <button type="button" className="dq" onClick={() => setPairs(l.code, 0)}>
              {t("remove")}
            </button>
          </div>
        ))}
      </div>
      <div className="dfoot">
        {hasPkgs && (
          <div className="drow">
            <span>{t("packagesRow")}</span>
            <strong>{formatMxn(summary.packageSubtotal)}</strong>
          </div>
        )}
        {hasCustom && (
          <>
            <div className="drow">
              <span>
                {pack ? t("customPack", { pack }) : t("freeOrder")} · {summary.customPairs}{" "}
                {pairsWord(summary.customPairs)}
              </span>
              <strong>{formatMxn(summary.customTotal)}</strong>
            </div>
            <div className="drow">
              <span>{t("discount")}</span>
              <strong>{summary.discount ? `${summary.discount}%` : t("noDiscount")}</strong>
            </div>
          </>
        )}
        <div className="dtot">
          <span>{t("total")}</span>
          <strong>{formatMxn(summary.total)}</strong>
        </div>
        <span className="dnote">{t("note")}</span>
        <Link className="dbtn" href="/checkout">
          {t("checkout")}
        </Link>
        <button type="button" className="dlink" onClick={() => setOpen(false)}>
          {t("keep")}
        </button>
        {whatsAppHref && (
          <a className="dlink" href={whatsAppHref} target="_blank" rel="noopener noreferrer">
            {t("whatsapp")}
          </a>
        )}
      </div>
    </aside>
  );
}
