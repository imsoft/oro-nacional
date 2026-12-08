"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { TurnstileWidget, useTurnstile } from "@/components/security/turnstile-widget";

/**
 * Bloque «Avísame» (div.avisame del diseño): pestaña Próximos del catálogo y
 * sección de invierno del inicio. idPrefix evita ids repetidos; en el inicio
 * el título va en Inter (variant "home") y en el catálogo en letra manuscrita.
 */
export function AvisameForm({ idPrefix = "av", variant = "catalog" }: { idPrefix?: string; variant?: "catalog" | "home" }) {
  const t = useTranslations("bcat.avisame");
  const ts = useTranslations("security");
  const captcha = useTurnstile();
  const locale = useLocale();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const n = name.trim();
    const p = phone.trim();
    if (!n) return setError(t("errName"));
    if (p.replace(/\D/g, "").length < 10) return setError(t("errPhone"));
    if (captcha.missing) return setError(ts("captchaRequired"));
    setError("");
    setSending(true);
    try {
      const website = (new FormData(e.currentTarget).get("website") as string | null) ?? "";
      const res = await fetch("/api/catalog/avisame", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: n, phone: p, locale, website, turnstileToken: captcha.token }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(
          data.error === "phone"
            ? t("errPhone")
            : data.error === "name"
              ? t("errName")
              : data.error === "rate"
                ? ts("rateLimited")
                : data.error === "captcha"
                  ? ts("captchaFailed")
                  : t("errSend")
        );
        return;
      }
      setName(n);
      setPhone(p);
      setDone(true);
    } catch {
      setError(t("errSend"));
    } finally {
      captcha.reset();
      setSending(false);
    }
  };

  return (
    <div className="avisame">
      <div className="av-txt">
        <span className="eyebrow">{t("eyebrow")}</span>
        <h3 className={variant === "catalog" ? "gv" : undefined}>{t("title")}</h3>
        <p>{t("text")}</p>
      </div>
      {done ? (
        <div className="avform ok" role="status">
          <strong>{t("okTitle", { name })}</strong>
          <span>{t("okText", { phone })}</span>
        </div>
      ) : (
        <form className="avform" onSubmit={submit} noValidate>
          <label htmlFor={`${idPrefix}-nombre`}>{t("name")}</label>
          <input
            id={`${idPrefix}-nombre`}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            maxLength={120}
            placeholder={t("namePh")}
          />
          <label htmlFor={`${idPrefix}-tel`}>{t("phone")}</label>
          <input
            id={`${idPrefix}-tel`}
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            autoComplete="tel"
            inputMode="tel"
            maxLength={20}
            placeholder="33 1234 5678"
          />
          {/* Campo trampa para bots: oculto a personas y lectores de pantalla */}
          <div className="hp" aria-hidden="true">
            <label htmlFor={`${idPrefix}-web`}>Web</label>
            <input id={`${idPrefix}-web`} name="website" type="text" tabIndex={-1} autoComplete="off" />
          </div>
          <TurnstileWidget {...captcha.widgetProps} />
          {error && (
            <span className="aver" role="alert">
              {error}
            </span>
          )}
          <button type="submit" disabled={sending}>
            {sending ? t("sending") : t("submit")}
          </button>
          <small>{t("privacy")}</small>
        </form>
      )}
    </div>
  );
}
