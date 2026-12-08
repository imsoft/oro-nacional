"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/routing";
import { useCurrency, type Currency } from "@/contexts/currency-context";
import { Chevron } from "./site-nav";

const LANGUAGES = ["es", "en"] as const;
const CURRENCIES: Currency[] = ["MXN", "USD"];

/**
 * Control «MX · ES» del encabezado. En Main.dc.html es texto fijo y en
 * Catalogo.dc.html un botón con menú (.hbtn / .lmenu); aquí cambia de verdad
 * el idioma (next-intl) y la moneda (CurrencyContext).
 */
export function SiteLocaleMenu() {
  const t = useTranslations("site.locale");
  const locale = useLocale() as "es" | "en";
  const router = useRouter();
  const pathname = usePathname();
  const { currency, setCurrency } = useCurrency();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const langLabelId = useId();
  const curLabelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const country = currency === "USD" ? "US" : "MX";
  const langCode = locale.toUpperCase();

  const changeLanguage = (next: "es" | "en") => {
    setOpen(false);
    if (next !== locale) router.replace(pathname, { locale: next });
  };

  const changeCurrency = (next: Currency) => {
    setOpen(false);
    setCurrency(next);
  };

  return (
    <div className="lsel" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="hbtn hbtn-sm"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t("button", { country, language: langCode })}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{country}</span>
        <span style={{ color: "#A38A56" }}>·</span>
        <span>{langCode}</span>
        <Chevron />
      </button>
      {open && (
        <div className="lmenu" id={menuId}>
          <div className="lmenu-eb" id={langLabelId}>{t("language")}</div>
          <div role="group" aria-labelledby={langLabelId} style={{ display: "flex", flexDirection: "column" }}>
            {LANGUAGES.map((l) => (
              <button
                key={l}
                type="button"
                lang={l}
                aria-pressed={l === locale}
                onClick={() => changeLanguage(l)}
              >
                {t(l)}
              </button>
            ))}
          </div>
          <div className="lmenu-sep" />
          <div className="lmenu-eb" id={curLabelId}>{t("currency")}</div>
          <div role="group" aria-labelledby={curLabelId} style={{ display: "flex", flexDirection: "column" }}>
            {CURRENCIES.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={c === currency}
                onClick={() => changeCurrency(c)}
              >
                {t(c === "MXN" ? "mxn" : "usd")}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
