"use client";

import { useSalesPaused } from "@/contexts/sales-status-context";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/routing";
import { useBroquelCartStore } from "@/stores/broquel-cart-store";
import { useLegacyCartCount } from "@/hooks/use-cart-count";
import { formatMxn, whatsAppOrderMessage } from "@/lib/broquel-catalog/cart";
import {
  buildCartContext,
  expressAvailable,
  quoteOrder,
  shippingCost,
  isShippingPending,
  LINK_PLANS,
  SHIPPING_METHODS,
  settingsForZip,
  withShippingPrice,
  type CheckoutCatalog,
  type CheckoutMethod,
  type LinkPlan,
  type ShippingMethod,
  type ShippingSettings,
} from "@/lib/broquel-catalog/order";
import { zoneForZip } from "@/lib/shipping/settings";
import { getFinancedTotal } from "@/lib/payment-links/installments";
import { getWhatsAppHref } from "@/lib/whatsapp";
import { useSiteContact } from "@/contexts/site-contact-context";
import { supabase } from "@/lib/supabase/client";
import { PENDING_CARD_ORDER_KEY, type PendingCardOrder } from "./pending-order";
import { TurnstileWidget, useTurnstile } from "@/components/security/turnstile-widget";

interface BankInfo {
  bankName: string | null;
  holder: string | null;
  clabe: string | null;
  accountNumber: string | null;
}

interface PayViewProps {
  catalog: CheckoutCatalog;
  pricesAvailable: boolean;
  shipping: ShippingSettings;
  bank: BankInfo | null;
  cardEnabled: boolean;
  /** «envia»: el envío se cotiza en vivo con /api/shipping/quote (migración 074) */
  shippingMode?: "fijo" | "envia";
}

/** Opción de envío cotizada con Envia (precio final del servidor y su quoteToken). */
interface EnviaOption {
  method: ShippingMethod;
  price: number;
  free: boolean;
  carrier: string;
  days: number | null;
  estimate: string | null;
  token: string;
}

type ShipQuoteState =
  | { status: "idle" }
  | { status: "loading"; key: string }
  | { status: "ok"; key: string; options: EnviaOption[] }
  | { status: "fallback"; key: string }
  | { status: "badzip"; key: string };

type Field = "name" | "phone" | "email" | "street" | "city" | "state" | "zip";
const FIELDS: Field[] = ["name", "phone", "email", "street", "city", "state", "zip"];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Montos con centavos para el resumen (el diseño usa 2 decimales en Pago). */
const money = (n: number) =>
  "$" + Number(n).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function validate(values: Record<Field, string>): Partial<Record<Field, true>> {
  const e: Partial<Record<Field, true>> = {};
  if (values.name.trim().length < 3) e.name = true;
  const digits = values.phone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) e.phone = true;
  if (!EMAIL_REGEX.test(values.email.trim())) e.email = true;
  if (values.street.trim().length < 5) e.street = true;
  if (values.city.trim().length < 2) e.city = true;
  if (values.state.trim().length < 2) e.state = true;
  if (!/^\d{5}$/.test(values.zip.replace(/\D/g, ""))) e.zip = true;
  return e;
}

/** true cuando el carrito ya se leyó de localStorage. */
function useCartHydrated(): boolean {
  return useSyncExternalStore(
    (onChange) => useBroquelCartStore.persist.onFinishHydration(onChange),
    () => useBroquelCartStore.persist.hasHydrated(),
    () => false
  );
}

export function PayView({ catalog, pricesAvailable, shipping: storeShipping, bank, cardEnabled, shippingMode = "fijo" }: PayViewProps) {
  const t = useTranslations("payPage");
  const tSales = useTranslations("sales");
  // Ventas en pausa (Configuración): no se puede enviar el pedido (el servidor también lo rechaza)
  const salesPaused = useSalesPaused();
  // Teléfono y dirección de Configuración (site-contact.ts de respaldo)
  const contact = useSiteContact();
  const tc = useTranslations("bcat");
  const ts = useTranslations("security");
  const captcha = useTurnstile();
  const locale = useLocale() === "en" ? "en" : "es";
  const router = useRouter();

  const hydrated = useCartHydrated();
  const storeQty = useBroquelCartStore((s) => s.qty);
  const storePack = useBroquelCartStore((s) => s.pack);
  const storePkgs = useBroquelCartStore((s) => s.pkgs);
  const prune = useBroquelCartStore((s) => s.prune);
  const clearCart = useBroquelCartStore((s) => s.clear);
  const legacyCount = useLegacyCartCount();

  const ctx = useMemo(() => buildCartContext(catalog, locale), [catalog, locale]);
  const cart = useMemo(
    () => ({ qty: hydrated ? storeQty : {}, pack: hydrated ? storePack : 0, pkgs: hydrated ? storePkgs : {} }),
    [hydrated, storeQty, storePack, storePkgs]
  );

  // Lo que ya no se vende sale del carrito (igual que en el catálogo)
  useEffect(() => {
    if (!hydrated || !pricesAvailable) return;
    prune(new Set(ctx.models.keys()), new Set(ctx.variants.keys()), ctx.packSizes);
  }, [hydrated, pricesAvailable, prune, ctx]);

  const [shipMethod, setShipMethod] = useState<ShippingMethod>("estandar");
  const [zipValue, setZipValue] = useState("");

  // Modo envia: cotización en vivo con el C. P. y el carrito. El precio sale
  // del servidor con un quoteToken firmado; si Envia falla, tarifa fija.
  const isEnvia = shippingMode === "envia";
  const zipDigits = zipValue.replace(/\D/g, "");
  // Modo zonas: la tarifa sale del estado del C. P.; /api/pedidos la vuelve a resolver
  const zones = storeShipping.zones ?? null;
  const zone = zones ? zoneForZip(zones, zipDigits) : null;
  const shipping = settingsForZip(storeShipping, zipDigits);
  const needsZip = isEnvia || !!zones;
  const cartKey = JSON.stringify([cart.qty, cart.pack, cart.pkgs]);
  const quoteKey = `${zipDigits}|${cartKey}`;
  const [shipQuote, setShipQuote] = useState<ShipQuoteState>({ status: "idle" });
  const [quoteNonce, setQuoteNonce] = useState(0);
  const cartEmpty = Object.keys(cart.qty).length === 0 && Object.keys(cart.pkgs).length === 0;
  useEffect(() => {
    if (!isEnvia || !hydrated || cartEmpty || !/^\d{5}$/.test(zipDigits)) return;
    let alive = true;
    const timer = setTimeout(async () => {
      setShipQuote({ status: "loading", key: quoteKey });
      try {
        const res = await fetch("/api/shipping/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ zip: zipDigits, cart: { qty: cart.qty, pack: cart.pack, pkgs: cart.pkgs }, locale }),
        });
        const data = await res.json().catch(() => null);
        if (!alive) return;
        if (data?.code === "unknown_zip" || data?.code === "invalid_zip") setShipQuote({ status: "badzip", key: quoteKey });
        else if (res.ok && data?.ok && Array.isArray(data.options) && data.options.length > 0)
          setShipQuote({ status: "ok", key: quoteKey, options: data.options as EnviaOption[] });
        else setShipQuote({ status: "fallback", key: quoteKey });
      } catch {
        if (alive) setShipQuote({ status: "fallback", key: quoteKey });
      }
    }, 450);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // quoteKey resume el C. P. y el carrito; quoteNonce fuerza recotizar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEnvia, hydrated, cartEmpty, quoteKey, quoteNonce, locale]);

  const shipState: ShipQuoteState["status"] =
    zones ? (zone ? "ok" : /^\d{5}$/.test(zipDigits) ? "badzip" : "idle") : !isEnvia ? "fallback" : shipQuote.status !== "idle" && shipQuote.key === quoteKey ? shipQuote.status : /^\d{5}$/.test(zipDigits) ? "loading" : "idle";
  const enviaOptions = shipState === "ok" && shipQuote.status === "ok" ? shipQuote.options : null;
  const enviaChosen = enviaOptions ? (enviaOptions.find((o) => o.method === shipMethod) ?? enviaOptions[0]) : null;
  // Sin cotización todavía (sin C. P. o calculando): el envío no entra al total
  const enviaPending = needsZip && (shipState === "idle" || shipState === "loading" || shipState === "badzip");

  // Envío fijo: el exprés solo aparece si la tienda le puso costo (lo decide el servidor)
  const hasExpress = enviaOptions ? enviaOptions.length > 1 : !enviaPending && expressAvailable(shipping);
  const resolveQuote = () => {
    if (enviaChosen) return withShippingPrice(quoteOrder(cart, ctx, shipping, "estandar"), enviaChosen.price, enviaChosen.method);
    const base = quoteOrder(cart, ctx, shipping, hasExpress ? shipMethod : "estandar");
    return enviaPending ? { ...withShippingPrice(base, 0, "estandar") } : base;
  };
  const quote = resolveQuote();
  const { summary } = quote;
  const shipPrice = (m: ShippingMethod) =>
    isShippingPending(summary.total, shipping, m)
      ? t("shipPending")
      : shippingCost(summary.total, shipping, m) > 0
        ? money(shippingCost(summary.total, shipping, m))
        : t("shipFree");

  const [method, setMethod] = useState<CheckoutMethod>(cardEnabled ? "card" : "transfer");
  const [plan, setPlan] = useState<LinkPlan>(1);
  const [values, setValues] = useState<Record<Field, string> & { notes: string }>({
    name: "",
    phone: "",
    email: "",
    street: "",
    city: "",
    state: "",
    zip: "",
    notes: "",
  });
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  const errors = touched ? validate(values) : {};
  const plans = LINK_PLANS.map((m) => {
    if (m === 1) return { months: 1, ok: true, total: quote.total, monthly: quote.total };
    const f = getFinancedTotal(quote.total, m);
    return { months: m, ok: !!f?.meetsMinimum, total: f?.total ?? 0, monthly: f?.monthly ?? 0, min: f?.plan.minMXN ?? 0 };
  });
  const activePlan = method === "link" ? plans.find((p) => p.months === plan && p.ok) ?? plans[0] : plans[0];
  const financing = activePlan.months > 1 ? Math.round((activePlan.total - quote.total) * 100) / 100 : 0;
  const grand = activePlan.months > 1 ? activePlan.total : quote.total;

  const set = (k: Field | "notes") => (e: { target: { value: string } }) => {
    setValues((v) => ({ ...v, [k]: e.target.value }));
    if (k === "zip") setZipValue(e.target.value);
  };

  const waText = whatsAppOrderMessage(summary, quote.pack, {
    greeting: tc("wa.greeting"),
    packageName: (pairs, option) => tc("cart.packageName", { pairs }) + (option ? ` · ${tc("cart.option", { n: option })}` : ""),
    withBox: tc("wa.withBox"),
    customPackHeader: (p) => tc("wa.customPack", { pack: p }),
    freeOrderHeader: tc("wa.freeOrder"),
    customPairsLabel: tc("wa.customPairs"),
  });
  const waHref = getWhatsAppHref(contact.phone, summary.empty ? undefined : waText);

  const showError = (msg: string) => {
    setFormError(msg);
    requestAnimationFrame(() => errorRef.current?.focus());
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending || salesPaused) return;
    setTouched(true);
    setFormError(null);
    const errs = validate(values);
    const first = FIELDS.find((f) => errs[f]);
    if (first) {
      setFormError(t("errors.form"));
      document.getElementById(`p-${first}`)?.focus();
      return;
    }
    if (captcha.missing) {
      showError(ts("captchaRequired"));
      return;
    }
    if (isEnvia && shipState === "loading") {
      showError(t("shipQuote.wait"));
      return;
    }
    if (needsZip && shipState === "badzip") {
      showError(t("shipQuote.badZip"));
      document.getElementById("p-zip")?.focus();
      return;
    }

    setSending(true);
    try {
      let previous: PendingCardOrder | null = null;
      try {
        previous = JSON.parse(sessionStorage.getItem(PENDING_CARD_ORDER_KEY) || "null");
      } catch {
        previous = null;
      }
      const { data: session } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      const accessToken = session.session?.access_token;

      const res = await fetch("/api/pedidos", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          cart: { qty: cart.qty, pack: cart.pack, pkgs: cart.pkgs },
          customer: values,
          method,
          shipping: quote.shippingMethod,
          // Modo envia: precio firmado por el servidor (sin token se cobra la tarifa fija)
          ...(enviaChosen ? { shippingQuote: enviaChosen.token } : {}),
          plan: method === "link" ? activePlan.months : 1,
          locale,
          expectedTotal: quote.total,
          previous: previous ? { orderId: previous.orderId, token: previous.token } : null,
          turnstileToken: captcha.token,
        }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok || !data?.orderId) {
        if (data?.code === "price_changed") {
          router.refresh();
          showError(t("errors.priceChanged"));
        } else if (data?.code === "shipping_changed") {
          setQuoteNonce((n) => n + 1);
          showError(t("errors.shippingChanged"));
        } else if (data?.code === "unknown_zip") {
          showError(t("shipQuote.badZip"));
          document.getElementById("p-zip")?.focus();
        } else if (data?.code === "shipping_unavailable") {
          setShipMethod("estandar");
          router.refresh();
          showError(t("errors.shipping"));
        } else if (data?.code === "unavailable" && Array.isArray(data.unavailable)) {
          const gone = new Set<string>(data.unavailable);
          prune(
            new Set(Object.keys(cart.qty).filter((k) => !gone.has(k))),
            new Set(Object.keys(cart.pkgs).filter((k) => !gone.has(k)))
          );
          router.refresh();
          showError(t("errors.unavailable", { codes: data.unavailable.join(", ") }));
        } else if (data?.code === "plan_unavailable") {
          showError(t("errors.plan"));
        } else if (data?.code === "invalid_customer") {
          showError(t("errors.form"));
        } else if (data?.code === "rate_limited") {
          showError(ts("rateLimited"));
        } else if (data?.code === "captcha") {
          showError(ts("captchaFailed"));
        } else {
          showError(data?.error || t("errors.generic"));
        }
        return;
      }

      const href = `/checkout/pedido/${data.orderId}?t=${encodeURIComponent(data.token)}`;
      if (method === "card") {
        // El carrito se vacía cuando el pago se confirma (página del pedido)
        const pending: PendingCardOrder = { orderId: data.orderId, token: data.token };
        sessionStorage.setItem(PENDING_CARD_ORDER_KEY, JSON.stringify(pending));
      } else {
        sessionStorage.removeItem(PENDING_CARD_ORDER_KEY);
        clearCart();
      }
      router.push(href);
    } catch {
      showError(t("errors.generic"));
    } finally {
      captcha.reset();
      setSending(false);
    }
  };

  const fieldProps = (k: Field) => ({
    id: `p-${k}`,
    value: values[k],
    onChange: set(k),
    "aria-invalid": errors[k] ? (true as const) : undefined,
    "aria-describedby": errors[k] ? `p-${k}-err` : undefined,
  });
  const fieldError = (k: Field) =>
    errors[k] ? (
      <p id={`p-${k}-err`} className="ferr" role="alert">
        {t(`errors.${k}`)}
      </p>
    ) : null;

  const pairsWord = (n: number) => t("pairsCount", { count: n });
  const methodIcon: Record<CheckoutMethod, string> = { card: "▭", transfer: "⇄", link: "⌁" };
  const methods: CheckoutMethod[] = ["card", "transfer", "link"];
  const isEmpty = hydrated && summary.empty;

  return (
    <div className="on-site on-pay">
      <main id="main-content" className="wrap pmain">
        <div className="phead">
          <div>
            <div className="peb">{t("step")}</div>
            <h1 className="ph1">{t("title")}</h1>
          </div>
          <span className="peb psecure">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="5" y="11" width="14" height="9" rx="1.5" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
            {t("secure")}
          </span>
        </div>

        {!hydrated ? (
          <p className="pload">…</p>
        ) : isEmpty ? (
          <section className="pcard" aria-labelledby="pay-empty">
            <h2 id="pay-empty" className="h3">
              {t("emptyTitle")}
            </h2>
            <p className="pnote" style={{ fontSize: 15, marginBottom: 20 }}>
              {t("emptyText")}
            </p>
            <div className="oact">
              <Link href="/catalog" className="obtn gold">
                {t("emptyCta")}
              </Link>
              {legacyCount > 0 && (
                <Link href="/cart" className="obtn">
                  {t("legacyCta")}
                </Link>
              )}
            </div>
            {legacyCount > 0 && <p className="pnote" style={{ marginTop: 14 }}>{t("legacy")}</p>}
          </section>
        ) : (
          <form className="cols" onSubmit={submit} noValidate>
            <div className="pleft">
              <section className="pcard" aria-labelledby="pay-contact">
                <h2 id="pay-contact" className="h3">
                  {t("contact")}
                </h2>
                <div className="pstack">
                  <div className="row2">
                    <div className="fld">
                      <label htmlFor="p-name">{t("name")}</label>
                      <input type="text" autoComplete="name" required {...fieldProps("name")} />
                      {fieldError("name")}
                    </div>
                    <div className="fld">
                      <label htmlFor="p-phone">{t("phone")}</label>
                      <input type="tel" autoComplete="tel" inputMode="tel" required {...fieldProps("phone")} />
                      {fieldError("phone")}
                    </div>
                  </div>
                  <div className="fld">
                    <label htmlFor="p-email">{t("mail")}</label>
                    <input type="email" autoComplete="email" required {...fieldProps("email")} />
                    {fieldError("email")}
                  </div>
                </div>
              </section>

              <section className="pcard" aria-labelledby="pay-ship">
                <h2 id="pay-ship" className="h3">
                  {t("ship")}
                </h2>
                <div className="pstack">
                  <div className="fld">
                    <label htmlFor="p-street">{t("street")}</label>
                    <input type="text" autoComplete="street-address" required {...fieldProps("street")} />
                    {fieldError("street")}
                  </div>
                  <div className="row3">
                    <div className="fld">
                      <label htmlFor="p-city">{t("city")}</label>
                      <input type="text" autoComplete="address-level2" required {...fieldProps("city")} />
                      {fieldError("city")}
                    </div>
                    <div className="fld">
                      <label htmlFor="p-state">{t("state")}</label>
                      <input type="text" autoComplete="address-level1" required {...fieldProps("state")} />
                      {fieldError("state")}
                    </div>
                    <div className="fld">
                      <label htmlFor="p-zip">{t("zip")}</label>
                      <input type="text" inputMode="numeric" autoComplete="postal-code" maxLength={5} required {...fieldProps("zip")} />
                      {fieldError("zip")}
                    </div>
                  </div>
                  <div className="fld">
                    <label htmlFor="p-notes">
                      {t("notes")} <span className="opt">{t("optional")}</span>
                    </label>
                    <textarea id="p-notes" rows={2} maxLength={1000} value={values.notes} onChange={set("notes")} />
                  </div>
                  {needsZip && shipState !== "ok" && (
                    <p className="pnote" role="status" aria-live="polite">
                      {shipState === "idle"
                        ? t("shipQuote.prompt")
                        : shipState === "loading"
                          ? t("shipQuote.loading")
                          : shipState === "badzip"
                            ? t("shipQuote.badZip")
                            : t("shipQuote.fallback")}
                    </p>
                  )}
                  {zone && (
                    <p className="pnote" role="status" aria-live="polite">
                      {quote.shipping > 0
                        ? t("shipZone.price", { state: zone.stateName, price: money(quote.shipping) })
                        : t("shipZone.free", { state: zone.stateName })}
                    </p>
                  )}
                  {enviaOptions && (
                    <fieldset className="pships">
                      <legend>{t("shipMethod")}</legend>
                      {enviaOptions.map((o) => {
                        const on = enviaChosen?.method === o.method;
                        return (
                          <label key={o.method} className={`pship${on ? " on" : ""}`}>
                            <input
                              type="radio"
                              name="shipping"
                              value={o.method}
                              checked={on}
                              onChange={() => setShipMethod(o.method)}
                            />
                            <span className="dot" aria-hidden="true" />
                            <span style={{ flex: 1, minWidth: 0 }}>
                              <b>{t(`shipOpt.${o.method}.label`)}</b>
                              <span className="d">
                                {o.carrier}
                                {o.days != null
                                  ? ` · ${t("shipQuote.days", { days: o.days })}`
                                  : o.estimate
                                    ? ` · ${o.estimate}`
                                    : ""}
                              </span>
                            </span>
                            <span className="pr">{o.price > 0 ? money(o.price) : t("shipFree")}</span>
                          </label>
                        );
                      })}
                    </fieldset>
                  )}
                  {!enviaOptions && !enviaPending && hasExpress && (
                    <fieldset className="pships">
                      <legend>{t("shipMethod")}</legend>
                      {SHIPPING_METHODS.map((m) => {
                        const on = quote.shippingMethod === m;
                        return (
                          <label key={m} className={`pship${on ? " on" : ""}`}>
                            <input
                              type="radio"
                              name="shipping"
                              value={m}
                              checked={on}
                              onChange={() => setShipMethod(m)}
                            />
                            <span className="dot" aria-hidden="true" />
                            <span style={{ flex: 1, minWidth: 0 }}>
                              <b>{t(`shipOpt.${m}.label`)}</b>
                              <span className="d">
                                {t(`shipOpt.${m}.desc`)}
                                {m === "estandar" && shipping.deliveryTime
                                  ? ` ${t("shipOpt.estandar.days", { days: shipping.deliveryTime })}.`
                                  : ""}
                              </span>
                            </span>
                            <span className="pr">{shipPrice(m)}</span>
                          </label>
                        );
                      })}
                    </fieldset>
                  )}
                  <p className="pnote">
                    {t("shipNote")}
                    {shipping.deliveryTime && !enviaOptions ? ` ${t("shipTime", { days: shipping.deliveryTime })}` : ""}
                  </p>
                </div>
              </section>

              <section aria-labelledby="pay-method">
                <h2 id="pay-method" className="h3">
                  {t("method")}
                </h2>
                <div className="pms">
                  {methods.map((m) => {
                    const on = method === m;
                    const disabled = m === "card" && !cardEnabled;
                    return (
                      <div key={m} className="pmi">
                        <button
                          type="button"
                          id={`pm-${m}`}
                          className={`pm${on ? " on" : ""}`}
                          aria-pressed={on}
                          disabled={disabled}
                          onClick={() => setMethod(m)}
                        >
                          <span className="dot" aria-hidden="true" />
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <b>{t(`methods.${m}.label`)}</b>
                            <span className="d">{disabled ? t("cardOff") : t(`methods.${m}.desc`)}</span>
                          </span>
                          <span className="ic" aria-hidden="true">
                            {methodIcon[m]}
                          </span>
                        </button>
                        {on && (
                          <div className="pinfo">
                            {m === "card" && (
                              <>
                                <p>{t("cardInfo")}</p>
                                <p className="sm">{t("cardMeses")}</p>
                              </>
                            )}
                            {m === "transfer" && (
                              <>
                                <p>{t("trInfo")}</p>
                                {bank ? (
                                  <dl className="kv">
                                    {bank.bankName && (
                                      <>
                                        <dt>{t("bank")}</dt>
                                        <dd>{bank.bankName}</dd>
                                      </>
                                    )}
                                    {bank.holder && (
                                      <>
                                        <dt>{t("holder")}</dt>
                                        <dd>{bank.holder}</dd>
                                      </>
                                    )}
                                    {bank.clabe && (
                                      <>
                                        <dt>{t("clabe")}</dt>
                                        <dd>{bank.clabe}</dd>
                                      </>
                                    )}
                                    {bank.accountNumber && (
                                      <>
                                        <dt>{t("account")}</dt>
                                        <dd>{bank.accountNumber}</dd>
                                      </>
                                    )}
                                    <dt>{t("ref")}</dt>
                                    <dd>{t("refVal")}</dd>
                                  </dl>
                                ) : (
                                  <p>{t("trMissing")}</p>
                                )}
                                <p className="sm">{t("trSend", { phone: contact.phoneIntlDisplay })}</p>
                              </>
                            )}
                            {m === "link" && (
                              <>
                                <p>{t("lkInfo")}</p>
                                <fieldset className="plans">
                                  <legend>{t("plan")}</legend>
                                  {plans.map((p) => {
                                    const checked = activePlan.months === p.months;
                                    return (
                                      <label key={p.months} className={`plan${checked ? " on" : ""}${p.ok ? "" : " off"}`}>
                                        <input
                                          type="radio"
                                          name="plan"
                                          value={p.months}
                                          checked={checked}
                                          disabled={!p.ok}
                                          onChange={() => setPlan(p.months as LinkPlan)}
                                        />
                                        <span>
                                          <b>{p.months === 1 ? t("plan1") : t("planMonths", { months: p.months })}</b>
                                          <span>
                                            {p.months === 1
                                              ? money(p.total)
                                              : p.ok
                                                ? t("planDetail", { monthly: money(p.monthly), total: money(p.total) })
                                                : t("planMin", { min: formatMxn(p.min ?? 0) })}
                                          </span>
                                        </span>
                                      </label>
                                    );
                                  })}
                                </fieldset>
                                <p className="sm">{t("plansNote")}</p>
                                <p className="sm">{t("lkNote")}</p>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {formError && (
                <div ref={errorRef} tabIndex={-1} className="palert" role="alert">
                  {formError}
                </div>
              )}
              {!pricesAvailable && (
                <div className="palert" role="alert">
                  {t("noPrices")}
                </div>
              )}
              {salesPaused && (
                <div className="palert" role="alert">
                  {tSales("checkout")}
                </div>
              )}

              <TurnstileWidget {...captcha.widgetProps} />
              <button type="submit" id="p-pagar" className="pay" disabled={sending || !pricesAvailable || salesPaused}>
                {sending ? t("pay.sending") : t(`pay.${method}`)}
              </button>
              <p className="plegal">
                {t("legalA")} <Link href="/privacy">{t("legalP")}</Link> {t("legalAnd")}{" "}
                <Link href="/terms">{t("legalT")}</Link>.
              </p>
              {waHref && (
                <p className="pwa">
                  {t("waAlt")}{" "}
                  <a href={waHref} target="_blank" rel="noopener noreferrer">
                    {t("waAltLink")}
                  </a>
                </p>
              )}
            </div>

            <aside className="paside" aria-labelledby="pay-summary">
              <div className="pcard">
                <div className="shead">
                  <h2 id="pay-summary" className="h3" style={{ margin: 0 }}>
                    {t("summary")}
                  </h2>
                  <Link href="/catalog?carrito=1">{t("edit")}</Link>
                </div>
                {summary.packageLines.map((g) => (
                  <div key={g.key} className="sl">
                    <span className="sthumb">
                      {ctx.packageData.get(g.key)?.photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="box" src={ctx.packageData.get(g.key)?.photo ?? ""} alt="" loading="lazy" />
                      ) : (
                        <span className="boxph" aria-hidden="true">
                          {g.pairs}
                        </span>
                      )}
                      <span>
                        <strong>{t("packageName", { pairs: g.pairs })}</strong> ×{g.count}
                        <br />
                        <small>{t("box")}</small>
                      </span>
                    </span>
                    <strong>{money(g.subtotal)}</strong>
                  </div>
                ))}
                {summary.modelLines.map((l) => (
                  <div key={l.code} className="sl">
                    <span className="sthumb">
                      {ctx.modelData.get(l.code)?.photo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={ctx.modelData.get(l.code)?.photo ?? ""} alt="" loading="lazy" />
                      )}
                      <span>
                        <strong className="cd">{l.code}</strong> {l.name} ×{l.pairs}
                      </span>
                    </span>
                    <span>{money((l.price ?? 0) * l.pairs)}</span>
                  </div>
                ))}
                <div className="srows">
                  <div>
                    <span>{t("subtotal")}</span>
                    <strong>{money(summary.packageSubtotal + summary.customSubtotal)}</strong>
                  </div>
                  {quote.discountAmount > 0 && (
                    <div>
                      <span>{t("disc", { percent: summary.discount })}</span>
                      <strong>−{money(quote.discountAmount)}</strong>
                    </div>
                  )}
                  <div>
                    <span>{hasExpress ? (quote.shippingMethod === "express" ? t("shipExp") : t("shipStd")) : t("shipping")}</span>
                    <span className="mu">
                      {enviaPending
                        ? shipState === "loading"
                          ? t("shipQuote.calculating")
                          : t("shipQuote.toCalc")
                        : quote.shippingPending
                          ? t("shipPending")
                          : quote.shipping > 0
                            ? money(quote.shipping)
                            : t("shipFree")}
                    </span>
                  </div>
                  {financing > 0 && (
                    <div>
                      <span>{t("financing", { months: activePlan.months })}</span>
                      <strong>{money(financing)}</strong>
                    </div>
                  )}
                </div>
                <div className="tot">
                  <span>{t("total")}</span>
                  <strong>{money(grand)}</strong>
                </div>
                {activePlan.months > 1 && (
                  <p className="smore">{t("monthly", { months: activePlan.months, monthly: money(activePlan.monthly) })}</p>
                )}
                <p className="scur">
                  {pairsWord(quote.totalPairs)} · {t("currency")}
                </p>
                {quote.shippingPending && <p className="smore">{t("shipPendingNote")}</p>}
                {shipping.freeShippingFrom != null && shipping.freeShippingFrom > 0 && (needsZip || shipping.standardCost == null || shipping.standardCost > 0) && (
                  <p className="smore">{t("freeFrom", { amount: formatMxn(shipping.freeShippingFrom) })}</p>
                )}
              </div>
            </aside>
          </form>
        )}
      </main>
    </div>
  );
}
