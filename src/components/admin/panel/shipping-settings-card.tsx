"use client";

// Configuración › «Envíos con Envia» (migración 074): modo de cobro (tarifa
// fija o cotización en vivo), paqueterías, margen, seguro, origen, paquete por
// omisión, horario de recolección, «Probar cotización» y «Registrar webhook».
// Todo pasa por /api/admin/shipping/* (el token de Envia vive en el servidor).
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { adminFetch, errorText } from "@/lib/admin/client";
import { ENVIA_CARRIERS, MX_STATES, type ShippingConfig } from "@/lib/shipping/settings";
import { Field, Spinner } from "./kit";
import { Pill, Switch, money } from "./ui";

interface Snapshot {
  has074: boolean;
  has077: boolean;
  config: ShippingConfig;
  originComplete: boolean;
  tokenConfigured: boolean;
  env: "production" | "test";
  webhook: {
    expectedUrl: string;
    registeredUrl: string | null;
    registeredAt: string | null;
    secretConfigured: boolean;
    secretSource: "env" | "db" | null;
  };
  suggestedOrigin: { street: string; postalCode: string; phone: string; name: string } | null;
}

interface TestRate {
  carrier: string;
  service: string;
  serviceName: string;
  cost: number;
  /** Parte de cost que es el seguro (con IVA); 0 = el servicio no lo incluye */
  insurance: number;
  price: number;
  days: number | null;
  estimate: string | null;
  branch: boolean;
  express: boolean;
  eligible: boolean;
  picked: "estandar" | "express" | null;
}

interface TestResult {
  destination: string;
  weight: number;
  merchandise: number;
  /** Valor asegurado; null = se cotizó sin seguro */
  insuredAmount: number | null;
  /** Tarifa de la zona del destino (solo con tarifa por zona) */
  zonePrice: number | null;
  rates: TestRate[];
  errors: string[];
}

/** Valores del formulario como texto (para poder escribir decimales). */
type Form = Omit<ShippingConfig, "marginFixed" | "marginPercent" | "pkg" | "zones"> & {
  zones: { nearPrice: string; farPrice: string; nearStates: string[] };
  marginFixed: string;
  marginPercent: string;
  pkg: Record<keyof ShippingConfig["pkg"], string>;
};

const toForm = (c: ShippingConfig): Form => ({
  ...c,
  marginFixed: String(c.marginFixed),
  marginPercent: String(c.marginPercent),
  zones: { nearPrice: String(c.zones.nearPrice), farPrice: String(c.zones.farPrice), nearStates: c.zones.nearStates },
  pkg: {
    weightKg: String(c.pkg.weightKg),
    lengthCm: String(c.pkg.lengthCm),
    widthCm: String(c.pkg.widthCm),
    heightCm: String(c.pkg.heightCm),
    perPieceKg: String(c.pkg.perPieceKg),
  },
});

const num = (v: string) => Number(v.replace(",", ".").replace(/[$%\s]/g, ""));
const fromForm = (f: Form) => ({
  ...f,
  marginFixed: num(f.marginFixed) || 0,
  marginPercent: num(f.marginPercent) || 0,
  zones: { nearPrice: num(f.zones.nearPrice), farPrice: num(f.zones.farPrice), nearStates: f.zones.nearStates },
  pkg: {
    weightKg: num(f.pkg.weightKg),
    lengthCm: num(f.pkg.lengthCm),
    widthCm: num(f.pkg.widthCm),
    heightCm: num(f.pkg.heightCm),
    perPieceKg: num(f.pkg.perPieceKg) || 0,
  },
});

export function ShippingSettingsCard() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [zipInfo, setZipInfo] = useState<{ city: string; stateName: string; suburbs: string[] } | null>(null);
  const [zipError, setZipError] = useState<string | null>(null);
  const [testZip, setTestZip] = useState("06600");
  const [testPieces, setTestPieces] = useState("10");
  const [testValue, setTestValue] = useState("2000");
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [registering, setRegistering] = useState(false);
  const [secretOnce, setSecretOnce] = useState<string | null>(null);

  const apply = useCallback((s: Snapshot) => {
    setSnap(s);
    const f = toForm(s.config);
    // Prellenar el origen con la dirección de Configuración si está vacío
    if (s.suggestedOrigin) {
      f.origin = {
        ...f.origin,
        street: s.suggestedOrigin.street,
        postalCode: s.suggestedOrigin.postalCode,
        phone: s.suggestedOrigin.phone || f.origin.phone,
        name: s.suggestedOrigin.name || f.origin.name,
      };
    }
    setForm(f);
  }, []);

  const load = useCallback(() => {
    adminFetch<Snapshot>("/api/admin/shipping/settings")
      .then((s) => {
        setLoadError(null);
        apply(s);
      })
      .catch((e) => setLoadError(errorText(e)));
  }, [apply]);

  useEffect(() => {
    load();
  }, [load]);

  const checkZip = useCallback(async (zip: string) => {
    setZipError(null);
    setZipInfo(null);
    if (!/^\d{5}$/.test(zip)) return;
    try {
      const info = await adminFetch<{ city: string; stateName: string; state: string; suburbs: string[] }>(
        "/api/admin/shipping/tools",
        { method: "POST", body: JSON.stringify({ action: "zip", zip }) }
      );
      setZipInfo(info);
      setForm((f) =>
        f
          ? {
              ...f,
              origin: {
                ...f.origin,
                state: info.state,
                city: f.origin.city || info.city,
                district: f.origin.district || (info.suburbs.length === 1 ? info.suburbs[0] : f.origin.district),
              },
            }
          : f
      );
    } catch (e) {
      setZipError(errorText(e));
    }
  }, []);

  if (loadError) {
    return (
      <div className="card">
        <h2>Envíos con Envia</h2>
        <p className="pn-note" role="alert">
          No se pudo leer la configuración de envíos: {loadError}
        </p>
      </div>
    );
  }
  if (!snap || !form) {
    return (
      <div className="card">
        <h2>Envíos con Envia</h2>
        <p className="pn-note">Cargando…</p>
      </div>
    );
  }

  const disabled = !snap.has074;
  const setO = (k: keyof Form["origin"]) => (e: { target: { value: string } }) =>
    setForm((f) => (f ? { ...f, origin: { ...f.origin, [k]: e.target.value } } : f));
  const setP = (k: keyof Form["pkg"]) => (e: { target: { value: string } }) =>
    setForm((f) => (f ? { ...f, pkg: { ...f.pkg, [k]: e.target.value } } : f));
  const toggleCarrier = (id: string, on: boolean) =>
    setForm((f) => (f ? { ...f, carriers: on ? [...new Set([...f.carriers, id])] : f.carriers.filter((c) => c !== id) } : f));

  const save = async () => {
    setSaving(true);
    try {
      const s = await adminFetch<Snapshot>("/api/admin/shipping/settings", {
        method: "PUT",
        body: JSON.stringify({ config: fromForm(form) }),
      });
      apply(s);
      toast.success("Configuración de envíos guardada", {
        description: 
          s.config.mode === "envia"
            ? "El checkout cotiza en vivo con Envia."
            : s.config.mode === "zonas"
              ? "El checkout cobra la tarifa de la zona según el código postal."
              : "El checkout usa la tarifa fija.",
      });
    } catch (e) {
      toast.error("No se guardó la configuración de envíos", { description: errorText(e) });
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    const merchandise = num(testValue.replace(/,/g, ""));
    if (!(merchandise > 0 && merchandise <= 1_000_000)) {
      toast.error("Escribe el valor del pedido", { description: "Un monto mayor a 0 y de hasta $1,000,000." });
      return;
    }
    setTesting(true);
    setTest(null);
    try {
      const r = await adminFetch<TestResult>(
        "/api/admin/shipping/tools",
        {
          method: "POST",
          body: JSON.stringify({ action: "test", zip: testZip, pieces: Number(testPieces) || 10, merchandise, config: fromForm(form) }),
        }
      );
      setTest(r);
    } catch (e) {
      toast.error("No se pudo cotizar", { description: errorText(e) });
    } finally {
      setTesting(false);
    }
  };

  const registerWebhook = async () => {
    setRegistering(true);
    try {
      const r = await adminFetch<{ created: boolean; secretStored: boolean; secretOnce?: string; secretMissing: boolean }>(
        "/api/admin/shipping/tools",
        { method: "POST", body: JSON.stringify({ action: "webhook" }) }
      );
      if (r.secretOnce) setSecretOnce(r.secretOnce);
      toast.success(r.created ? "Webhook registrado en Envia" : "El webhook ya estaba registrado", {
        description: r.secretStored
          ? "El secreto de firma quedó guardado en el servidor."
          : r.secretMissing
            ? "Envia no devolvió el secreto: cópialo del panel de Envia a ENVIA_WEBHOOK_SECRET en Vercel."
            : "Copia el secreto que aparece abajo a ENVIA_WEBHOOK_SECRET en Vercel.",
      });
      load();
    } catch (e) {
      toast.error("No se pudo registrar el webhook", { description: errorText(e) });
    } finally {
      setRegistering(false);
    }
  };

  return (
    <div className="card">
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <h2 style={{ margin: 0 }}>Envíos con Envia</h2>
        {!snap.has074 ? (
          <Pill tone="warn">Falta correr la migración 074</Pill>
        ) : snap.config.mode === "envia" ? (
          <Pill tone="ok">Cotización en vivo</Pill>
        ) : snap.config.mode === "zonas" ? (
          <Pill tone="ok">Tarifa por zona</Pill>
        ) : (
          <Pill tone="mute">Tarifa fija</Pill>
        )}
        {snap.tokenConfigured ? (
          <Pill tone={snap.env === "test" ? "info" : "ok"}>{snap.env === "test" ? "Token de pruebas" : "Token conectado"}</Pill>
        ) : (
          <Pill tone="warn">Falta ENVIA_API_TOKEN</Pill>
        )}
      </div>
      <p className="sub">
        Cotiza el envío en el checkout con varias paqueterías, crea guías desde Pedidos (se cobran del saldo de Envia),
        programa recolecciones y rastrea automáticamente.
      </p>
      {!snap.has074 && (
        <div className="pn-alert" role="status" style={{ marginBottom: 12 }}>
          Corre <strong>074_envios_envia.sql</strong> en el SQL Editor de Supabase para activar esta sección. Mientras
          tanto el envío se cobra con la tarifa fija de la tarjeta «Envío».
        </div>
      )}

      <fieldset disabled={disabled} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 14 }}>
        <div className="fld">
          <span className="lbl" id="sh-mode-l">
            Cobro del envío en el checkout
          </span>
          <div className="pn-chips" role="group" aria-labelledby="sh-mode-l" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {(
              [
                ["fijo", "Tarifa fija (Configuración › Envío)"],
                ["zonas", "Tarifa por zona (cerca y lejos)"],
                ["envia", "Cotización en vivo con Envia"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                className="chipk"
                aria-pressed={form.mode === v}
                disabled={v === "zonas" && !snap.has077}
                onClick={() => setForm({ ...form, mode: v })}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="pn-hint">
            En vivo, el cliente ve «Estándar» (la terrestre más barata) y «Exprés» (la más barata de día siguiente). Si
            Envia no responde, se cobra la tarifa fija. El envío gratis desde el monto de «Envío» también aplica (al
            estándar; la tienda absorbe el costo).
          </p>
          {snap.has074 && !snap.has077 && (
            <p className="pn-hint">
              Para cobrar por zona, corre <strong>077_envio_por_zonas.sql</strong> en el SQL Editor de Supabase.
            </p>
          )}
        </div>

        {form.mode === "zonas" && (
          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8, maxWidth: 420 }}>
              <Field label="Zona cercana ($)" htmlFor="sh-zn" hint="Con seguro incluido">
                <input id="sh-zn" className="in" inputMode="decimal" value={form.zones.nearPrice} onChange={(e) => setForm({ ...form, zones: { ...form.zones, nearPrice: e.target.value } })} />
              </Field>
              <Field label="Resto del país ($)" htmlFor="sh-zf" hint="Con seguro incluido">
                <input id="sh-zf" className="in" inputMode="decimal" value={form.zones.farPrice} onChange={(e) => setForm({ ...form, zones: { ...form.zones, farPrice: e.target.value } })} />
              </Field>
            </div>
            <div className="fld" role="group" aria-labelledby="sh-zs-l">
              <span className="lbl" id="sh-zs-l">
                Estados de la zona cercana ({form.zones.nearStates.length})
              </span>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "6px 14px" }}>
                {MX_STATES.map((s) => (
                  <label key={s.code} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={form.zones.nearStates.includes(s.code)}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          zones: {
                            ...form.zones,
                            nearStates: e.target.checked
                              ? [...form.zones.nearStates, s.code]
                              : form.zones.nearStates.filter((c) => c !== s.code),
                          },
                        })
                      }
                    />
                    {s.name}
                  </label>
                ))}
              </div>
              <p className="pn-hint">
                La zona se detecta sola con el código postal del cliente. Los estados sin marcar pagan la tarifa del
                resto del país. No se ofrece exprés y las guías se cotizan y se compran siempre con seguro.
              </p>
            </div>
          </div>
        )}

        <div className="fld">
          <span className="lbl">Paqueterías</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px" }}>
            {ENVIA_CARRIERS.map((c) => (
              <label key={c.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                <input type="checkbox" checked={form.carriers.includes(c.id)} onChange={(e) => toggleCarrier(c.id, e.target.checked)} />
                {c.name}
              </label>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
            <Switch
              checked={form.allowBranch}
              onChange={(v) => setForm({ ...form, allowBranch: v })}
              label="Permitir servicios con entrega o recolección en sucursal"
              disabled={disabled}
            />
            <span style={{ fontSize: 13 }}>Permitir servicios en sucursal (ocurre)</span>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8 }}>
          <Field label="Margen fijo ($)" htmlFor="sh-mf" hint="Se suma a la tarifa">
            <input id="sh-mf" className="in" inputMode="decimal" value={form.marginFixed} onChange={(e) => setForm({ ...form, marginFixed: e.target.value })} />
          </Field>
          <Field label="Margen (%)" htmlFor="sh-mp" hint="Sobre la tarifa">
            <input id="sh-mp" className="in" inputMode="decimal" value={form.marginPercent} onChange={(e) => setForm({ ...form, marginPercent: e.target.value })} />
          </Field>
          <div className="fld" style={{ justifyContent: "flex-end" }}>
            <span className="lbl">Asegurar por el valor</span>
            <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 36 }}>
              <Switch checked={form.insure || form.mode === "zonas"} onChange={(v) => setForm({ ...form, insure: v })} label="Asegurar el envío por el valor del pedido" disabled={disabled || form.mode === "zonas"} />
              <span className="pn-note">{form.mode === "zonas" ? "Siempre, con tarifa por zona" : "Seguro de Envia (costo extra)"}</span>
            </div>
          </div>
        </div>

        <div>
          <span className="lbl" style={{ display: "block", marginBottom: 6 }}>
            Origen (de donde sale el paquete) {snap.originComplete ? <Pill tone="ok">Completo</Pill> : <Pill tone="warn">Incompleto</Pill>}
          </span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
            <Field label="Nombre" htmlFor="sh-on">
              <input id="sh-on" className="in" value={form.origin.name} onChange={setO("name")} />
            </Field>
            <Field label="Teléfono" htmlFor="sh-op">
              <input id="sh-op" className="in" inputMode="tel" value={form.origin.phone} onChange={setO("phone")} />
            </Field>
            <Field label="Calle" htmlFor="sh-os" style={{ gridColumn: "span 2" }}>
              <input id="sh-os" className="in" value={form.origin.street} onChange={setO("street")} />
            </Field>
            <Field label="Número" htmlFor="sh-onum">
              <input id="sh-onum" className="in" value={form.origin.number} onChange={setO("number")} />
            </Field>
            <Field label="C. P." htmlFor="sh-ozip" error={zipError ?? undefined} hint={zipInfo ? `${zipInfo.city}, ${zipInfo.stateName}` : undefined}>
              <input
                id="sh-ozip"
                className="in"
                inputMode="numeric"
                maxLength={5}
                value={form.origin.postalCode}
                onChange={setO("postalCode")}
                onBlur={(e) => checkZip(e.target.value.trim())}
              />
            </Field>
            <Field label="Colonia" htmlFor="sh-od">
              <input id="sh-od" className="in" list="sh-od-list" value={form.origin.district} onChange={setO("district")} />
              <datalist id="sh-od-list">
                {(zipInfo?.suburbs ?? []).map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
            <Field label="Ciudad" htmlFor="sh-oc">
              <input id="sh-oc" className="in" value={form.origin.city} onChange={setO("city")} />
            </Field>
            <Field label="Estado" htmlFor="sh-ost">
              <select id="sh-ost" className="in" value={form.origin.state} onChange={setO("state")}>
                {MX_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        <div>
          <span className="lbl" style={{ display: "block", marginBottom: 6 }}>
            Paquete por omisión
          </span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8 }}>
            <Field label="Peso (kg)" htmlFor="sh-pw">
              <input id="sh-pw" className="in" inputMode="decimal" value={form.pkg.weightKg} onChange={setP("weightKg")} />
            </Field>
            <Field label="Largo (cm)" htmlFor="sh-pl">
              <input id="sh-pl" className="in" inputMode="decimal" value={form.pkg.lengthCm} onChange={setP("lengthCm")} />
            </Field>
            <Field label="Ancho (cm)" htmlFor="sh-pa">
              <input id="sh-pa" className="in" inputMode="decimal" value={form.pkg.widthCm} onChange={setP("widthCm")} />
            </Field>
            <Field label="Alto (cm)" htmlFor="sh-ph">
              <input id="sh-ph" className="in" inputMode="decimal" value={form.pkg.heightCm} onChange={setP("heightCm")} />
            </Field>
            <Field label="+ kg por pieza" htmlFor="sh-pp" hint="Por par o pieza">
              <input id="sh-pp" className="in" inputMode="decimal" value={form.pkg.perPieceKg} onChange={setP("perPieceKg")} />
            </Field>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8, maxWidth: 320 }}>
          <Field label="Recolección desde" htmlFor="sh-pf">
            <input id="sh-pf" className="in" type="time" value={form.pickupFrom} onChange={(e) => setForm({ ...form, pickupFrom: e.target.value })} />
          </Field>
          <Field label="Hasta" htmlFor="sh-pt">
            <input id="sh-pt" className="in" type="time" value={form.pickupTo} onChange={(e) => setForm({ ...form, pickupTo: e.target.value })} />
          </Field>
        </div>
      </fieldset>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
        <button type="button" className="btn btn-pri" onClick={save} disabled={disabled || saving}>
          {saving && <Spinner />}
          {saving ? "Guardando…" : "Guardar envíos"}
        </button>
      </div>

      <div style={{ borderTop: "1px solid #F3EEE2", marginTop: 16, paddingTop: 14 }}>
        <h3 style={{ margin: "0 0 4px", fontSize: 14 }}>Probar cotización</h3>
        <p className="pn-note" style={{ marginBottom: 8 }}>
          Cotiza con lo que está en el formulario (sin guardar). No genera guías ni cobra.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
          <Field label="C. P. destino" htmlFor="sh-tz">
            <input id="sh-tz" className="in" inputMode="numeric" maxLength={5} value={testZip} onChange={(e) => setTestZip(e.target.value)} style={{ width: 100 }} />
          </Field>
          <Field label="Piezas" htmlFor="sh-tp">
            <input id="sh-tp" className="in" inputMode="numeric" value={testPieces} onChange={(e) => setTestPieces(e.target.value)} style={{ width: 80 }} />
          </Field>
          <Field label="Valor del pedido ($)" htmlFor="sh-tv">
            <input id="sh-tv" className="in" inputMode="decimal" value={testValue} onChange={(e) => setTestValue(e.target.value)} style={{ width: 130 }} />
          </Field>
          <button type="button" className="btn btn-line" onClick={runTest} disabled={testing || !snap.tokenConfigured}>
            {testing && <Spinner />}
            {testing ? "Cotizando…" : "Probar cotización"}
          </button>
        </div>
        {test && (
          <div style={{ marginTop: 10 }}>
            <p className="pn-note">
              A {test.destination} · {test.weight} kg · pedido de {money(test.merchandise)}
              {test.insuredAmount != null ? ", asegurado por ese valor" : ", sin seguro"}
              {test.zonePrice != null && (
                <>
                  . El cliente paga <strong>{money(test.zonePrice)}</strong> por su zona
                </>
              )}
              .
            </p>
            <div className="pn-tablewrap">
              <table className="pn-table pn-tight">
                <thead>
                  <tr>
                    <th scope="col">Paquetería</th>
                    <th scope="col">Servicio</th>
                    <th scope="col">Días</th>
                    {test.insuredAmount != null && (
                      <>
                        <th scope="col" className="num">
                          Envío
                        </th>
                        <th scope="col" className="num">
                          Seguro
                        </th>
                      </>
                    )}
                    <th scope="col" className="num">
                      {test.insuredAmount != null ? "Total Envia" : "Envia"}
                    </th>
                    {test.zonePrice == null && (
                      <th scope="col" className="num">
                        Cliente
                      </th>
                    )}
                    <th scope="col">Uso</th>
                  </tr>
                </thead>
                <tbody>
                  {test.rates.map((r) => (
                    <tr key={`${r.carrier}-${r.service}`} style={r.eligible ? undefined : { opacity: 0.55 }}>
                      <td>{r.carrier}</td>
                      <td>
                        {r.serviceName}
                        <span className="pn-cellsub">
                          {r.service}
                          {r.branch ? " · sucursal" : ""}
                        </span>
                      </td>
                      <td>{r.days ?? r.estimate ?? "—"}</td>
                      {test.insuredAmount != null && (
                        <>
                          <td className="num">{money(r.cost - r.insurance)}</td>
                          <td className="num">{r.insurance > 0 ? money(r.insurance) : "No incluye"}</td>
                        </>
                      )}
                      <td className="num">{money(r.cost)}</td>
                      {test.zonePrice == null && <td className="num">{money(r.price)}</td>}
                      <td>
                        {r.picked === "estandar" ? (
                          <Pill tone="ok">Estándar</Pill>
                        ) : r.picked === "express" ? (
                          <Pill tone="info">Exprés</Pill>
                        ) : r.eligible ? (
                          ""
                        ) : (
                          <Pill tone="mute">Excluida</Pill>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {test.rates.length === 0 && <p className="pn-note">Ninguna paquetería devolvió tarifa.</p>}
            {test.errors.length > 0 && (
              <p className="pn-note" style={{ marginTop: 6 }}>
                Sin tarifa: {test.errors.join(" · ")}
              </p>
            )}
          </div>
        )}
      </div>

      <div style={{ borderTop: "1px solid #F3EEE2", marginTop: 16, paddingTop: 14 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>Rastreo automático (webhook)</h3>
          {snap.webhook.secretConfigured ? (
            <Pill tone="ok">Activo{snap.webhook.secretSource === "env" ? " · secreto en Vercel" : ""}</Pill>
          ) : (
            <Pill tone="warn">Sin registrar</Pill>
          )}
        </div>
        <p className="pn-note" style={{ margin: "4px 0 8px" }}>
          Envia avisa a <code>{snap.webhook.expectedUrl}</code> cada cambio de la guía; al entregarse, el pedido pasa a
          «Entregado» y el cliente recibe el correo. Regístralo una vez, ya publicado el sitio.
          {snap.webhook.registeredAt && ` Registrado el ${new Date(snap.webhook.registeredAt).toLocaleDateString("es-MX")}.`}
        </p>
        <button type="button" className="btn btn-line" onClick={registerWebhook} disabled={disabled || registering || !snap.tokenConfigured}>
          {registering && <Spinner />}
          {registering ? "Registrando…" : "Registrar webhook en Envia"}
        </button>
        {secretOnce && (
          <div className="pn-alert" role="alert" style={{ marginTop: 10 }}>
            <span>
              No se pudo guardar el secreto en la base. Cópialo ahora a <strong>ENVIA_WEBHOOK_SECRET</strong> en Vercel
              (no se volverá a mostrar): <code style={{ wordBreak: "break-all" }}>{secretOnce}</code>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
