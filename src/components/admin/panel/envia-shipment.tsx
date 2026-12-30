"use client";

// Pedidos › detalle › «Guía de envío (Envia)» (migración 074): crear la guía
// (propone la paquetería cotizada en el checkout, permite recotizar y elegir
// otra, peso y medidas editables, muestra el costo antes de cobrar del saldo
// de Envia), imprimir etiqueta, cancelar, programar recolección y actualizar
// el rastreo. Todo por /api/admin/shipping/orders/[id] (guardAdmin).
// Va dentro del diálogo del pedido: sin diálogos anidados, las confirmaciones
// son en línea.
import { useState } from "react";
import { toast } from "sonner";
import { adminFetch, errorText, AdminApiError } from "@/lib/admin/client";
import { MX_STATES } from "@/lib/shipping/settings";
import { safeTrackUrl } from "@/lib/orders/tracking";
import type { Order } from "@/types/order";

interface RateOption {
  carrier: string;
  carrierName: string;
  service: string;
  serviceName: string;
  totalPrice: number;
  /** Parte de totalPrice que es el seguro (con IVA); 0 = el servicio no lo incluye */
  insuranceCost: number;
  days: number | null;
  deliveryEstimate: string | null;
  branch: boolean;
  express: boolean;
  eligible: boolean;
}

interface Destination {
  name: string;
  phone: string;
  email: string;
  street: string;
  number: string;
  district: string;
  city: string;
  state: string;
  postalCode: string;
  reference: string;
}

interface Pkg {
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

interface RatesResponse {
  destination: Destination;
  suburbs: string[];
  pkg: Pkg;
  /** Valor asegurado; null = se cotizó sin seguro */
  insuredAmount: number | null;
  rates: RateOption[];
  errors: { carrier: string; message: string }[];
  proposed: { carrier: string; service: string } | null;
}

/** «Envío $155.50 + seguro $31.20», o el aviso de que no lleva seguro. */
function insuranceText(rate: RateOption, insuredAmount: number | null | undefined): string {
  if (insuredAmount == null) return "Sin seguro";
  if (!(rate.insuranceCost > 0)) return "Este servicio no incluye seguro";
  return `Envío ${mxn(rate.totalPrice - rate.insuranceCost)} + seguro ${mxn(rate.insuranceCost)}`;
}

const mxn = (n: number | null | undefined) =>
  n == null ? "—" : new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n);

const input = "h-9 w-full rounded-md border border-input bg-white px-2 text-sm";
const btn = "inline-flex items-center justify-center gap-1 rounded-md border px-3 py-1.5 text-sm font-semibold disabled:opacity-50";
const btnGold = `${btn} border-[#D4AF37] bg-[#D4AF37] text-[#1a1a1a] hover:bg-[#B8941E]`;
const btnLine = `${btn} border-[#C5AB78] bg-white text-[#5E4A22] hover:bg-[#F7F1E3]`;
const btnDanger = `${btn} border-red-700 bg-red-700 text-white hover:bg-red-800`;

const STATUS_ES: Record<string, string> = {
  Created: "Guía creada",
  "Picked Up": "Recolectado",
  Shipped: "En camino",
  "Out for Delivery": "En reparto",
  Delivered: "Entregado",
  Canceled: "Cancelada",
  Returned: "Devuelto",
  Delayed: "Retrasado",
  "Delivery Attempt": "Intento de entrega",
  "Address error": "Error de dirección",
};

const todayMx = () => new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 10);

export function EnviaShipment({ order, onChanged }: { order: Order; onChanged: () => void }) {
  const [step, setStep] = useState<"idle" | "form" | "confirm">("idle");
  const [busy, setBusy] = useState<string | null>(null);
  const [data, setData] = useState<RatesResponse | null>(null);
  const [dest, setDest] = useState<Destination | null>(null);
  const [pkg, setPkg] = useState<Record<keyof Pkg, string> | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [pickupOpen, setPickupOpen] = useState(false);
  const [pickup, setPickup] = useState({ date: todayMx(), timeFrom: "", timeTo: "" });

  if (!("envia_shipment_id" in order)) {
    return (
      <div className="rounded-lg border border-dashed border-[#E2D9C4] p-3 text-sm text-muted-foreground">
        Guías automáticas con Envia: falta correr la migración 074.
      </div>
    );
  }

  const url = `/api/admin/shipping/orders/${order.id}`;
  const call = <T,>(body: Record<string, unknown>) =>
    adminFetch<T>(url, { method: "POST", body: JSON.stringify(body) });

  const pkgNumbers = (): Pkg | null => {
    if (!pkg) return null;
    const n = (v: string) => Number(v.replace(",", "."));
    return { weightKg: n(pkg.weightKg), lengthCm: n(pkg.lengthCm), widthCm: n(pkg.widthCm), heightCm: n(pkg.heightCm) };
  };

  const loadRates = async (first: boolean) => {
    setBusy("rates");
    setError(null);
    try {
      const r = await call<RatesResponse>({
        action: "rates",
        ...(first ? {} : { destination: dest, pkg: pkgNumbers() }),
      });
      setData(r);
      if (first) {
        setDest(r.destination);
        setPkg({
          weightKg: String(r.pkg.weightKg),
          lengthCm: String(r.pkg.lengthCm),
          widthCm: String(r.pkg.widthCm),
          heightCm: String(r.pkg.heightCm),
        });
      }
      const key = (x: { carrier: string; service: string }) => `${x.carrier}|${x.service}`;
      const keys = new Set(r.rates.map(key));
      const proposed = r.proposed && keys.has(key(r.proposed)) ? key(r.proposed) : null;
      const cheapest = r.rates.find((x) => x.eligible) ?? r.rates[0];
      setChoice((c) => (c && keys.has(c) ? c : proposed ?? (cheapest ? key(cheapest) : null)));
      setStep("form");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const chosen = data?.rates.find((r) => `${r.carrier}|${r.service}` === choice) ?? null;

  const create = async () => {
    if (!chosen || !dest) return;
    setBusy("create");
    setError(null);
    try {
      const r = await call<{ trackingNumber: string; carrier: string; saved: boolean; emailSent: boolean; labelUrl: string | null }>({
        action: "create",
        carrier: chosen.carrier,
        service: chosen.service,
        destination: dest,
        pkg: pkgNumbers(),
        expectedCost: chosen.totalPrice,
      });
      if (!r.saved) {
        toast.warning(`Guía ${r.carrier} ${r.trackingNumber} creada, pero no se guardó en el pedido`, {
          description: "Anótala. Etiqueta: " + (r.labelUrl ?? "—"),
          duration: 60000,
        });
      } else {
        toast.success(`Guía ${r.carrier} ${r.trackingNumber} creada`, {
          description: r.emailSent ? "El pedido pasó a Enviado y se avisó al cliente." : "El pedido pasó a Enviado.",
        });
      }
      setStep("idle");
      setData(null);
      onChanged();
    } catch (e) {
      if (e instanceof AdminApiError && e.status === 409 && /costo cambió/i.test(e.message)) {
        // Se recotiza para mostrar el costo nuevo antes de volver a confirmar
        setError(e.message);
        setStep("form");
        await loadRates(false);
      } else {
        setError(errorText(e));
        setStep("form");
      }
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    setBusy("cancel");
    setError(null);
    try {
      const r = await call<{ refundedAmount: number | null; balanceReturned: boolean; statusReverted: boolean }>({ action: "cancel" });
      toast.success("Guía cancelada", {
        description: r.balanceReturned
          ? `Envia regresó ${mxn(r.refundedAmount)} al saldo.`
          : "Envia no reportó reembolso inmediato; revisa tu saldo en Envia.",
      });
      setConfirmCancel(false);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const schedule = async () => {
    setBusy("pickup");
    setError(null);
    try {
      const r = await call<{ confirmation: string | null; date: string }>({ action: "pickup", ...pickup });
      toast.success("Recolección programada", { description: r.confirmation ? `Confirmación ${r.confirmation}` : r.date });
      setPickupOpen(false);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const track = async () => {
    setBusy("track");
    setError(null);
    try {
      const r = await call<{ status: string | null; statusChanged: boolean }>({ action: "track" });
      toast.success(`Rastreo: ${STATUS_ES[r.status ?? ""] ?? r.status ?? "sin cambios"}`, {
        description: r.statusChanged ? "El pedido pasó a Entregado y se avisó al cliente." : undefined,
      });
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const active = !!order.envia_shipment_id || !!order.envia_label_url;
  const events = [...(order.tracking_events ?? [])].reverse().slice(0, 6);
  const setD = (k: keyof Destination) => (e: { target: { value: string } }) =>
    setDest((d) => (d ? { ...d, [k]: e.target.value } : d));
  const setK = (k: keyof Pkg) => (e: { target: { value: string } }) => setPkg((p) => (p ? { ...p, [k]: e.target.value } : p));
  const visibleRates = (data?.rates ?? []).filter((r) => showAll || r.eligible);

  return (
    <section className="space-y-3 rounded-lg border border-[#E2D9C4] bg-[#FBF9F4] p-3 text-sm" aria-labelledby={`envia-${order.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id={`envia-${order.id}`} className="font-semibold">
          Guía de envío (Envia)
        </h4>
        {order.envia_carrier && !active && (
          <span className="text-xs text-muted-foreground">
            Cotizado en el checkout: {order.envia_carrier} · {order.envia_service} · {mxn(order.envia_quoted_cost)} (cobrado{" "}
            {mxn(order.shipping_charged ?? order.shipping_cost)})
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-red-800">
          {error}
        </p>
      )}

      {active ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <div>
              <p className="text-xs text-muted-foreground">Guía</p>
              <p className="font-mono">
                {order.shipping_carrier} · {order.tracking_number}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Estado</p>
              <p>{STATUS_ES[order.tracking_status ?? ""] ?? order.tracking_status ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Costo</p>
              <p>{mxn(order.envia_label_cost)}</p>
            </div>
            {order.pickup_date && (
              <div>
                <p className="text-xs text-muted-foreground">Recolección</p>
                <p>
                  {order.pickup_date}
                  {order.pickup_confirmation ? ` · ${order.pickup_confirmation}` : ""}
                </p>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {safeTrackUrl(order.envia_label_url) && (
              <a href={safeTrackUrl(order.envia_label_url) ?? undefined} target="_blank" rel="noopener noreferrer" className={btnGold}>
                Imprimir etiqueta
              </a>
            )}
            {safeTrackUrl(order.envia_track_url) && (
              <a href={safeTrackUrl(order.envia_track_url) ?? undefined} target="_blank" rel="noopener noreferrer" className={btnLine}>
                Rastrear
              </a>
            )}
            <button type="button" className={btnLine} onClick={track} disabled={!!busy}>
              {busy === "track" ? "Consultando…" : "Actualizar rastreo"}
            </button>
            <button type="button" className={btnLine} onClick={() => setPickupOpen((v) => !v)} disabled={!!busy} aria-expanded={pickupOpen}>
              Programar recolección
            </button>
            {order.status !== "Entregado" && (
              <button type="button" className={btnLine} onClick={() => setConfirmCancel(true)} disabled={!!busy}>
                Cancelar guía
              </button>
            )}
          </div>

          {pickupOpen && (
            <div className="flex flex-wrap items-end gap-2 rounded-md border border-[#E2D9C4] bg-white p-2">
              <label className="text-xs">
                Fecha
                <input type="date" className={input} min={todayMx()} value={pickup.date} onChange={(e) => setPickup({ ...pickup, date: e.target.value })} />
              </label>
              <label className="text-xs">
                Desde
                <input type="time" className={input} value={pickup.timeFrom} onChange={(e) => setPickup({ ...pickup, timeFrom: e.target.value })} />
              </label>
              <label className="text-xs">
                Hasta
                <input type="time" className={input} value={pickup.timeTo} onChange={(e) => setPickup({ ...pickup, timeTo: e.target.value })} />
              </label>
              <button type="button" className={btnGold} onClick={schedule} disabled={!!busy}>
                {busy === "pickup" ? "Programando…" : "Confirmar recolección"}
              </button>
              <p className="w-full text-xs text-muted-foreground">Vacío = el horario de Configuración.</p>
            </div>
          )}

          {confirmCancel && (
            <div role="alertdialog" aria-labelledby={`cx-${order.id}`} className="rounded-md border border-red-200 bg-red-50 p-3">
              <p id={`cx-${order.id}`} className="font-semibold text-red-900">
                ¿Cancelar la guía {order.tracking_number}?
              </p>
              <p className="mt-1 text-red-900">
                Envia regresa el saldo si la paquetería lo permite (normalmente si aún no se recolecta). El pedido vuelve a
                «Procesando» sin avisar al cliente.
              </p>
              <div className="mt-2 flex gap-2">
                <button type="button" className={btnDanger} onClick={cancel} disabled={!!busy}>
                  {busy === "cancel" ? "Cancelando…" : "Sí, cancelar guía"}
                </button>
                <button type="button" className={btnLine} onClick={() => setConfirmCancel(false)} disabled={!!busy}>
                  No
                </button>
              </div>
            </div>
          )}
        </div>
      ) : order.status === "Cancelado" ? (
        <p className="text-muted-foreground">El pedido está cancelado.</p>
      ) : order.status === "Entregado" ? (
        <p className="text-muted-foreground">El pedido ya se entregó sin guía de Envia.</p>
      ) : order.payment_status !== "Pagado" ? (
        <p className="text-muted-foreground">La guía se crea cuando el pedido esté pagado.</p>
      ) : step === "idle" ? (
        <button type="button" className={btnGold} onClick={() => loadRates(true)} disabled={!!busy}>
          {busy === "rates" ? "Cotizando…" : "Crear guía"}
        </button>
      ) : (
        dest &&
        pkg && (
          <div className="space-y-3">
            <fieldset className="grid gap-2 sm:grid-cols-3">
              <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Destino</legend>
              <label className="text-xs">
                Nombre
                <input className={input} value={dest.name} onChange={setD("name")} />
              </label>
              <label className="text-xs">
                Teléfono
                <input className={input} inputMode="tel" value={dest.phone} onChange={setD("phone")} />
              </label>
              <label className="text-xs">
                C. P.
                <input className={input} inputMode="numeric" maxLength={5} value={dest.postalCode} onChange={setD("postalCode")} />
              </label>
              <label className="text-xs sm:col-span-2">
                Calle
                <input className={input} value={dest.street} onChange={setD("street")} />
              </label>
              <label className="text-xs">
                Número exterior
                <input className={input} value={dest.number} onChange={setD("number")} />
              </label>
              <label className="text-xs">
                Colonia
                <input className={input} list={`sub-${order.id}`} value={dest.district} onChange={setD("district")} />
                <datalist id={`sub-${order.id}`}>
                  {(data?.suburbs ?? []).map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </label>
              <label className="text-xs">
                Ciudad
                <input className={input} value={dest.city} onChange={setD("city")} />
              </label>
              <label className="text-xs">
                Estado
                <select className={input} value={dest.state} onChange={setD("state")}>
                  <option value="">Elige…</option>
                  {MX_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs sm:col-span-3">
                Referencia (interior, entre calles)
                <input className={input} value={dest.reference} onChange={setD("reference")} />
              </label>
            </fieldset>

            <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Paquete</legend>
              {(
                [
                  ["weightKg", "Peso (kg)"],
                  ["lengthCm", "Largo (cm)"],
                  ["widthCm", "Ancho (cm)"],
                  ["heightCm", "Alto (cm)"],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="text-xs">
                  {label}
                  <input className={input} inputMode="decimal" value={pkg[k]} onChange={setK(k)} />
                </label>
              ))}
            </fieldset>

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={btnLine} onClick={() => loadRates(false)} disabled={!!busy}>
                {busy === "rates" ? "Cotizando…" : "Recotizar"}
              </button>
              <label className="inline-flex items-center gap-1 text-xs">
                <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Ver también las
                excluidas en Configuración
              </label>
            </div>

            <fieldset>
              <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Paquetería</legend>
              {visibleRates.length === 0 ? (
                <p className="text-muted-foreground">Sin tarifas. Revisa el destino o el paquete y recotiza.</p>
              ) : (
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {visibleRates.map((r) => {
                    const key = `${r.carrier}|${r.service}`;
                    const proposed = data?.proposed && `${data.proposed.carrier}|${data.proposed.service}` === key;
                    return (
                      <label
                        key={key}
                        className={`flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 ${choice === key ? "border-[#D4AF37] bg-white" : "border-transparent"}`}
                      >
                        <input type="radio" name={`rate-${order.id}`} checked={choice === key} onChange={() => setChoice(key)} />
                        <span className="flex-1">
                          <strong>{r.carrierName}</strong> · {r.serviceName}
                          <span className="block text-xs text-muted-foreground">
                            {r.days != null ? `${r.days} día(s)` : r.deliveryEstimate ?? ""}
                            {r.express ? " · exprés" : ""}
                            {r.branch ? " · sucursal" : ""}
                            {proposed ? " · cotizada en el checkout" : ""}
                            {!r.eligible ? " · excluida en Configuración" : ""}
                          </span>
                          <span className="block text-xs text-muted-foreground">{insuranceText(r, data?.insuredAmount)}</span>
                        </span>
                        <strong>{mxn(r.totalPrice)}</strong>
                      </label>
                    );
                  })}
                </div>
              )}
              {data && data.errors.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">Sin tarifa: {data.errors.map((e) => e.carrier).join(", ")}</p>
              )}
            </fieldset>

            {step === "confirm" && chosen ? (
              <div role="alertdialog" aria-labelledby={`cf-${order.id}`} className="rounded-md border border-[#D4AF37] bg-white p-3">
                <p id={`cf-${order.id}`} className="font-semibold">
                  Se cobrarán {mxn(chosen.totalPrice)} del saldo de Envia
                </p>
                <p className="mt-1">
                  {insuranceText(chosen, data?.insuredAmount)}
                  {data?.insuredAmount != null && chosen.insuranceCost > 0 ? ` (cubre ${mxn(data.insuredAmount)})` : ""}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {chosen.carrierName} · {chosen.serviceName}. Al crearla, el pedido pasa a «Enviado» y el cliente recibe el
                  correo con el rastreo.
                </p>
                <div className="mt-2 flex gap-2">
                  <button type="button" className={btnGold} onClick={create} disabled={!!busy}>
                    {busy === "create" ? "Creando guía…" : "Confirmar y crear guía"}
                  </button>
                  <button type="button" className={btnLine} onClick={() => setStep("form")} disabled={!!busy}>
                    Volver
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnGold} onClick={() => setStep("confirm")} disabled={!chosen || !!busy}>
                  {chosen ? `Crear guía por ${mxn(chosen.totalPrice)}` : "Elige una paquetería"}
                </button>
                <button
                  type="button"
                  className={btnLine}
                  onClick={() => {
                    setStep("idle");
                    setError(null);
                  }}
                  disabled={!!busy}
                >
                  Cerrar
                </button>
              </div>
            )}
          </div>
        )
      )}

      {events.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Rastreo{order.tracking_updated_at ? ` · ${new Date(order.tracking_updated_at).toLocaleString("es-MX")}` : ""}
          </p>
          <ol className="space-y-1">
            {events.map((e, i) => (
              <li key={`${e.date}-${i}`} className="text-xs">
                <span className="text-muted-foreground">{e.date ?? ""}</span> · {STATUS_ES[e.event] ?? e.event}
                {e.location ? ` · ${e.location}` : ""}
                {e.description ? ` — ${e.description}` : ""}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
