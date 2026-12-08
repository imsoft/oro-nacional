"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import Image from "next/image";
import { Check, Copy, ExternalLink, Link2, Mail, MessageCircle, Plus, Search, Trash2, XCircle } from "lucide-react";
import { Pill, type PillTone } from "@/components/admin/panel/ui";
import { EmptyState, Field, PanelDialog, PanelHead, PanelTabs, PanelTabPanel, Spinner } from "@/components/admin/panel/kit";
import { adminFetch, errorText } from "@/lib/admin/client";
import { supabase } from "@/lib/supabase/client";
import { getAllProducts } from "@/lib/supabase/products";
import { getStoreSettings } from "@/lib/supabase/settings";
import { getPricingParameters } from "@/lib/supabase/pricing";
import type { ProductListItem, ProductSize } from "@/types/product";
import { toast } from "sonner";
import { normalizeWhatsAppNumber } from "@/lib/whatsapp";
import {
  INSTALLMENT_PLANS,
  getFinancedTotal,
  getStripeBreakdown,
} from "@/lib/payment-links/installments";

type Currency = "MXN" | "USD";
type Mode = "products" | "amount";

interface SelectedItem {
  key: string;
  product: ProductListItem;
  size: string | null;
  quantity: number;
}

interface GeneratedLink {
  orderId: string;
  orderNumber: string;
  url: string;
  expiresAt: string | null;
  total: number;
  currency: Currency;
  baseAmount: number;
  installmentsEnabled: boolean;
  installmentsMonths: number | null;
}

interface LinkRow {
  id: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  description: string | null;
  total: number;
  currency: Currency;
  paymentStatus: "Pendiente" | "Pagado" | "Fallido" | "Reembolsado";
  status: "Pendiente" | "Procesando" | "Enviado" | "Entregado" | "Cancelado";
  url: string | null;
  expiresAt: string | null;
  installmentsEnabled: boolean;
  installmentsMonths: number | null;
  installmentsPlan: number | null;
  createdAt: string;
}

const DEFAULT_EXCHANGE_RATE = 18;
const NO_SIZE = "__none__";

const formatMoney = (amount: number, currency: Currency) =>
  new Intl.NumberFormat(currency === "USD" ? "en-US" : "es-MX", {
    style: "currency",
    currency,
  }).format(amount);

const formatDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("es-MX", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";

/** Mismo criterio de precio que el servidor, solo para la vista previa. */
const previewUnitPrice = (
  product: ProductListItem,
  sizeName: string | null,
  currency: Currency,
  exchangeRate: number
): number => {
  const sizes = [...(product.sizes || [])].sort(
    (a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)
  );
  const size: ProductSize | undefined = sizeName
    ? sizes.find((s) => s.size === sizeName)
    : sizes[0];
  const sizePrice = size?.price && size.price > 0 ? size.price : null;
  const mxn = sizePrice ?? (product.base_price && product.base_price > 0 ? product.base_price : product.price) ?? 0;
  if (currency === "MXN") return mxn;
  const fixedUsd = sizePrice && size?.price_usd && size.price_usd > 0 ? size.price_usd : null;
  return fixedUsd ?? mxn / exchangeRate;
};

/**
 * Desglose del enlace: precio base, incremento por financiamiento (si es a
 * meses), total que paga el cliente, comisiones de Stripe y neto estimado.
 */
function LinkBreakdown({
  base,
  currency,
  fees,
  exchangeRate,
  months,
  t,
}: {
  base: number;
  currency: Currency;
  fees: { percentage: number; fixedFeeMXN: number };
  exchangeRate: number;
  months: number | null;
  t: ReturnType<typeof useTranslations>;
}) {
  if (base <= 0) return null;
  const financed = months && currency === "MXN" ? getFinancedTotal(base, months) : null;
  const total = financed?.total ?? base;
  const b = getStripeBreakdown({
    total,
    currency,
    fees,
    exchangeRate,
    installmentRate: financed?.plan.rate ?? 0,
  });
  const row = (label: string, value: string) => (
    <div className="pn-line">
      <span className="pn-muted">{label}</span>
      <span style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{value}</span>
    </div>
  );

  return (
    <div className="pn-stack" style={{ gap: 10 }}>
      <div>
        {row(t("breakdownBase"), formatMoney(base, currency))}
        {financed && row(t("breakdownFinancing", { months: financed.plan.months }), formatMoney(financed.financing, currency))}
      </div>

      <div className="pn-box gold">
        <div className="pn-pl-total">
          <strong>{t("breakdownLinkTotal")}</strong>
          <b>{formatMoney(total, currency)}</b>
        </div>
        {financed && (
          <p className="pn-hint">
            {t("breakdownMonthly", { months: financed.plan.months, monthly: formatMoney(financed.monthly, currency) })}
          </p>
        )}
        {financed && !financed.meetsMinimum && (
          <p className="pn-err">{t("breakdownPlanMin", { min: formatMoney(financed.plan.minMXN, "MXN") })}</p>
        )}
      </div>

      <div>
        <h3 className="pn-h3">{t("breakdownTitle")}</h3>
        {financed &&
          row(
            t("breakdownFinancingFee", { rate: (financed.plan.rate * 100).toFixed(1) }),
            `− ${formatMoney(b.financingFee, currency)}`
          )}
        {row(
          t("breakdownStripeFee", { percentage: b.percentageLabel, fixed: formatMoney(b.fixedFee, currency) }),
          `− ${formatMoney(b.ordinaryFee, currency)}`
        )}
        <div className="pn-pl-net">
          <span>{t("breakdownNet")}</span>
          <b>{formatMoney(b.net, currency)}</b>
        </div>
      </div>
      <p className="pn-note">{t("breakdownNote")}</p>
    </div>
  );
}

export default function PaymentLinksAdmin() {
  const t = useTranslations("admin.paymentLinks");

  const [mode, setMode] = useState<Mode>("products");
  const [currency, setCurrency] = useState<Currency>("MXN");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerWhatsapp, setCustomerWhatsapp] = useState("");
  // Meses con intereses (solo MXN): el admin fija el plazo del enlace
  const [installmentsEnabled, setInstallmentsEnabled] = useState(false);
  const [installmentsMonths, setInstallmentsMonths] = useState<number>(INSTALLMENT_PLANS[0].months);

  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [isLoadingProducts, setIsLoadingProducts] = useState(true);
  const [exchangeRate, setExchangeRate] = useState(DEFAULT_EXCHANGE_RATE);
  // Comisión de Stripe México: porcentaje + cuota fija (en MXN) + IVA sobre la comisión
  const [stripeFees, setStripeFees] = useState({ percentage: 0.036, fixedFeeMXN: 3 });
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<SelectedItem[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<GeneratedLink | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const [links, setLinks] = useState<LinkRow[]>([]);
  const [isLoadingLinks, setIsLoadingLinks] = useState(true);
  // Momento de la última carga, para marcar enlaces vencidos sin leer el reloj en el render
  const [now, setNow] = useState(0);
  // «Correo» (Panel.dc.html): mandar el link al cliente con Resend
  const [emailFor, setEmailFor] = useState<{ orderId: string; orderNumber: string; email: string } | null>(null);
  const [emailSending, setEmailSending] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  // «Cancelar» un link sin pagar
  const [cancelFor, setCancelFor] = useState<LinkRow | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const getAccessToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }, []);

  const loadLinks = useCallback(async () => {
    try {
      const token = await getAccessToken();
      if (!token) {
        toast.error(t("sessionError"));
        return;
      }
      const response = await fetch("/api/admin/payment-links", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("load_failed");
      const data = await response.json();
      setLinks(data.links || []);
      setNow(Date.now());
    } catch {
      toast.error(t("loadError"));
    } finally {
      setIsLoadingLinks(false);
    }
  }, [getAccessToken, t]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [productsData, settings, pricing] = await Promise.all([
        getAllProducts(),
        getStoreSettings(),
        getPricingParameters().catch(() => null),
        loadLinks(),
      ]);
      if (cancelled) return;
      if (pricing && pricing.stripePercentage > 0) {
        setStripeFees({ percentage: pricing.stripePercentage, fixedFeeMXN: pricing.stripeFixedFee });
      }
      setProducts(productsData.filter((p) => p.is_active));
      const rate = Number(settings?.exchange_rate);
      if (Number.isFinite(rate) && rate > 0) setExchangeRate(rate);
      setIsLoadingProducts(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadLinks]);

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return [];
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          (p.category_name || "").toLowerCase().includes(term)
      )
      .slice(0, 8);
  }, [products, search]);

  const addProduct = (product: ProductListItem) => {
    const sizes = [...(product.sizes || [])].sort(
      (a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)
    );
    const size = sizes[0]?.size ?? null;
    setSelected((prev) => [
      ...prev,
      { key: `${product.id}-${Date.now()}`, product, size, quantity: 1 },
    ]);
    setSearch("");
  };

  const updateItem = (key: string, patch: Partial<SelectedItem>) => {
    setSelected((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  };

  const removeItem = (key: string) => {
    setSelected((prev) => prev.filter((item) => item.key !== key));
  };

  const previewTotal = useMemo(() => {
    if (mode === "amount") {
      const value = Number(amount);
      return Number.isFinite(value) && value > 0 ? value : 0;
    }
    return selected.reduce(
      (sum, item) =>
        sum + previewUnitPrice(item.product, item.size, currency, exchangeRate) * item.quantity,
      0
    );
  }, [mode, amount, selected, currency, exchangeRate]);

  const installmentsActive = installmentsEnabled && currency === "MXN";
  const previewFinanced = installmentsActive ? getFinancedTotal(previewTotal, installmentsMonths) : null;

  const copyToClipboard = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      toast.success(t("copied"));
      setTimeout(() => setCopiedUrl((current) => (current === url ? null : current)), 2000);
    } catch {
      toast.error(t("createError"));
    }
  };

  const buildWhatsappUrl = (
    link: { url: string; total: number; currency: Currency; expiresAt: string | null },
    name: string,
    phone: string
  ) => {
    const digits = normalizeWhatsAppNumber(phone);
    const values = {
      name: name.trim(),
      total: formatMoney(link.total, link.currency),
      url: link.url,
      date: formatDate(link.expiresAt),
    };
    const message = name.trim() ? t("whatsappMessage", values) : t("whatsappMessageNoName", values);
    return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  };

  const openEmail = (orderId: string, orderNumber: string, email: string) => {
    setEmailError(null);
    setEmailFor({ orderId, orderNumber, email });
  };

  const sendEmail = async () => {
    if (!emailFor) return;
    // Misma revisión que el servidor, para avisar antes de mandar
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailFor.email.trim())) {
      setEmailError(t("emailInvalid"));
      return;
    }
    setEmailSending(true);
    setEmailError(null);
    try {
      const res = await adminFetch<{ to: string }>("/api/admin/payment-links/email", {
        method: "POST",
        body: JSON.stringify({ orderId: emailFor.orderId, email: emailFor.email.trim() }),
      });
      toast.success(t("emailSent", { email: res.to }));
      setEmailFor(null);
    } catch (e) {
      setEmailError(errorText(e));
    } finally {
      setEmailSending(false);
    }
  };

  const cancelLink = async () => {
    if (!cancelFor) return;
    setCancelling(true);
    try {
      await adminFetch("/api/admin/payment-links/cancel", {
        method: "POST",
        body: JSON.stringify({ orderId: cancelFor.id }),
      });
      toast.success(t("cancelDone"), { description: cancelFor.orderNumber });
      if (result?.orderId === cancelFor.id) setResult(null);
      setCancelFor(null);
      loadLinks();
    } catch (e) {
      toast.error(t("cancelError"), { description: errorText(e) });
    } finally {
      setCancelling(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (mode === "products" && selected.length === 0) {
      toast.error(t("validationItems"));
      return;
    }
    if (mode === "amount") {
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0) {
        toast.error(t("validationAmount"));
        return;
      }
      if (!description.trim()) {
        toast.error(t("validationDescription"));
        return;
      }
    }

    setIsSubmitting(true);
    setResult(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        toast.error(t("sessionError"));
        return;
      }

      const response = await fetch("/api/admin/payment-links", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          kind: mode,
          currency,
          description: description.trim() || undefined,
          customer_name: customerName.trim() || undefined,
          customer_email: customerEmail.trim() || undefined,
          customer_whatsapp: customerWhatsapp.trim() || undefined,
          installments_enabled: installmentsEnabled && currency === "MXN",
          installments_months: installmentsEnabled && currency === "MXN" ? installmentsMonths : undefined,
          ...(mode === "amount"
            ? { amount: Math.round(Number(amount) * 100) / 100 }
            : {
                items: selected.map((item) => ({
                  product_id: item.product.id,
                  size: item.size,
                  quantity: Math.max(1, item.quantity),
                })),
              }),
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(t("createError"), { description: data.error });
        return;
      }

      setResult(data as GeneratedLink);
      toast.success(t("linkReady"));
      setSelected([]);
      setAmount("");
      setDescription("");
      loadLinks();
    } catch {
      toast.error(t("createError"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const linkStatus = (link: LinkRow): { label: string; tone: PillTone } => {
    if (link.paymentStatus === "Pagado") {
      return { label: t("statusPaid"), tone: "ok" };
    }
    if (link.paymentStatus === "Fallido") {
      return { label: t("statusFailed"), tone: "bad" };
    }
    // Un enlace vencido queda Cancelado por el webhook; mostrarlo como Vencido
    if (link.expiresAt && new Date(link.expiresAt).getTime() < now) {
      return { label: t("statusExpired"), tone: "mute" };
    }
    if (link.status === "Cancelado") {
      return { label: t("statusCancelled"), tone: "mute" };
    }
    return { label: t("statusPending"), tone: "warn" };
  };

  return (
    <div className="c-link pn-stack">
      <PanelHead title={t("title")} sub={t("subtitle")} />

      <form onSubmit={handleSubmit} className="pn-cols">
        {/* Formulario (Panel.dc.html: «Generar link de pago») */}
        <div className="card pn-main pn-pl-card pn-stack" style={{ gap: 16 }}>
          <PanelTabs
            label={t("title")}
            idBase="pl-mode"
            tabs={[
              { id: "products", label: t("tabProducts") },
              { id: "amount", label: t("tabAmount") },
            ]}
            value={mode}
            onChange={(value) => setMode(value as Mode)}
          />

          {mode === "products" && (
            <PanelTabPanel id="products" idBase="pl-mode">
              <div className="pn-stack">
                <div className="pn-pl-search">
                  <label className="lbl" htmlFor="pl-search">
                    {t("product")}
                  </label>
                  <span className="pn-inicon">
                    <Search size={16} aria-hidden="true" />
                    <input
                      id="pl-search"
                      className="in"
                      type="search"
                      autoComplete="off"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={isLoadingProducts ? t("loadingProducts") : t("searchProducts")}
                      disabled={isLoadingProducts}
                    />
                  </span>
                  {search.trim() && (
                    <div className="pn-suggest">
                      {filteredProducts.length === 0 ? (
                        <p className="pn-note" style={{ padding: 12 }}>
                          {t("noProducts")}
                        </p>
                      ) : (
                        filteredProducts.map((product) => (
                          <button key={product.id} type="button" onClick={() => addProduct(product)}>
                            <span className="pn-tile" style={{ position: "relative", flex: "0 0 38px" }}>
                              {product.primary_image && (
                                <Image src={product.primary_image} alt="" fill sizes="38px" style={{ objectFit: "cover" }} />
                              )}
                            </span>
                            <span style={{ minWidth: 0, flex: 1 }}>
                              <span className="pn-trunc" style={{ fontWeight: 600 }}>
                                {product.name}
                              </span>
                              <span className="pn-trunc pn-muted" style={{ fontSize: 12 }}>
                                {product.category_name} ·{" "}
                                {formatMoney(previewUnitPrice(product, null, currency, exchangeRate), currency)}
                              </span>
                            </span>
                            <Plus size={16} aria-hidden="true" />
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="pn-h3">{t("selectedProducts")}</h3>
                  {selected.length === 0 ? (
                    <p className="pn-box pn-muted" style={{ margin: 0, textAlign: "center", borderStyle: "dashed" }}>
                      {t("noSelected")}
                    </p>
                  ) : (
                    <div className="card pn-tablewrap">
                      <table className="pn-table pn-cards">
                        <thead>
                          <tr>
                            <th>{t("product")}</th>
                            <th>{t("size")}</th>
                            <th>{t("quantity")}</th>
                            <th className="num">{t("unitPrice")}</th>
                            <th>
                              <span className="sr-only">{t("remove")}</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {selected.map((item) => {
                            const sizes = [...(item.product.sizes || [])].sort(
                              (a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)
                            );
                            return (
                              <tr key={item.key}>
                                <td className="pn-cardtitle pn-strong">{item.product.name}</td>
                                <td data-label={t("size")}>
                                  {sizes.length > 0 ? (
                                    <select
                                      className="in"
                                      aria-label={`${t("size")} · ${item.product.name}`}
                                      value={item.size ?? NO_SIZE}
                                      onChange={(e) =>
                                        updateItem(item.key, { size: e.target.value === NO_SIZE ? null : e.target.value })
                                      }
                                      style={{ width: 120 }}
                                    >
                                      {sizes.map((size) => (
                                        <option key={size.id} value={size.size}>
                                          {size.size}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <span className="pn-muted">{t("noSize")}</span>
                                  )}
                                </td>
                                <td data-label={t("quantity")}>
                                  <input
                                    className="in"
                                    type="number"
                                    min={1}
                                    max={99}
                                    aria-label={`${t("quantity")} · ${item.product.name}`}
                                    value={item.quantity === 0 ? "" : item.quantity}
                                    onChange={(e) =>
                                      // Permitir borrar el campo mientras se escribe; se corrige al salir
                                      updateItem(item.key, {
                                        quantity: e.target.value === "" ? 0 : Math.min(99, Math.floor(Number(e.target.value) || 0)),
                                      })
                                    }
                                    onBlur={() => {
                                      if (item.quantity < 1) updateItem(item.key, { quantity: 1 });
                                    }}
                                    style={{ width: 76 }}
                                  />
                                </td>
                                <td className="num" data-label={t("unitPrice")} style={{ whiteSpace: "nowrap" }}>
                                  {formatMoney(previewUnitPrice(item.product, item.size, currency, exchangeRate), currency)}
                                </td>
                                <td className="pn-cardactions">
                                  <button
                                    type="button"
                                    className="btn btn-red btn-icon"
                                    onClick={() => removeItem(item.key)}
                                    aria-label={`${t("remove")} ${item.product.name}`}
                                    title={t("remove")}
                                  >
                                    <Trash2 size={16} aria-hidden="true" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <Field
                  htmlFor="description-products"
                  label={
                    <>
                      {t("description")}{" "}
                      <span className="pn-muted" style={{ fontWeight: 500 }}>
                        {t("optional")}
                      </span>
                    </>
                  }
                >
                  <input
                    id="description-products"
                    className="in"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t("descriptionOptionalPlaceholder")}
                    maxLength={200}
                  />
                </Field>
              </div>
            </PanelTabPanel>
          )}

          {mode === "amount" && (
            <PanelTabPanel id="amount" idBase="pl-mode">
              <div className="pn-form">
                <Field htmlFor="amount" label={t("amount")} required>
                  <input
                    id="amount"
                    className="in"
                    required
                    type="number"
                    min={0.01}
                    step={0.01}
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    style={{ textAlign: "right", fontWeight: 700 }}
                  />
                </Field>
                <Field htmlFor="description-amount" label={t("description")} required>
                  <input
                    id="description-amount"
                    className="in"
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t("descriptionPlaceholder")}
                    maxLength={200}
                  />
                </Field>
              </div>
            </PanelTabPanel>
          )}

          {/* Campos comunes */}
          <div className="pn-form pn-pl-sep">
            <Field htmlFor="pl-currency" label={t("currency")}>
              <select
                id="pl-currency"
                className="in"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
              >
                <option value="MXN">Pesos (MXN)</option>
                <option value="USD">Dólares (USD)</option>
              </select>
            </Field>
          </div>

          <div>
            <h3 className="pn-h3">{t("customerData")}</h3>
            <div className="pn-form">
              <Field htmlFor="customer-name" label={t("customerName")}>
                <input
                  id="customer-name"
                  className="in"
                  autoComplete="off"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  maxLength={200}
                />
              </Field>
              <Field htmlFor="customer-email" label={t("customerEmail")}>
                <input
                  id="customer-email"
                  className="in"
                  autoComplete="off"
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  maxLength={200}
                />
              </Field>
              <Field htmlFor="customer-whatsapp" label={t("customerWhatsapp")}>
                <input
                  id="customer-whatsapp"
                  className="in"
                  autoComplete="off"
                  inputMode="tel"
                  type="tel"
                  value={customerWhatsapp}
                  onChange={(e) => setCustomerWhatsapp(e.target.value)}
                  placeholder={t("whatsappHint")}
                  maxLength={40}
                />
              </Field>
            </div>
          </div>

          {/* Meses con intereses */}
          <div className="pn-box pn-stack" style={{ gap: 10 }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
              <button
                type="button"
                role="switch"
                id="installments-switch"
                className="sw"
                aria-checked={installmentsActive}
                aria-describedby="installments-hint"
                disabled={currency !== "MXN"}
                onClick={() => setInstallmentsEnabled((value) => !value)}
                style={{ marginTop: 1 }}
              >
                <i />
              </button>
              <div>
                <label htmlFor="installments-switch" style={{ fontWeight: 600, cursor: "pointer" }}>
                  {t("installmentsLabel")}
                </label>
                <p id="installments-hint" className="pn-hint" style={{ marginTop: 2 }}>
                  {currency === "MXN" ? t("installmentsHint") : t("installmentsOnlyMxn")}
                </p>
              </div>
            </div>

            {installmentsActive && (
              <fieldset className="pn-pl-plans">
                <legend className="lbl">{t("installmentsPlanLabel")}</legend>
                {INSTALLMENT_PLANS.map((plan) => {
                  const financed = getFinancedTotal(previewTotal, plan.months);
                  const belowMin = Boolean(financed && !financed.meetsMinimum);
                  const checked = installmentsMonths === plan.months;
                  return (
                    <label key={plan.months} className={`pn-opt${belowMin ? " dim" : ""}`}>
                      <input
                        type="radio"
                        name="installments-plan"
                        value={plan.months}
                        checked={checked}
                        onChange={() => setInstallmentsMonths(plan.months)}
                      />
                      <span style={{ flex: 1 }}>
                        {t("installmentsPlanOption", { months: plan.months, rate: (plan.rate * 100).toFixed(1) })}
                        {belowMin && (
                          <span className="pn-err" style={{ display: "block", margin: 0 }}>
                            {t("breakdownPlanMin", { min: formatMoney(plan.minMXN, "MXN") })}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            )}
          </div>
        </div>

        {/* Resultado, vista previa del cobro y botón */}
        <div className="pn-aside pn-sticky pn-stack">
          {/* Resultado: solo aparece cuando ya hay un enlace */}
          {result && (
            <section className="card pn-pl-result" aria-live="polite">
              <h2 style={{ display: "flex", alignItems: "center", gap: 6, color: "#3F5A48" }}>
                <Check size={16} aria-hidden="true" />
                {t("linkReady")}
              </h2>
              <p className="sub" style={{ marginBottom: 10 }}>
                {t("order")}{" "}
                <span className="pn-code" style={{ fontWeight: 700, color: "#1B1515" }}>
                  {result.orderNumber}
                </span>
              </p>
              <LinkBreakdown
                base={result.baseAmount}
                currency={result.currency}
                fees={stripeFees}
                exchangeRate={exchangeRate}
                months={result.installmentsEnabled ? result.installmentsMonths : null}
                t={t}
              />
              <div className="pn-pl-url">
                <code className="pn-code" style={{ userSelect: "all" }}>
                  {result.url}
                </code>
                <p className="pn-hint">{t("expiresAt", { date: formatDate(result.expiresAt) })}</p>
                <div className="pn-actions" style={{ marginTop: 8 }}>
                  <button type="button" className="btn btn-line btn-sm" onClick={() => copyToClipboard(result.url)}>
                    {copiedUrl === result.url ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    {t("copy")}
                  </button>
                  <a
                    className="btn btn-wa btn-sm"
                    href={buildWhatsappUrl(result, customerName, customerWhatsapp)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle size={14} aria-hidden="true" />
                    {t("sendWhatsapp")}
                  </a>
                  <button
                    type="button"
                    className="btn btn-line btn-sm"
                    onClick={() => openEmail(result.orderId, result.orderNumber, customerEmail)}
                  >
                    <Mail size={14} aria-hidden="true" />
                    {t("sendEmail")}
                  </button>
                </div>
              </div>
            </section>
          )}

          <section className="card">
            {previewTotal > 0 ? (
              <LinkBreakdown
                base={previewTotal}
                currency={currency}
                fees={stripeFees}
                exchangeRate={exchangeRate}
                months={installmentsActive ? installmentsMonths : null}
                t={t}
              />
            ) : (
              <p className="pn-note">{t("breakdownEmpty")}</p>
            )}
          </section>

          <div className="pn-stack" style={{ gap: 8 }}>
            <button type="submit" className="btn btn-pri" disabled={isSubmitting} style={{ width: "100%" }}>
              {isSubmitting ? (
                <>
                  <Spinner />
                  {t("generating")}
                </>
              ) : (
                <>
                  <Link2 size={16} aria-hidden="true" />
                  {t("generate")}
                </>
              )}
            </button>
            <p className="pn-note">
              {previewTotal > 0
                ? installmentsActive && previewFinanced
                  ? t("generateNoteInstallments", {
                      total: formatMoney(previewFinanced.total, currency),
                      months: installmentsMonths,
                    })
                  : t("generateNoteCash", { total: formatMoney(previewTotal, currency) })
                : t("previewNote")}
            </p>
          </div>
        </div>
      </form>

      {/* Historial (Panel.dc.html: «Links generados») */}
      <section className="pn-stack" style={{ gap: 8 }} aria-labelledby="pl-history">
        <h2 id="pl-history" className="pn-pl-h2">
          {t("history")}
        </h2>
        {isLoadingLinks ? (
          <div className="card pn-empty" role="status" aria-label={t("history")}>
            <Spinner size={18} />
          </div>
        ) : links.length === 0 ? (
          <div className="card">
            <EmptyState title={t("noLinks")} />
          </div>
        ) : (
          <div className="card pn-tablewrap">
            <table className="pn-table pn-cards">
              <thead>
                <tr>
                  <th>{t("colNumber")}</th>
                  <th>{t("colDescription")}</th>
                  <th>{t("colCustomer")}</th>
                  <th className="num">{t("colTotal")}</th>
                  <th>{t("colStatus")}</th>
                  <th>{t("colExpires")}</th>
                  <th className="num">{t("colActions")}</th>
                </tr>
              </thead>
              <tbody>
                {links.map((link) => {
                  const status = linkStatus(link);
                  const canShare = !!link.url && status.label === t("statusPending");
                  return (
                    <tr key={link.id}>
                      <td className="pn-cardtitle">
                        <span className="pn-code" style={{ fontWeight: 600 }}>
                          {link.orderNumber}
                        </span>
                      </td>
                      <td data-label={t("colDescription")}>
                        <span className="pn-trunc" style={{ maxWidth: 240 }}>
                          {link.description || "—"}
                        </span>
                      </td>
                      <td data-label={t("colCustomer")}>
                        <span className="pn-trunc" style={{ maxWidth: 180 }}>
                          {link.customerName}
                        </span>
                      </td>
                      <td className="num pn-strong" data-label={t("colTotal")} style={{ whiteSpace: "nowrap" }}>
                        {formatMoney(link.total, link.currency)}
                      </td>
                      <td data-label={t("colStatus")}>
                        <Pill tone={status.tone}>{status.label}</Pill>
                      </td>
                      <td data-label={t("colExpires")} style={{ whiteSpace: "nowrap", fontSize: 12.5 }}>
                        <span>
                          <span className="pn-muted">{formatDate(link.expiresAt)}</span>
                          {link.installmentsPlan && (
                            <span style={{ display: "block", color: "#7A6232", fontWeight: 600 }}>
                              {link.installmentsMonths
                                ? t("paidInMonths", { months: link.installmentsMonths })
                                : t("installmentsBadge", { months: link.installmentsPlan })}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="pn-cardactions">
                        <div className="pn-actions end">
                          {canShare && link.url && (
                            <>
                              <button
                                type="button"
                                className="btn btn-line btn-icon"
                                onClick={() => copyToClipboard(link.url as string)}
                                aria-label={`${t("copy")} · ${link.orderNumber}`}
                                title={t("copy")}
                              >
                                {copiedUrl === link.url ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                              </button>
                              <a
                                className="btn btn-wa btn-icon"
                                href={buildWhatsappUrl(
                                  { url: link.url, total: link.total, currency: link.currency, expiresAt: link.expiresAt },
                                  link.customerName === "Por confirmar" ? "" : link.customerName,
                                  link.customerPhone === "Por confirmar" ? "" : link.customerPhone
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`${t("sendWhatsapp")} · ${link.orderNumber}`}
                                title={t("sendWhatsapp")}
                              >
                                <MessageCircle size={16} aria-hidden="true" />
                              </a>
                              <button
                                type="button"
                                className="btn btn-line btn-icon"
                                onClick={() =>
                                  openEmail(
                                    link.id,
                                    link.orderNumber,
                                    // Sin datos del cliente el pedido lleva un correo provisional
                                    link.customerName === "Por confirmar" ? "" : link.customerEmail || ""
                                  )
                                }
                                aria-label={`${t("sendEmail")} · ${link.orderNumber}`}
                                title={t("sendEmail")}
                              >
                                <Mail size={16} aria-hidden="true" />
                              </button>
                            </>
                          )}
                          {link.paymentStatus !== "Pagado" && link.status !== "Cancelado" && (
                            <button
                              type="button"
                              className="btn btn-red btn-icon"
                              onClick={() => setCancelFor(link)}
                              aria-label={`${t("cancelLink")} · ${link.orderNumber}`}
                              title={t("cancelLink")}
                            >
                              <XCircle size={16} aria-hidden="true" />
                            </button>
                          )}
                          <Link
                            href="/admin/pedidos"
                            className="btn btn-line btn-icon"
                            aria-label={`${t("viewOrders")} · ${link.orderNumber}`}
                            title={t("viewOrders")}
                          >
                            <ExternalLink size={16} aria-hidden="true" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <PanelDialog
        open={!!emailFor}
        onOpenChange={(open) => !open && !emailSending && setEmailFor(null)}
        size="sm"
        title={t("emailTitle")}
        description={t("emailDescription", { order: emailFor?.orderNumber ?? "" })}
        footer={
          <>
            <button type="button" className="btn btn-line" onClick={() => setEmailFor(null)} disabled={emailSending}>
              {t("emailClose")}
            </button>
            <button type="button" className="btn btn-pri" onClick={sendEmail} disabled={emailSending}>
              {emailSending ? <Spinner /> : <Mail size={16} aria-hidden="true" />}
              {emailSending ? t("emailSending") : t("emailSend")}
            </button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendEmail();
          }}
        >
          <Field label={t("emailLabel")} htmlFor="pl-email-to" error={emailError ?? undefined}>
            <input
              id="pl-email-to"
              className="in"
              type="email"
              autoComplete="off"
              value={emailFor?.email ?? ""}
              onChange={(e) => setEmailFor((f) => (f ? { ...f, email: e.target.value } : f))}
              aria-invalid={!!emailError}
              autoFocus
            />
          </Field>
        </form>
      </PanelDialog>

      <PanelDialog
        open={!!cancelFor}
        onOpenChange={(open) => !open && !cancelling && setCancelFor(null)}
        size="sm"
        title={t("cancelTitle")}
        description={t("cancelDescription", { order: cancelFor?.orderNumber ?? "" })}
        footer={
          <>
            <button type="button" className="btn btn-line" onClick={() => setCancelFor(null)} disabled={cancelling}>
              {t("cancelKeep")}
            </button>
            <button type="button" className="btn btn-red" onClick={cancelLink} disabled={cancelling}>
              {cancelling ? <Spinner /> : <XCircle size={16} aria-hidden="true" />}
              {t("cancelConfirm")}
            </button>
          </>
        }
      />
    </div>
  );
}
