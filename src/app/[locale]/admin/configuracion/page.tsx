"use client";

// Configuración (Panel.dc.html): datos de la empresa y legales, datos
// bancarios para transferencia, envío, descuento por pares, cancelación de
// pedidos sin pagar y tipo de cambio. Guarda en store_settings con la sesión
// del admin (RLS is_store_admin) y después regenera las páginas legales, el
// catálogo y el inicio por /api/admin/revalidate. El cobro lee la escala de
// la base en el servidor.
// Migración 066: redes (Instagram, Facebook, TikTok), horario y descuento en
// efectivo. Con ella, teléfono, correo, dirección, redes y horario salen en el
// pie, Contacto, los datos estructurados y los correos (site-contact-settings).
// También aquí se cambia la contraseña de Precios (/api/admin/pricing-lock).
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  STORE_SETTINGS_062_COLUMNS,
  STORE_SETTINGS_064_MARKER,
  getStoreSettings,
  updateStoreSettings,
  type StoreSettings,
  type UpdateStoreSettingsData,
} from "@/lib/supabase/settings";
import { adminFetch } from "@/lib/admin/client";
import {
  DEFAULT_PAIR_DISCOUNT_TIERS,
  TIER_LIMITS,
  resolveDiscountTiers,
  validateDiscountTiers,
} from "@/lib/broquel-catalog/discounts";
import { SITE_LEGAL } from "@/lib/site-contact";
import { DEFAULT_SITE_CONTACT, STORE_SETTINGS_066_MARKER, socialUrl } from "@/lib/site-contact-settings";
import { PanelError, PanelLoading, Pill } from "@/components/admin/panel/ui";
import { PricingPasswordCard } from "@/components/admin/panel/pricing-password-card";
import { ShippingSettingsCard } from "@/components/admin/panel/shipping-settings-card";
import { SalesStatusCard } from "@/components/admin/panel/sales-status-card";

type Form = {
  store_name: string;
  contact_email: string;
  phone: string;
  website: string;
  address: string;
  description: string;
  free_shipping_from: string;
  standard_shipping_cost: string;
  express_shipping_cost: string;
  delivery_time: string;
  exchange_rate: string;
  bank_name: string;
  bank_account_holder: string;
  bank_clabe: string;
  bank_account_number: string;
  legal_name: string;
  legal_rfc: string;
  legal_address: string;
  /** Escala por pares, de menor a mayor (texto de los campos) */
  tiers: { minPairs: string; percent: string }[];
  pending_order_days: string;
  // Migración 066
  instagram_url: string;
  facebook_url: string;
  tiktok_url: string;
  opening_hours: string;
  opening_hours_en: string;
  cash_discount_percent: string;
};

/** Opciones del panel para cancelar pedidos sin pagar (0 = nunca). */
const PENDING_DAYS: [string, string][] = [
  ["3", "3 días"],
  ["7", "7 días"],
  ["15", "15 días"],
  ["30", "30 días"],
  ["0", "Nunca"],
];

const str = (v: unknown) => (v == null ? "" : String(v));

const toForm = (s: StoreSettings): Form => ({
  store_name: str(s.store_name),
  contact_email: str(s.contact_email),
  phone: str(s.phone),
  website: str(s.website),
  address: str(s.address),
  description: str(s.description),
  free_shipping_from: str(s.free_shipping_from),
  standard_shipping_cost: str(s.standard_shipping_cost),
  express_shipping_cost: str(s.express_shipping_cost),
  delivery_time: str(s.delivery_time),
  exchange_rate: str(s.exchange_rate ?? "18"),
  bank_name: str(s.bank_name),
  bank_account_holder: str(s.bank_account_holder),
  bank_clabe: str(s.bank_clabe),
  bank_account_number: str(s.bank_account_number),
  legal_name: str(s.legal_name),
  legal_rfc: str(s.legal_rfc),
  legal_address: str(s.legal_address),
  tiers: resolveDiscountTiers(s.pair_discount_tiers).map((t) => ({ minPairs: String(t.minPairs), percent: String(t.percent) })),
  pending_order_days: str(s.pending_order_days ?? 0),
  instagram_url: str(s.instagram_url),
  facebook_url: str(s.facebook_url),
  tiktok_url: str(s.tiktok_url),
  opening_hours: str(s.opening_hours),
  opening_hours_en: str(s.opening_hours_en),
  cash_discount_percent: str(s.cash_discount_percent),
});

/** Número de un campo de texto ("15", "15.5", "15,5", "15 %"); NaN si no es número. */
const toNum = (raw: string) => {
  const t = raw.trim().replace(/[%\s]/g, "").replace(",", ".");
  return t ? Number(t) : NaN;
};

/** Monto opcional: vacío = por definir (null). */
const optionalAmount = (raw: string): number | null | "error" => {
  const t = raw.trim().replace(/[$,\s]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : "error";
};

export default function AdminSettings() {
  const [form, setForm] = useState<Form | null>(null);
  const [has062, setHas062] = useState(false);
  const [has064, setHas064] = useState(false);
  const [has066, setHas066] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    getStoreSettings().then((s) => {
      if (!s) {
        setError("No se pudo leer la configuración de la tienda.");
        return;
      }
      setError(null);
      // Si la migración 062 no se ha corrido, la fila no trae esas columnas
      setHas062(STORE_SETTINGS_062_COLUMNS.every((c) => c in s));
      setHas064(STORE_SETTINGS_064_MARKER in s);
      setHas066(STORE_SETTINGS_066_MARKER in s);
      setForm(toForm(s));
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <PanelError message={error} onRetry={load} />;
  if (!form) return <PanelLoading text="Cargando configuración…" />;

  const set = (k: keyof Form) => (e: { target: { value: string } }) =>
    setForm((p) => (p ? { ...p, [k]: e.target.value } : p));

  const clabe = form.bank_clabe.replace(/\D/g, "");
  const rfc = form.legal_rfc.trim().toUpperCase();
  const pending = (v: string) => (v.trim() ? null : <Pill tone="warn">Pendiente</Pill>);

  const setTier = (i: number, k: "minPairs" | "percent") => (e: { target: { value: string } }) =>
    setForm((p) => (p ? { ...p, tiers: p.tiers.map((t, j) => (j === i ? { ...t, [k]: e.target.value } : t)) } : p));
  const removeTier = (i: number) => setForm((p) => (p ? { ...p, tiers: p.tiers.filter((_, j) => j !== i) } : p));
  const addTier = () =>
    setForm((p) => {
      if (!p) return p;
      const last = p.tiers[p.tiers.length - 1];
      const next = last ? Math.min(TIER_LIMITS.maxPairs, (Number(last.minPairs) || 0) + 30) : 10;
      return { ...p, tiers: [...p.tiers, { minPairs: String(next), percent: last ? last.percent : "0" }] };
    });
  // Rango que cubre cada escalón según el siguiente (solo para mostrar)
  const tierEnd = (i: number) => {
    const next = Number(form.tiers[i + 1]?.minPairs);
    return Number.isInteger(next) && next > 1 ? `a ${next - 1} pares` : "pares o más";
  };

  const save = async () => {
    const rate = Number(form.exchange_rate.replace(",", "."));
    if (!Number.isFinite(rate) || rate <= 0) {
      toast.error("Tipo de cambio no válido", { description: "Escribe cuántos pesos vale un dólar (mayor a 0)." });
      return;
    }
    const free = optionalAmount(form.free_shipping_from);
    const std = optionalAmount(form.standard_shipping_cost);
    const exp = optionalAmount(form.express_shipping_cost);
    if (free === "error" || std === "error" || exp === "error") {
      toast.error("Revisa los montos de envío", { description: "Usa solo números, o deja vacío si aún no se define." });
      return;
    }
    if (!form.store_name.trim() || !form.contact_email.trim() || !form.phone.trim()) {
      toast.error("Nombre comercial, correo y teléfono son obligatorios");
      return;
    }
    let tiers: { minPairs: number; percent: number }[] | null = null;
    let pendingDays = 0;
    if (has064) {
      const parsed = validateDiscountTiers(
        form.tiers.map((t) => ({ minPairs: toNum(t.minPairs), percent: toNum(t.percent) }))
      );
      if (!parsed.ok) {
        toast.error("Revisa el descuento por pares", { description: parsed.error });
        return;
      }
      tiers = parsed.tiers;
      pendingDays = Number(form.pending_order_days) || 0;
    }
    let cash: number | null = null;
    if (has066) {
      for (const [key, network, label] of [
        ["instagram_url", "instagram", "Instagram"],
        ["facebook_url", "facebook", "Facebook"],
        ["tiktok_url", "tiktok", "TikTok"],
      ] as const) {
        if (form[key].trim() && !socialUrl(network, form[key])) {
          toast.error(`Revisa el enlace de ${label}`, {
            description: `Escribe el usuario (@usuario) o el enlace completo de ${label}.`,
          });
          return;
        }
      }
      if (form.cash_discount_percent.trim()) {
        const pct = toNum(form.cash_discount_percent);
        if (!Number.isFinite(pct) || pct < 0 || pct > 50) {
          toast.error("Revisa el descuento en efectivo", { description: "Un porcentaje de 0 a 50, o vacío si aún no se define." });
          return;
        }
        cash = Math.round(pct * 100) / 100;
      }
    }
    if (has062) {
      if (clabe && clabe.length !== 18) {
        toast.error("La CLABE debe tener 18 dígitos");
        return;
      }
      if (rfc && !/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)) {
        toast.error("El RFC no tiene un formato válido", { description: "12 caracteres (empresa) o 13 (persona física)." });
        return;
      }
    }

    const data: UpdateStoreSettingsData = {
      store_name: form.store_name.trim(),
      contact_email: form.contact_email.trim(),
      phone: form.phone.trim(),
      website: form.website.trim(),
      address: form.address.trim(),
      description: form.description.trim(),
      free_shipping_from: free,
      standard_shipping_cost: std,
      express_shipping_cost: exp,
      delivery_time: form.delivery_time.trim(),
      exchange_rate: rate,
    };
    if (has062) {
      const opt = (v: string) => v.trim() || null;
      Object.assign(data, {
        bank_name: opt(form.bank_name),
        bank_account_holder: opt(form.bank_account_holder),
        bank_clabe: clabe || null,
        bank_account_number: opt(form.bank_account_number.replace(/\s/g, "")),
        legal_name: opt(form.legal_name),
        legal_rfc: rfc || null,
        legal_address: opt(form.legal_address),
      });
    }
    if (has064 && tiers) {
      Object.assign(data, { pair_discount_tiers: tiers, pending_order_days: pendingDays });
    }
    if (has066) {
      const opt = (v: string) => v.trim() || null;
      Object.assign(data, {
        instagram_url: opt(form.instagram_url),
        facebook_url: opt(form.facebook_url),
        tiktok_url: opt(form.tiktok_url),
        opening_hours: opt(form.opening_hours),
        opening_hours_en: opt(form.opening_hours_en),
        cash_discount_percent: cash,
      });
    }

    setSaving(true);
    const result = await updateStoreSettings(data);
    setSaving(false);
    if (!result.success) {
      toast.error("No se guardó la configuración", { description: result.error });
      return;
    }
    // Las páginas legales muestran razón social, RFC y domicilio; el catálogo
    // y el inicio, la escala de descuento
    adminFetch("/api/admin/revalidate", { method: "POST", body: JSON.stringify({ target: "legal" }) }).catch(() => {});
    if (has064) {
      adminFetch("/api/admin/revalidate", { method: "POST", body: JSON.stringify({ target: "catalog" }) }).catch(() => {});
    }
    // Pie, Contacto y correos leen teléfono, correo, dirección, redes y horario
    if (has066) {
      adminFetch("/api/admin/revalidate", { method: "POST", body: JSON.stringify({ target: "contact" }) }).catch(() => {});
    }
    const prices = result.pricesUpdated;
    toast.success("Configuración guardada", {
      description:
        prices && (prices.products > 0 || prices.sizes > 0)
          ? `Con el nuevo tipo de cambio se recalcularon los precios en USD (${prices.products} productos, ${prices.sizes} tallas).`
          : undefined,
    });
    load();
  };

  return (
    <div className="c-config pn-stack">
      {!has066 && (
        <div className="pn-alert" role="status">
          <strong>Falta correr la migración 066.</strong>
          <span>
            Instagram, Facebook, TikTok, el horario, el descuento por pago en efectivo y la contraseña propia de Precios
            se activan cuando se corra en el SQL Editor de Supabase. Mientras tanto el sitio usa los datos de contacto
            de siempre.
          </span>
        </div>
      )}
      {!has064 && (
        <div className="pn-alert" role="status">
          <strong>Falta correr la migración 064.</strong>
          <span>
            La escala de descuento por pares, el envío exprés, la guía de envío, la cancelación de pedidos sin pagar y
            «Desactivar solo los modelos que se agoten» se activan cuando se corra en el SQL Editor de Supabase.
            Mientras tanto se usa la escala del diseño.
          </span>
        </div>
      )}
      {!has062 && (
        <div className="pn-alert" role="status">
          <strong>Falta correr la migración 062.</strong>
          <span>
            Los datos bancarios y los datos legales (razón social, RFC y domicilio fiscal) se podrán capturar cuando se
            corra en el SQL Editor de Supabase. Lo demás se puede guardar desde ahora.
          </span>
        </div>
      )}

      <SalesStatusCard />

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start" }}>
        <div className="card" style={{ flex: "2 1 460px" }}>
          <h2>Datos de la empresa</h2>
          <p className="sub">
            Salen en el pie del sitio, en Contacto, en los correos y en la página Legal.
            {!has066 && " Teléfono, correo y tienda se usan en el sitio cuando se corra la migración 066."}
          </p>
          <div className="pn-grid">
            <div className="fld">
              <label className="lbl" htmlFor="cf-rs">
                Razón social {has062 && pending(form.legal_name)}
              </label>
              <input
                id="cf-rs"
                className="in"
                value={form.legal_name}
                onChange={set("legal_name")}
                disabled={!has062}
                placeholder={SITE_LEGAL.companyName}
              />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-nc">
                Nombre comercial
              </label>
              <input id="cf-nc" className="in" value={form.store_name} onChange={set("store_name")} />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-rfc">
                RFC {has062 && pending(form.legal_rfc)}
              </label>
              <input
                id="cf-rfc"
                className="in"
                value={form.legal_rfc}
                onChange={set("legal_rfc")}
                disabled={!has062}
                placeholder="Por capturar"
                autoComplete="off"
                maxLength={13}
                style={{ textTransform: "uppercase" }}
              />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-dom">
                Domicilio fiscal {has062 && pending(form.legal_address)}
              </label>
              <input
                id="cf-dom"
                className="in"
                value={form.legal_address}
                onChange={set("legal_address")}
                disabled={!has062}
                placeholder={SITE_LEGAL.address}
              />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-tel">
                Teléfono y WhatsApp
              </label>
              <input id="cf-tel" className="in" value={form.phone} onChange={set("phone")} />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-mail">
                Correo de avisos y pedidos
              </label>
              <input id="cf-mail" className="in" type="email" value={form.contact_email} onChange={set("contact_email")} />
            </div>
            <div className="fld" style={{ gridColumn: "1 / -1" }}>
              <label className="lbl" htmlFor="cf-tie">
                Tienda (dirección)
              </label>
              <input
                id="cf-tie"
                className="in"
                value={form.address}
                onChange={set("address")}
                placeholder={DEFAULT_SITE_CONTACT.fullAddress}
              />
            </div>
            <div className="fld" style={{ gridColumn: "1 / -1" }}>
              <label className="lbl" htmlFor="cf-hor">
                Horario
              </label>
              <input
                id="cf-hor"
                className="in"
                value={form.opening_hours}
                onChange={set("opening_hours")}
                disabled={!has066}
                placeholder="Lunes a viernes, 10:00 a 19:00 · Sábado, 10:00 a 15:00"
                maxLength={300}
              />
            </div>
            <div className="fld" style={{ gridColumn: "1 / -1" }}>
              <label className="lbl" htmlFor="cf-hor-en">
                Horario en inglés
              </label>
              <input
                id="cf-hor-en"
                className="in"
                value={form.opening_hours_en}
                onChange={set("opening_hours_en")}
                disabled={!has066}
                placeholder="Monday to Friday, 10 a.m. to 7 p.m. · Saturday, 10 a.m. to 3 p.m."
                maxLength={300}
              />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-ig">
                Instagram
              </label>
              <input
                id="cf-ig"
                className="in"
                value={form.instagram_url}
                onChange={set("instagram_url")}
                disabled={!has066}
                placeholder={DEFAULT_SITE_CONTACT.instagramHandle}
                autoComplete="off"
              />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-fb">
                Facebook
              </label>
              <input
                id="cf-fb"
                className="in"
                value={form.facebook_url}
                onChange={set("facebook_url")}
                disabled={!has066}
                placeholder="Enlace de la página"
                autoComplete="off"
              />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-tt">
                TikTok
              </label>
              <input
                id="cf-tt"
                className="in"
                value={form.tiktok_url}
                onChange={set("tiktok_url")}
                disabled={!has066}
                placeholder={DEFAULT_SITE_CONTACT.tiktokHandle}
                autoComplete="off"
              />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-web">
                Sitio web
              </label>
              <input id="cf-web" className="in" value={form.website} onChange={set("website")} />
            </div>
            <div className="fld" style={{ gridColumn: "1 / -1" }}>
              <label className="lbl" htmlFor="cf-desc">
                Descripción
              </label>
              <textarea id="cf-desc" className="in" rows={2} value={form.description} onChange={set("description")} />
            </div>
          </div>
          <p className="pn-note" style={{ marginTop: 8 }}>
            Si la razón social o el domicilio fiscal quedan vacíos, la página Legal usa «{SITE_LEGAL.companyName}» y la
            dirección de la tienda. Redes: escribe el usuario (@usuario) o el enlace completo; vacío = el de siempre.
            Horario: « · » separa los renglones en Contacto; vacío = el texto de la página (editable con «Editar en la
            página»).
          </p>
        </div>

        <div style={{ flex: "1 1 280px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="card">
            <h2>Descuento por pares</h2>
            <p className="sub">Según los pares del pedido, mezclando modelos. Los paquetes traen el suyo.</p>
            {has064 ? (
              <>
                {form.tiers.map((t, i) => (
                  <div key={i} className="pn-tier">
                    <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                      De
                      <input
                        id={`ti-min-${i}`}
                        className="in"
                        type="text"
                        inputMode="numeric"
                        value={t.minPairs}
                        onChange={setTier(i, "minPairs")}
                        aria-label={`Pares desde los que aplica el escalón ${i + 1}`}
                        style={{ width: 56 }}
                      />
                      {tierEnd(i)}
                    </span>
                    <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      <input
                        id={`ti-${i}`}
                        className="in"
                        type="text"
                        inputMode="decimal"
                        value={t.percent}
                        onChange={setTier(i, "percent")}
                        aria-label={`Descuento en por ciento del escalón ${i + 1}`}
                        style={{ width: 62 }}
                      />
                      <span>%</span>
                      <button
                        type="button"
                        className="btn btn-line btn-sm"
                        onClick={() => removeTier(i)}
                        disabled={form.tiers.length <= 1}
                        aria-label={`Quitar el escalón ${i + 1}`}
                      >
                        ✕
                      </button>
                    </span>
                  </div>
                ))}
                {form.tiers.length < TIER_LIMITS.maxTiers && (
                  <button type="button" className="btn btn-line btn-sm" onClick={addTier} style={{ marginTop: 6 }}>
                    Agregar escalón
                  </button>
                )}
                <p className="pn-note" style={{ marginTop: 6 }}>
                  Pares de 1 a {TIER_LIMITS.maxPairs} sin repetir y descuento de 0 a {TIER_LIMITS.maxPercent} %. Se
                  aplica al guardar: el catálogo, el inicio y el cobro usan esta escala.
                </p>
              </>
            ) : (
              <>
                {DEFAULT_PAIR_DISCOUNT_TIERS.map((t, i, arr) => {
                  const next = arr[i + 1];
                  return (
                    <div key={t.minPairs} className="pn-li">
                      <span style={{ fontSize: 13 }}>
                        {next ? `${t.minPairs} a ${next.minPairs - 1} pares` : `${t.minPairs} pares o más`}
                      </span>
                      <strong>{t.percent} %</strong>
                    </div>
                  );
                })}
                <p className="pn-note" style={{ marginTop: 6 }}>
                  <Pill tone="warn">Falta correr la migración 064</Pill> para editar la escala.
                </p>
              </>
            )}
          </div>
          <div className="card">
            <h2>Pago en efectivo en mostrador</h2>
            <p className="sub">Aviso en el sitio. El descuento se aplica en la tienda, no en la página.</p>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                id="cf-cash"
                className="in"
                type="text"
                inputMode="decimal"
                value={form.cash_discount_percent}
                onChange={set("cash_discount_percent")}
                placeholder="Por definir"
                aria-label="Descuento por pago en efectivo, en por ciento"
                disabled={!has066}
                style={{ width: 90, textAlign: "right" }}
              />
              <span>%</span>
              {has066 ? (
                form.cash_discount_percent.trim() ? (
                  <Pill tone="ok">Listo</Pill>
                ) : (
                  <Pill tone="warn">Pendiente</Pill>
                )
              ) : (
                <Pill tone="warn">Falta correr la migración 066</Pill>
              )}
            </div>
          </div>
          <div className="card">
            <h2>Idioma y moneda</h2>
            <p className="sub">Para la versión en inglés con precios en USD.</p>
            <div className="fld">
              <label className="lbl" htmlFor="cf-tc">
                Tipo de cambio (MXN por USD)
              </label>
              <input
                id="cf-tc"
                className="in"
                inputMode="decimal"
                value={form.exchange_rate}
                onChange={set("exchange_rate")}
                style={{ textAlign: "right" }}
              />
            </div>
            <p className="pn-note" style={{ marginTop: 6 }}>
              Al cambiarlo se recalculan los precios en USD de los productos anteriores.
            </p>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "stretch" }}>
        <div className="card" style={{ flex: "1 1 300px" }}>
          <h2>Envío</h2>
          <p className="sub">
            Tarifa fija. Deja vacío lo que aún no se define: el sitio lo mostrará «por confirmar». Con la cotización en
            vivo («Envíos con Envia», abajo) estas tarifas quedan de respaldo si Envia no responde; el envío gratis
            aplica en los dos modos.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <div className="fld" style={{ gridColumn: "span 2" }}>
              <label className="lbl" htmlFor="cf-gra">
                Envío gratis desde ($)
              </label>
              <input
                id="cf-gra"
                className="in"
                inputMode="decimal"
                value={form.free_shipping_from}
                onChange={set("free_shipping_from")}
                placeholder="Sin envío gratis"
                style={{ textAlign: "right" }}
              />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-est">
                Estándar ($)
              </label>
              <input
                id="cf-est"
                className="in"
                inputMode="decimal"
                value={form.standard_shipping_cost}
                onChange={set("standard_shipping_cost")}
                placeholder="Por definir"
                style={{ textAlign: "right" }}
              />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-exp">
                Express ($)
              </label>
              <input
                id="cf-exp"
                className="in"
                inputMode="decimal"
                value={form.express_shipping_cost}
                onChange={set("express_shipping_cost")}
                placeholder="Por definir"
                style={{ textAlign: "right" }}
              />
            </div>
            <div className="fld" style={{ gridColumn: "span 2" }}>
              <label className="lbl" htmlFor="cf-time">
                Tiempo de entrega (días hábiles)
              </label>
              <input
                id="cf-time"
                className="in"
                value={form.delivery_time}
                onChange={set("delivery_time")}
                placeholder="3-5"
              />
            </div>
          </div>
        </div>

        <div className="card" style={{ flex: "1 1 300px" }}>
          <h2>Pago por transferencia</h2>
          <p className="sub">Se muestran al cliente que elige transferencia al pagar.</p>
          {!has062 && (
            <p className="pn-note" style={{ marginBottom: 8 }}>
              <Pill tone="warn">Falta correr la migración 062</Pill>
            </p>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <div className="fld">
              <label className="lbl" htmlFor="cf-bank">
                Banco
              </label>
              <input id="cf-bank" className="in" value={form.bank_name} onChange={set("bank_name")} disabled={!has062} />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="cf-holder">
                Beneficiario
              </label>
              <input
                id="cf-holder"
                className="in"
                value={form.bank_account_holder}
                onChange={set("bank_account_holder")}
                disabled={!has062}
              />
            </div>
            <div className="fld" style={{ gridColumn: "span 2" }}>
              <label className="lbl" htmlFor="cf-clabe">
                CLABE (18 dígitos) {has062 && pending(form.bank_clabe)}
              </label>
              <input
                id="cf-clabe"
                className="in"
                inputMode="numeric"
                value={form.bank_clabe}
                onChange={set("bank_clabe")}
                disabled={!has062}
                autoComplete="off"
                aria-invalid={clabe.length > 0 && clabe.length !== 18}
              />
              {clabe.length > 0 && clabe.length !== 18 && (
                <span role="alert" style={{ fontSize: 12, color: "#7B2420", marginTop: 4 }}>
                  Lleva {clabe.length} de 18 dígitos.
                </span>
              )}
            </div>
            <div className="fld" style={{ gridColumn: "span 2" }}>
              <label className="lbl" htmlFor="cf-acct">
                Número de cuenta (opcional)
              </label>
              <input
                id="cf-acct"
                className="in"
                inputMode="numeric"
                value={form.bank_account_number}
                onChange={set("bank_account_number")}
                disabled={!has062}
                autoComplete="off"
              />
            </div>
          </div>
        </div>

        <div className="card" style={{ flex: "1 1 300px" }}>
          <h2>Cobros con tarjeta</h2>
          <p className="sub">Las claves de Stripe nunca se escriben aquí: van en el servidor (Vercel).</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            <strong>Stripe</strong>
            <Pill tone="ok">Conectado en el servidor</Pill>
          </div>
          <p className="pn-note" style={{ marginTop: 10 }}>
            Meses con intereses y links de pago se generan en «Link de pago».
          </p>
          <div className="fld" style={{ marginTop: 10 }}>
            <label className="lbl" htmlFor="cf-dias">
              Cancelar pedidos con tarjeta sin pagar después de
            </label>
            <select
              id="cf-dias"
              className="in"
              value={form.pending_order_days}
              onChange={set("pending_order_days")}
              disabled={!has064}
            >
              {PENDING_DAYS.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <p className="pn-note" style={{ marginTop: 6 }}>
            Se cancelan al abrir Pedidos; no se borran, quedan como registro. Transferencias y links de pago no se
            tocan.
          </p>
        </div>
      </div>

      <ShippingSettingsCard />

      <PricingPasswordCard />

      <div>
        <button type="button" className="btn btn-pri" onClick={save} disabled={saving}>
          {saving ? "Guardando…" : "Guardar configuración"}
        </button>
      </div>
    </div>
  );
}
