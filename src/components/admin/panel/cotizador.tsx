"use client";

// Cotizador del panel: simula el pedido de un cliente (modelos sueltos y
// paquetes listos) con el descuento por pares y el envío a su código postal.
// La mercancía se calcula al momento con las funciones del carrito; el envío y
// el total los confirma el servidor (/api/admin/cotizador). No crea pedidos.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Link } from "@/i18n/routing";
import { adminFetch, adminFetchFile, errorText } from "@/lib/admin/client";
import { summarizeCart, type CartInput } from "@/lib/broquel-catalog/cart";
import {
  CHECKOUT_MAX_PACKAGES,
  CHECKOUT_MAX_PAIRS_PER_MODEL,
  buildCartContext,
  type ShippingMethod,
} from "@/lib/broquel-catalog/order";
import type { AdminQuoteCatalog, AdminQuoteResult, AdminQuoteShippingOption } from "@/lib/orders/admin-quote-types";
import { INSTALLMENT_PLANS, getFinancedTotal } from "@/lib/payment-links/installments";
import { PanelError, PanelLoading, Switch, money } from "@/components/admin/panel/ui";
import { Spinner } from "@/components/admin/panel/kit";

const METHOD_LABEL: Record<ShippingMethod, string> = { estandar: "Envío estándar", express: "Envío exprés" };

const cleanCounts = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).filter(([, n]) => n > 0));

function Stepper({ value, max, label, onChange }: { value: number; max: number; label: string; onChange: (n: number) => void }) {
  const set = (n: number) => onChange(Math.min(max, Math.max(0, n)));
  return (
    <span className="pn-cz-step">
      <button type="button" onClick={() => set(value - 1)} disabled={value === 0} aria-label={`Quitar: ${label}`}>
        −
      </button>
      <input
        type="text"
        inputMode="numeric"
        value={value === 0 ? "" : String(value)}
        placeholder="0"
        onChange={(e) => set(Number(e.target.value.replace(/\D/g, "").slice(0, 3)) || 0)}
        aria-label={`Cantidad: ${label}`}
      />
      <button type="button" onClick={() => set(value + 1)} disabled={value >= max} aria-label={`Agregar: ${label}`}>
        +
      </button>
    </span>
  );
}

function Photo({ src, fallback }: { src: string | null; fallback: string }) {
  return (
    <span className="pn-tile">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" />
      ) : (
        fallback
      )}
    </span>
  );
}

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function Cotizador() {
  const [data, setData] = useState<AdminQuoteCatalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [pkgs, setPkgs] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [zip, setZip] = useState("");
  const [method, setMethod] = useState<ShippingMethod>("estandar");
  // null = lo que cobra la tienda (Configuración)
  const [insureChoice, setInsureChoice] = useState<boolean | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [locale, setLocale] = useState<"es" | "en">("es");
  // Resultado del servidor con la clave (carrito + C. P.) que lo pidió
  const [quoted, setQuoted] = useState<{ key: string; result?: AdminQuoteResult; error?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pdfBusy, setPdfBusy] = useState(false);
  const request = useRef(0);

  const load = useCallback(() => {
    adminFetch<AdminQuoteCatalog>("/api/admin/cotizador")
      .then((res) => {
        setLoadError(null);
        setData(res);
      })
      .catch((e) => setLoadError(errorText(e)));
  }, []);
  useEffect(load, [load]);

  const ctx = useMemo(() => (data ? buildCartContext(data.catalog, "es") : null), [data]);
  const cart: CartInput = useMemo(() => ({ qty: cleanCounts(qty), pkgs: cleanCounts(pkgs), pack: 0 }), [qty, pkgs]);
  const summary = useMemo(
    () => (ctx ? summarizeCart(cart, ctx.models, ctx.variants, ctx.packDiscount, ctx.tiers) : null),
    [cart, ctx]
  );
  const empty = !summary || summary.empty;
  const zipOk = /^\d{5}$/.test(zip);
  const insure = insureChoice ?? data?.storeInsures ?? false;
  const key = !empty && zipOk ? `${attempt}|${insure}|${zip}|${JSON.stringify(cart)}` : null;

  // Cotiza el envío cuando cambia la cotización o el C. P. (con espera)
  useEffect(() => {
    if (!key) return;
    const id = ++request.current;
    const timer = setTimeout(() => {
      adminFetch<AdminQuoteResult>("/api/admin/cotizador", { method: "POST", body: JSON.stringify({ cart, zip, insure }) })
        .then((result) => {
          if (request.current === id) setQuoted({ key, result });
        })
        .catch((e) => {
          if (request.current === id) setQuoted({ key, error: errorText(e) });
        });
    }, 600);
    return () => clearTimeout(timer);
    // key resume carrito, C. P., seguro e intento
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (loadError && !data) return <PanelError message={loadError} onRetry={load} />;
  if (!data || !ctx || !summary) return <PanelLoading text="Cargando precios del día…" />;
  if (!data.pricesAvailable) {
    return <PanelError message="Los precios no están disponibles en este momento." onRetry={load} />;
  }

  const current = key && quoted?.key === key ? quoted : null;
  const shipping = current?.result?.shipping ?? null;
  const shipLoading = !!key && !current;
  const option: AdminQuoteShippingOption | null =
    shipping?.options.find((o) => o.method === method) ?? shipping?.options[0] ?? null;
  // El servidor manda: si el precio del oro cambió, su mercancía es la buena
  const merchandise = current?.result?.merchandise ?? summary.total;
  const priceMoved = current?.result != null && Math.abs(current.result.merchandise - summary.total) > 0.5;
  const shipPrice = option && !option.pending ? option.price : 0;
  const total = Math.round((merchandise + shipPrice) * 100) / 100;
  const totalPairs = summary.customPairs + summary.packagePairs;
  const discountAmount = Math.max(0, summary.customSubtotal - summary.customTotal);
  const complete = !!option && !option.pending;
  const nextTier = summary.customPairs > 0 ? ctx.tiers.find((t) => t.minPairs > summary.customPairs && t.percent > summary.discount) : null;

  const q = query.trim().toLowerCase();
  const models = data.catalog.models.filter(
    (m) => ctx.models.has(m.code) && (!q || m.code.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
  );
  const packages = data.catalog.packages.filter((p) => ctx.variants.has(String(p.pairs)));

  const clear = () => {
    setQty({});
    setPkgs({});
    setZip("");
    setMethod("estandar");
    setInsureChoice(null);
    setCustomerName("");
  };

  const requote = () => {
    load();
    setAttempt((n) => n + 1);
  };

  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      const { blob, fileName } = await adminFetchFile("/api/admin/cotizador/pdf", {
        method: "POST",
        body: JSON.stringify({
          cart,
          zip: option ? zip : "",
          place: shipping?.place,
          carrier: option?.carrier,
          method: option?.method ?? "estandar",
          token: option?.token,
          expectedTotal: total,
          customerName,
          locale,
        }),
      });
      saveBlob(blob, fileName ?? "Cotizacion_Oro_Nacional.pdf");
    } catch (e) {
      toast.error("No se pudo generar el PDF", { description: errorText(e) });
      requote();
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="c-cotizador">
      <p className="pn-cz-intro">
        Simula el pedido de un cliente y ve el precio final con envío. Usa los mismos precios, descuentos y tarifas que
        cobra la tienda. No crea pedidos ni guías.
      </p>
      <div className="pn-cz">
        <div className="pn-stack">
          <section className="card pn-cz-card">
            <h2>1. Paquetes listos</h2>
            {packages.length === 0 && <p className="pn-note">No hay paquetes a la venta.</p>}
            <div className="pn-cz-list">
              {packages.map((p) => {
                const k = String(p.pairs);
                return (
                  <div key={k} className={`pn-cz-item${pkgs[k] ? " on" : ""}`}>
                    <Photo src={p.photo} fallback={k} />
                    <span className="pn-cz-txt">
                      <strong>Paquete de {p.pairs} pares</strong>
                      <span>{money(p.price)}</span>
                    </span>
                    <Stepper
                      value={pkgs[k] ?? 0}
                      max={CHECKOUT_MAX_PACKAGES}
                      label={`paquete de ${p.pairs} pares`}
                      onChange={(n) => setPkgs((s) => ({ ...s, [k]: n }))}
                    />
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card pn-cz-card">
            <div className="pn-bar">
              <h2>2. Modelos por par</h2>
              <input
                className="in"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar clave o nombre"
                aria-label="Buscar modelo"
                style={{ width: 240, maxWidth: "100%" }}
              />
            </div>
            {models.length === 0 && <p className="pn-note">Ningún modelo a la venta coincide con «{query}».</p>}
            <div className="pn-cz-list pn-cz-models">
              {models.map((m) => (
                <div key={m.code} className={`pn-cz-item${qty[m.code] ? " on" : ""}`}>
                  <Photo src={m.photo} fallback={m.code.slice(0, 3)} />
                  <span className="pn-cz-txt">
                    <strong>{m.code}</strong>
                    <span title={m.name}>{m.name}</span>
                    <span>{money(m.price)} por par</span>
                  </span>
                  <Stepper
                    value={qty[m.code] ?? 0}
                    max={CHECKOUT_MAX_PAIRS_PER_MODEL}
                    label={`pares de ${m.code}`}
                    onChange={(n) => setQty((s) => ({ ...s, [m.code]: n }))}
                  />
                </div>
              ))}
            </div>
          </section>
        </div>

        <section className="card pn-cz-card pn-cz-sum" aria-label="Cotización">
          <div className="pn-bar">
            <h2>Cotización</h2>
            {(!empty || zip) && (
              <button type="button" className="btn btn-line btn-sm" onClick={clear}>
                Empezar de nuevo
              </button>
            )}
          </div>

          <div className="fld">
            <label className="lbl" htmlFor="cz-zip">
              Código postal de entrega
            </label>
            <input
              id="cz-zip"
              className="in"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Ej. 06600"
              value={zip}
              onChange={(e) => setZip(e.target.value.replace(/\D/g, "").slice(0, 5))}
            />
          </div>

          <div className="pn-cz-ins">
            <span className="pn-cz-txt">
              <strong>Asegurar el envío</strong>
              <span>Cubre el valor de la mercancía (seguro de Envia)</span>
            </span>
            <Switch checked={insure} onChange={setInsureChoice} label="Asegurar el envío por el valor de la mercancía" />
          </div>
          {insure !== data.storeInsures && (
            <p className="pn-note">
              {data.storeInsures
                ? "Ojo: la tienda sí cobra el envío con seguro. "
                : "Ojo: la tienda hoy cobra el envío sin seguro. "}
              Se cambia en{" "}
              <Link href="/admin/configuracion" style={{ textDecoration: "underline" }}>
                Configuración › Envíos con Envia
              </Link>
              .
            </p>
          )}

          {empty ? (
            <p className="pn-empty">Agrega paquetes o modelos para ver el desglose.</p>
          ) : (
            <>
              <div className="pn-cz-lines">
                {summary.packageLines.map((l) => {
                  const contents = Object.entries(data.contents[l.pairs] ?? {});
                  return (
                    <div key={l.key}>
                      <div className="pn-cz-line">
                        <span>
                          {l.count} × Paquete de {l.pairs} pares
                        </span>
                        <b>{money(l.subtotal)}</b>
                      </div>
                      {contents.length > 0 && (
                        <details className="pn-cz-det">
                          <summary>Ver qué incluye</summary>
                          {contents.map(([code, n]) => `${code} × ${n}`).join(" · ")}
                        </details>
                      )}
                    </div>
                  );
                })}
                {summary.modelLines.map((l) => (
                  <div key={l.code} className="pn-cz-line">
                    <span>
                      {l.pairs} × {l.code} <small>({money(l.price)} por par)</small>
                    </span>
                    <b>{money(l.pairs * (l.price ?? 0))}</b>
                  </div>
                ))}
                {discountAmount > 0 && (
                  <div className="pn-cz-line pn-cz-disc">
                    <span>
                      Descuento por {summary.customPairs} pares ({summary.discount} %)
                    </span>
                    <b>−{money(discountAmount)}</b>
                  </div>
                )}
                <div className="pn-cz-line pn-cz-sub">
                  <span>Mercancía · {totalPairs} {totalPairs === 1 ? "par" : "pares"}</span>
                  <b>{money(merchandise)}</b>
                </div>
              </div>

              {nextTier && (
                <p className="pn-note">
                  Con {nextTier.minPairs - summary.customPairs} {nextTier.minPairs - summary.customPairs === 1 ? "par suelto" : "pares sueltos"} más,
                  el descuento sube a {nextTier.percent} %.
                </p>
              )}
              {priceMoved && (
                <div className="pn-alert" role="alert">
                  <span>Los precios cambiaron mientras cotizabas.</span>
                  <button type="button" className="btn btn-line btn-sm" onClick={requote}>
                    Actualizar
                  </button>
                </div>
              )}

              <div className="pn-cz-ship" aria-live="polite">
                {!zipOk && <p className="pn-note">Escribe el código postal para sumar el envío.</p>}
                {shipLoading && (
                  <p className="pn-note pn-cz-load">
                    <Spinner /> Cotizando el envío…
                  </p>
                )}
                {current?.error && <PanelError message={current.error} onRetry={requote} />}
                {shipping?.source === "cp_desconocido" && (
                  <div className="pn-alert bad" role="alert">
                    No encontramos el código postal {shipping.zip}. Revísalo.
                  </div>
                )}
                {shipping?.source === "respaldo" && (
                  <div className="pn-alert" role="alert">
                    <span>
                      Envia no dio tarifas para este envío{insure ? " con seguro" : ""}. Se muestra la tarifa fija de Configuración, que es la que
                      cobraría la tienda ahora.
                    </span>
                    <button type="button" className="btn btn-line btn-sm" onClick={requote}>
                      Reintentar
                    </button>
                  </div>
                )}
                {shipping && shipping.options.length > 0 && (
                  <fieldset className="pn-cz-opts">
                    <legend>
                      Envío{shipping.place ? ` a ${shipping.place}` : ""}
                      {shipping.source === "fijo" ? " (tarifa fija)" : shipping.source === "zonas" ? " (tarifa por zona, con seguro)" : ""}
                    </legend>
                    {shipping.options.map((o) => (
                      <label key={o.method} className={option?.method === o.method ? "on" : ""}>
                        <input
                          type="radio"
                          name="cz-ship"
                          checked={option?.method === o.method}
                          onChange={() => setMethod(o.method)}
                        />
                        <span className="pn-cz-txt">
                          <strong>{METHOD_LABEL[o.method]}</strong>
                          <span>{[o.carrier, o.estimate].filter(Boolean).join(" · ")}</span>
                          {o.insurance > 0 && <span>Incluye {money(o.insurance)} de seguro</span>}
                          {o.cost != null && Math.abs(o.cost - o.price) >= 1 && (
                            <span>La guía te cuesta {money(o.cost)}</span>
                          )}
                        </span>
                        <b>{o.pending ? "Por confirmar" : o.free ? "Gratis" : money(o.price)}</b>
                      </label>
                    ))}
                  </fieldset>
                )}
              </div>

              {option && !option.pending && (
                <div>
                  <div className="pn-cz-line">
                    <span>{METHOD_LABEL[option.method]}</span>
                    <b>{option.free ? "Gratis" : money(option.price - option.insurance)}</b>
                  </div>
                  {option.insurance > 0 && (
                    <div className="pn-cz-line">
                      <span>Seguro por {money(Math.round(merchandise))}</span>
                      <b>{money(option.insurance)}</b>
                    </div>
                  )}
                </div>
              )}

              <div className="pn-cz-total">
                <span>{complete ? "Total final con envío" : "Total sin envío"}</span>
                <b>{money(total)}</b>
                <small>
                  MXN, IVA incluido · {money(Math.round((total / totalPairs) * 100) / 100)} por par{complete ? " con envío" : ""}
                </small>
              </div>

              {complete && (
                <details className="pn-cz-det">
                  <summary>Si paga a meses con intereses</summary>
                  {INSTALLMENT_PLANS.map((plan) => {
                    const f = getFinancedTotal(total, plan.months);
                    return f?.meetsMinimum ? (
                      <div key={plan.months} className="pn-cz-line">
                        <span>
                          {plan.months} pagos de {money(f.monthly)}
                        </span>
                        <b>{money(f.total)}</b>
                      </div>
                    ) : null;
                  })}
                </details>
              )}

              <div className="pn-cz-pdf">
                <div className="fld">
                  <label className="lbl" htmlFor="cz-name">
                    Nombre del cliente (opcional)
                  </label>
                  <input id="cz-name" className="in" maxLength={80} value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                </div>
                <div className="fld">
                  <label className="lbl" htmlFor="cz-lang">
                    Idioma del PDF
                  </label>
                  <select id="cz-lang" className="in" value={locale} onChange={(e) => setLocale(e.target.value === "en" ? "en" : "es")}>
                    <option value="es">Español</option>
                    <option value="en">Inglés</option>
                  </select>
                </div>
              </div>
              <button type="button" className="btn btn-pri" onClick={downloadPdf} disabled={pdfBusy || shipLoading || priceMoved}>
                {pdfBusy && <Spinner />}
                {pdfBusy ? "Preparando…" : complete ? "Descargar cotización en PDF" : "Descargar PDF sin envío"}
              </button>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
