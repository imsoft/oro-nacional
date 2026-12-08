"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import type { Stripe } from "@stripe/stripe-js";
import { Link } from "@/i18n/routing";
import { getStripeClient } from "@/lib/stripe/client";
import { getWhatsAppHref } from "@/lib/whatsapp";
import { useSiteContact } from "@/contexts/site-contact-context";
import { useBroquelCartStore } from "@/stores/broquel-cart-store";
import type { PublicOrder } from "@/lib/orders/broquel";
import { PENDING_CARD_ORDER_KEY } from "./pending-order";

const money = (n: number) =>
  "$" + Number(n).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Formulario de tarjeta (Payment Element) para un PaymentIntent ya creado. */
function CardForm({ total, onDone }: { total: number; onDone: () => void }) {
  const t = useTranslations("payPage.done");
  const stripe = useStripe();
  const elements = useElements();
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements || paying) return;
    setPaying(true);
    setError(null);
    try {
      const { error: confirmError, paymentIntent } = await stripe.confirmPayment({
        elements,
        redirect: "if_required",
        // 3D Secure con redirección regresa a esta misma página (con el token)
        confirmParams: { return_url: window.location.href.split("#")[0] },
      });
      if (confirmError) {
        setError(confirmError.message || t("payError"));
        return;
      }
      if (paymentIntent && (paymentIntent.status === "succeeded" || paymentIntent.status === "processing")) {
        onDone();
        return;
      }
      setError(t("payError"));
    } catch {
      setError(t("payError"));
    } finally {
      setPaying(false);
    }
  };

  return (
    <form onSubmit={submit} className="pstack" noValidate>
      <div className="stripe-box">
        <PaymentElement options={{ layout: "tabs", wallets: { applePay: "never", googlePay: "never" } }} />
      </div>
      {error && (
        <div className="palert" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="pay" disabled={!stripe || paying}>
        {paying ? t("paying") : t("payBtn", { total: money(total) })}
      </button>
      <p className="pnote">{t("secureNote")}</p>
    </form>
  );
}

/** Sección de pago con tarjeta: pide el client secret y monta Stripe. */
function CardPayment({ order, token, onDone }: { order: PublicOrder; token: string; onDone: () => void }) {
  const t = useTranslations("payPage.done");
  const locale = useLocale() === "en" ? "en" : "es";
  const [state, setState] = useState<{ stripe: Stripe | null; secret: string | null; error: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [stripe, res] = await Promise.all([
        getStripeClient(),
        fetch(`/api/pedidos/${order.id}/pago?t=${encodeURIComponent(token)}`, { method: "POST" }).catch(() => null),
      ]);
      const data = res ? await res.json().catch(() => null) : null;
      if (cancelled) return;
      if (data?.status === "paid" || data?.status === "succeeded" || data?.status === "processing") {
        onDone();
        return;
      }
      if (!stripe || !res?.ok || !data?.clientSecret) {
        setState({ stripe: null, secret: null, error: data?.error || t("payUnavailable") });
        return;
      }
      setState({ stripe, secret: data.clientSecret, error: null });
    })();
    return () => {
      cancelled = true;
    };
  }, [order.id, token, onDone, t]);

  if (!state) return <p className="pnote">{t("loading")}</p>;
  if (state.error || !state.stripe || !state.secret) {
    return (
      <div className="palert" role="alert">
        {state.error}
      </div>
    );
  }
  return (
    <Elements
      stripe={state.stripe}
      options={{
        clientSecret: state.secret,
        locale,
        appearance: {
          theme: "stripe",
          variables: { colorPrimary: "#7E6637", borderRadius: "0px", fontFamily: "Inter, system-ui, sans-serif" },
        },
      }}
    >
      <CardForm total={order.total} onDone={onDone} />
    </Elements>
  );
}

export function OrderView({ orderId }: { orderId: string }) {
  const t = useTranslations("payPage");
  // Teléfono y dirección de Configuración (site-contact.ts de respaldo)
  const contact = useSiteContact();
  const td = useTranslations("payPage.done");
  const search = useSearchParams();
  const token = search.get("t") ?? "";
  const returnedFromBank = !!search.get("payment_intent");
  const clearCart = useBroquelCartStore((s) => s.clear);

  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [waiting, setWaiting] = useState(returnedFromBank);
  const [payOpen, setPayOpen] = useState(false);
  const polls = useRef(0);

  const load = useCallback(async () => {
    const res = await fetch(`/api/pedidos/${orderId}?t=${encodeURIComponent(token)}`, { cache: "no-store" }).catch(
      () => null
    );
    if (!res || !res.ok) {
      if (res?.status === 404) setNotFound(true);
      return null;
    }
    const data = (await res.json()) as PublicOrder;
    setOrder(data);
    return data;
  }, [orderId, token]);

  useEffect(() => {
    if (!token) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sin token no hay nada que cargar
      setNotFound(true);
      return;
    }
    load();
  }, [load, token]);

  // Después de pagar: consulta unos segundos hasta que el servidor confirme el cobro
  useEffect(() => {
    if (!waiting) return;
    if (order?.paymentStatus === "Pagado" || polls.current >= 12) {
      setWaiting(false);
      return;
    }
    const id = setTimeout(() => {
      polls.current += 1;
      load();
    }, 2500);
    return () => clearTimeout(id);
  }, [waiting, order, load]);

  // Pedido pagado: se vacía el carrito si este era el pedido pendiente
  useEffect(() => {
    if (order?.paymentStatus !== "Pagado") return;
    try {
      const pending = JSON.parse(sessionStorage.getItem(PENDING_CARD_ORDER_KEY) || "null");
      if (pending?.orderId === order.id) {
        sessionStorage.removeItem(PENDING_CARD_ORDER_KEY);
        clearCart();
      }
    } catch {
      /* sin almacenamiento */
    }
  }, [order, clearCart]);

  const onPaid = useCallback(() => {
    polls.current = 0;
    setPayOpen(false);
    setWaiting(true);
    load();
  }, [load]);

  const waHref = (text?: string) => getWhatsAppHref(contact.phone, text) ?? "/contact";

  let body: React.ReactNode;
  if (notFound) {
    body = (
      <section className="pcard">
        <h1 className="ph1" style={{ fontSize: 34 }}>
          {td("notFoundTitle")}
        </h1>
        <p className="olead">{td("notFoundText")}</p>
        <div className="oact" style={{ marginTop: 22 }}>
          <a className="obtn gold" href={waHref()} target="_blank" rel="noopener noreferrer">
            {td("whatsapp")}
          </a>
          <Link className="obtn" href="/catalog">
            {td("keep")}
          </Link>
        </div>
      </section>
    );
  } else if (!order) {
    body = (
      <p className="pload" role="status">
        {td("loading")}
      </p>
    );
  } else {
    const paid = order.paymentStatus === "Pagado";
    const cancelled = order.status === "Cancelado";
    const isCard = order.method === "Tarjeta";
    const isTransfer = order.method === "Transferencia";
    const isLink = order.method === "Link de pago";
    const processing = !paid && !cancelled && waiting;

    let title: string;
    let lead: string;
    if (cancelled) {
      title = td("cancelledTitle");
      lead = td("cancelledText");
    } else if (paid) {
      title = td("paidTitle");
      lead = td("paidText", { email: order.customer.email });
    } else if (processing) {
      title = td("processingTitle");
      lead = td("processingText");
    } else if (isTransfer) {
      title = td("transferTitle");
      lead = td("transferText", { email: order.customer.email });
    } else if (isLink) {
      title = td("linkTitle");
      lead = order.months
        ? td("linkMonthsText", { months: order.months, monthly: money(order.monthly ?? 0), email: order.customer.email })
        : td("linkText", { email: order.customer.email });
    } else {
      title = td("cardTitle");
      lead = td("cardText");
    }
    const stateLabel = cancelled
      ? td("status.cancelled")
      : paid
        ? td("status.paid")
        : order.paymentStatus === "Fallido"
          ? td("status.failed")
          : td("status.pending");
    const stateCls = cancelled || order.paymentStatus === "Fallido" ? "bad" : paid ? "ok" : "";
    const pdfHref = `/api/pedidos/${order.id}/pdf?t=${encodeURIComponent(token)}`;
    const showCardForm = !paid && !cancelled && !processing && order.cardPayable && (isCard || payOpen);

    body = (
      <div className="cols">
        <div className="pleft">
          <section aria-labelledby="ord-title">
            <div className="peb">{td("eyebrow", { number: order.orderNumber })}</div>
            <h1 id="ord-title" className="ph1">
              {title}
            </h1>
            <p style={{ marginTop: 14 }}>
              <span className={`ostate ${stateCls}`}>{stateLabel}</span>
            </p>
            <p className="olead" role={processing ? "status" : undefined}>
              {lead}
            </p>
          </section>

          {isTransfer && !paid && !cancelled && (
            <section className="pcard" aria-labelledby="ord-bank">
              <h2 id="ord-bank" className="h3">
                {t("methods.transfer.label")}
              </h2>
              {order.bank ? (
                <dl className="kv">
                  {order.bank.bankName && (
                    <>
                      <dt>{t("bank")}</dt>
                      <dd>{order.bank.bankName}</dd>
                    </>
                  )}
                  {order.bank.holder && (
                    <>
                      <dt>{t("holder")}</dt>
                      <dd>{order.bank.holder}</dd>
                    </>
                  )}
                  {order.bank.clabe && (
                    <>
                      <dt>{t("clabe")}</dt>
                      <dd>{order.bank.clabe}</dd>
                    </>
                  )}
                  {order.bank.accountNumber && (
                    <>
                      <dt>{t("account")}</dt>
                      <dd>{order.bank.accountNumber}</dd>
                    </>
                  )}
                  <dt>{t("ref")}</dt>
                  <dd>{order.orderNumber}</dd>
                  <dt>{t("total")}</dt>
                  <dd>{money(order.total)} MXN</dd>
                </dl>
              ) : (
                <p className="pnote" style={{ fontSize: 15 }}>
                  {t("trMissing")}
                </p>
              )}
              <p className="pnote" style={{ marginBottom: 16 }}>
                {t("trSend", { phone: contact.phoneIntlDisplay })}
              </p>
              <a
                className="obtn gold"
                href={waHref(td("whatsappReceipt", { number: order.orderNumber }))}
                target="_blank"
                rel="noopener noreferrer"
              >
                {td("sendReceipt")}
              </a>
            </section>
          )}

          {isLink && order.installmentsUrl && !paid && !cancelled && (
            <section className="pcard">
              <a className="pay" href={order.installmentsUrl}>
                {td("payMonths", { months: order.months ?? 0 })}
              </a>
            </section>
          )}

          {isLink && !order.months && order.cardPayable && !payOpen && !processing && (
            <button type="button" className="pay" onClick={() => setPayOpen(true)}>
              {td("payBtn", { total: money(order.total) })}
            </button>
          )}

          {showCardForm && (
            <section className="pcard" aria-labelledby="ord-pay">
              <h2 id="ord-pay" className="h3">
                {td("payTitle")}
              </h2>
              <CardPayment order={order} token={token} onDone={onPaid} />
            </section>
          )}

          <div className="oact">
            <a className="obtn" href={pdfHref} target="_blank" rel="noopener">
              {td("pdf")}
            </a>
            <a
              className="obtn"
              href={waHref(td("whatsappMessage", { number: order.orderNumber }))}
              target="_blank"
              rel="noopener noreferrer"
            >
              {td("whatsapp")}
            </a>
            <Link className="obtn" href="/catalog">
              {td("keep")}
            </Link>
          </div>
        </div>

        <aside className="paside" aria-labelledby="ord-summary">
          <div className="pcard">
            <div className="shead">
              <h2 id="ord-summary" className="h3" style={{ margin: 0 }}>
                {td("details")}
              </h2>
            </div>
            {order.items.map((it, i) => (
              <div key={i} className="sl">
                <span className="sthumb">
                  {it.photo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className={it.kind === "paquete" ? "box" : undefined} src={it.photo} alt="" loading="lazy" />
                  )}
                  <span>
                    {it.kind === "paquete" ? (
                      <>
                        <strong>{t("packageName", { pairs: it.pairs ?? 0 })}</strong> ×{it.quantity}
                        <br />
                        <small>{t("box")}</small>
                      </>
                    ) : it.kind === "modelo" ? (
                      <>
                        <strong className="cd">{it.code}</strong> {it.name.replace(`${it.code} · `, "")} ×{it.quantity}
                      </>
                    ) : it.kind === "descuento" ? (
                      t("disc", { percent: order.discountPercent })
                    ) : it.kind === "financiamiento" ? (
                      t("financing", { months: order.months ?? 0 })
                    ) : (
                      it.name
                    )}
                  </span>
                </span>
                <span className={it.subtotal < 0 ? "neg" : undefined}>
                  {it.subtotal < 0 ? `−${money(-it.subtotal)}` : money(it.subtotal)}
                </span>
              </div>
            ))}
            <div className="srows">
              <div>
                <span>{order.shippingMethod === "express" ? t("shipExp") : t("shipping")}</span>
                <span className="mu">{order.shippingPending ? t("shipPending") : order.shipping > 0 ? money(order.shipping) : t("shipFree")}</span>
              </div>
            </div>
            <div className="tot">
              <span>{t("total")}</span>
              <strong>{money(order.total)}</strong>
            </div>
            {order.months && order.monthly ? (
              <p className="smore">{t("monthly", { months: order.months, monthly: money(order.monthly) })}</p>
            ) : null}
            <p className="scur">
              {order.totalPairs ? `${t("pairsCount", { count: order.totalPairs })} · ` : ""}
              {t("currency")}
            </p>
            {order.shippingPending && <p className="smore">{t("shipPendingNote")}</p>}
            <p className="pnote" style={{ marginTop: 16 }}>
              <strong>{td("shipTo")}:</strong> {order.customer.name}, {order.customer.address}, {order.customer.city},{" "}
              {order.customer.state}, C. P. {order.customer.zip}
            </p>
            {order.tracking && (
              <p className="pnote" style={{ marginTop: 8 }}>
                <strong>{td("tracking")}:</strong> {order.tracking.carrier} · {order.tracking.number}
                {order.tracking.url && (
                  <>
                    {" "}
                    <a href={order.tracking.url} target="_blank" rel="noopener noreferrer" className="otrack">
                      {td("trackingLink", { carrier: order.tracking.carrier })}
                    </a>
                  </>
                )}
              </p>
            )}
          </div>
        </aside>
      </div>
    );
  }

  return (
    <div className="on-site on-pay">
      <main id="main-content" className="wrap pmain">
        {body}
      </main>
    </div>
  );
}
