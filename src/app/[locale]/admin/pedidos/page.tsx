"use client";

// Pedidos (Panel.dc.html): filtros por situación, forma de pago y estado.
// El cambio de estado va por /api/admin/orders/status, que además manda el
// correo al cliente (al pasar a Enviado, con la guía capturada o la de Envia).
// Como en el diseño, cada fila lleva su acción: «Confirmar pago» en las
// transferencias por confirmar (misma ruta, con confirmPayment: marca el
// cobro como Pagado, descuenta existencias y avisa al cliente) y «Marcar
// enviado» en los pagados por enviar.
// Al abrir se cancelan los pedidos con tarjeta sin pagar más viejos que los
// días configurados (/api/admin/orders/cleanup; nunca se borran).
// Los estados o formas de pago desconocidos se muestran tal cual.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { getAllOrders, getOrderById, deleteOrderPermanently } from "@/lib/supabase/orders";
import { adminFetch, errorText } from "@/lib/admin/client";
import { getWhatsAppHref } from "@/lib/whatsapp";
import { DEFAULT_CARRIER, orderTrackingUrl } from "@/lib/orders/tracking";
import { EnviaShipment } from "@/components/admin/panel/envia-shipment";
import type { Order, OrderListItem } from "@/types/order";
import { PanelLoading, Pill, money, refreshPanelBadges, shortDate } from "@/components/admin/panel/ui";
import {
  ORDER_STATUSES,
  needsAttention,
  paymentMethodLabel,
  paymentStatusTone,
} from "@/components/admin/panel/order-labels";

type Filter = "todos" | "atender" | "porPagar" | "pagados" | "enviados" | "cancelados";

const FILTERS: [Filter, string, (o: OrderListItem) => boolean][] = [
  ["todos", "Todos", () => true],
  ["atender", "Por atender", needsAttention],
  ["porPagar", "Pendientes de pago", (o) => o.payment_status !== "Pagado" && o.status !== "Cancelado"],
  ["pagados", "Pagados", (o) => o.payment_status === "Pagado"],
  ["enviados", "Enviados", (o) => o.status === "Enviado" || o.status === "Entregado"],
  ["cancelados", "Cancelados", (o) => o.status === "Cancelado"],
];

const COLS = "96px 84px minmax(160px,1fr) 64px 110px 150px 110px 150px 236px";

/** Opciones de «Cancelar pendientes tras» (0 = nunca). */
const PENDING_DAYS: [number, string][] = [
  [3, "3 días"],
  [7, "7 días"],
  [15, "15 días"],
  [30, "30 días"],
  [0, "Nunca"],
];

/** Pedido con tarjeta de la tienda, sin pagar y más viejo que `days` días (misma regla que el servidor). */
const isStale = (o: OrderListItem, days: number, now: number) =>
  days > 0 &&
  o.status === "Pendiente" &&
  o.payment_method === "Tarjeta" &&
  (o.source ?? "web") === "web" &&
  (o.payment_status === "Pendiente" || o.payment_status === "Fallido") &&
  new Date(o.created_at).getTime() < now - days * 24 * 60 * 60 * 1000;

type CleanupResult = { days: number; has064: boolean; cancelled: string[]; skipped: string[] };

/** Transferencia sin confirmar: lleva el botón «Confirmar pago». */
const canConfirmPayment = (o: OrderListItem) =>
  (o.payment_method ?? "").toLowerCase().startsWith("transfer") &&
  o.payment_status === "Pendiente" &&
  o.status !== "Cancelado";

/** Pagado y por enviar: lleva el botón «Marcar enviado». */
const canMarkShipped = (o: OrderListItem) => o.payment_status === "Pagado" && o.status === "Procesando";

export default function OrdersAdmin() {
  const t = useTranslations("admin.orders");
  const [orders, setOrders] = useState<OrderListItem[] | null>(null);
  const [filter, setFilter] = useState<Filter>("todos");
  const [query, setQuery] = useState("");
  const [changing, setChanging] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ id: string; order: Order | null; loading: boolean } | null>(null);
  const [orderToDelete, setOrderToDelete] = useState<OrderListItem | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  // Reglas de la migración 064
  const [rules, setRules] = useState<{ has064: boolean; pendingOrderDays: number } | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [now, setNow] = useState(0);
  // Pasar a Enviado: guía de envío (opcional)
  const [shipping, setShipping] = useState<{ order: OrderListItem; tracking: string; carrier: string } | null>(null);
  // «Confirmar pago» de una transferencia (con confirmación)
  const [confirming, setConfirming] = useState<OrderListItem | null>(null);

  const load = useCallback(() => {
    getAllOrders().then((list) => {
      setOrders(list);
      setNow(Date.now());
    });
  }, []);

  /** Cancela los pedidos vencidos en el servidor y recarga la lista. */
  const cleanup = useCallback(
    async (manual: boolean) => {
      setCleaning(true);
      try {
        const res = await adminFetch<CleanupResult>("/api/admin/orders/cleanup", { method: "POST" });
        if (res.cancelled.length > 0) {
          toast.success(`${res.cancelled.length} pedidos sin pagar cancelados`, { description: res.cancelled.join(", ") });
          refreshPanelBadges();
        } else if (manual) {
          toast.message(res.skipped.length > 0 ? "No se pudieron cancelar algunos pedidos" : "No hay pedidos vencidos", {
            description: res.skipped.length > 0 ? `Revísalos en Stripe: ${res.skipped.join(", ")}` : undefined,
          });
        }
      } catch (e) {
        if (manual) toast.error("No se pudieron cancelar los pedidos vencidos", { description: errorText(e) });
      } finally {
        setCleaning(false);
        load();
      }
    },
    [load]
  );

  useEffect(() => {
    adminFetch<{ has064: boolean; pendingOrderDays: number }>("/api/admin/store-rules")
      .then((r) => {
        setRules(r);
        // Limpieza perezosa: solo si hay días configurados
        if (r.has064 && r.pendingOrderDays > 0) cleanup(false);
        else load();
      })
      .catch(() => {
        setRules({ has064: false, pendingOrderDays: 0 });
        load();
      });
  }, [cleanup, load]);

  const setDays = async (days: number) => {
    try {
      const r = await adminFetch<{ has064: boolean; pendingOrderDays: number }>("/api/admin/store-rules", {
        method: "POST",
        body: JSON.stringify({ pendingOrderDays: days }),
      });
      setRules(r);
      toast.success(days ? `Los pedidos sin pagar se cancelarán a los ${days} días` : "Los pedidos sin pagar ya no se cancelan solos");
    } catch (e) {
      toast.error("No se pudo guardar", { description: errorText(e) });
    }
  };

  const statusLabel = (status: string) => {
    const map: Record<string, string> = {
      Pendiente: t("pending"),
      Procesando: t("processing"),
      Enviado: t("shipped"),
      Entregado: t("delivered"),
      Cancelado: t("cancelled"),
    };
    return map[status] ?? status;
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const test = FILTERS.find(([k]) => k === filter)?.[2] ?? (() => true);
    return (orders ?? []).filter(
      (o) =>
        test(o) &&
        (!q ||
          o.order_number.toLowerCase().includes(q) ||
          o.customer_name.toLowerCase().includes(q) ||
          o.customer_email.toLowerCase().includes(q))
    );
  }, [orders, filter, query]);

  // Actualiza el pedido y manda al cliente el correo del nuevo estado
  const changeStatus = async (
    order: OrderListItem,
    status: string,
    tracking?: { trackingNumber: string; carrier: string }
  ) => {
    setChanging(order.id);
    try {
      const result = await adminFetch<{
        emailSent?: boolean;
        emailError?: string;
        customerEmail?: string;
        trackingSaved?: boolean;
      }>("/api/admin/orders/status", {
        method: "POST",
        body: JSON.stringify({ orderId: order.id, status, ...(tracking ?? {}) }),
      });
      if (tracking?.trackingNumber && !result.trackingSaved) {
        toast.warning("La guía no se guardó en el pedido", {
          description: "Falta correr la migración 064. Sí se incluyó en el correo al cliente.",
        });
      }
      if (result.emailSent) {
        toast.success(t("statusUpdated"), { description: t("statusEmailSent", { email: result.customerEmail ?? "" }) });
      } else if (result.emailError) {
        toast.warning(t("statusUpdated"), { description: t("statusEmailFailed") });
      } else {
        toast.success(t("statusUpdated"));
      }
      refreshPanelBadges();
    } catch (e) {
      toast.error("Error al actualizar el estado", { description: errorText(e) });
    } finally {
      setChanging(null);
      load();
    }
  };

  // «Confirmar pago»: misma ruta que el cambio de estado, con confirmPayment
  const confirmPayment = async (order: OrderListItem) => {
    setConfirming(null);
    setChanging(order.id);
    try {
      const result = await adminFetch<{ emailSent?: boolean; emailError?: string; customerEmail?: string }>(
        "/api/admin/orders/status",
        { method: "POST", body: JSON.stringify({ orderId: order.id, status: "Procesando", confirmPayment: true }) }
      );
      toast.success(`${order.order_number}: pago confirmado`, {
        description: result.emailSent
          ? t("statusEmailSent", { email: result.customerEmail ?? "" })
          : result.emailError
            ? t("statusEmailFailed")
            : undefined,
      });
      refreshPanelBadges();
    } catch (e) {
      toast.error("No se pudo confirmar el pago", { description: errorText(e) });
    } finally {
      setChanging(null);
      load();
    }
  };

  const openDetail = async (id: string) => {
    setDetail({ id, order: null, loading: true });
    const order = await getOrderById(id);
    setDetail((d) => (d && d.id === id ? { id, order, loading: false } : d));
  };

  const deleteNeedsTyping = orderToDelete?.payment_status === "Pagado";
  const canConfirmDelete =
    !!orderToDelete && (!deleteNeedsTyping || deleteConfirmText.trim() === orderToDelete.order_number);

  const handleDelete = async () => {
    if (!orderToDelete || !canConfirmDelete) return;
    setIsDeleting(true);
    const result = await deleteOrderPermanently(orderToDelete.id);
    setIsDeleting(false);
    if (result.success) {
      toast.success(t("deleted"), { description: orderToDelete.order_number });
      setOrderToDelete(null);
      setDeleteConfirmText("");
      refreshPanelBadges();
      load();
    } else {
      toast.error(t("deleteError"), { description: result.error });
    }
  };

  if (!orders) return <PanelLoading text="Cargando pedidos…" />;

  const sel = detail?.order;
  const days = rules?.pendingOrderDays ?? 0;
  const stale = orders.filter((o) => isStale(o, days, now));
  const selTracking = sel ? orderTrackingUrl(sel) : null;

  return (
    <div className="c-pedidos pn-stack">
      <div className="pn-bar">
        <div className="pn-chips">
          {FILTERS.map(([k, label, test]) => (
            <button key={k} type="button" className="chipk" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label} · {orders.filter(test).length}
            </button>
          ))}
        </div>
        <div className="pn-chips" style={{ alignItems: "center", gap: 8 }}>
          <label htmlFor="in-dias" className="pn-muted" style={{ fontSize: 12.5 }}>
            Cancelar pendientes tras
          </label>
          <select
            id="in-dias"
            className="in"
            value={String(days)}
            disabled={!rules?.has064}
            title={rules && !rules.has064 ? "Falta correr la migración 064" : undefined}
            onChange={(e) => setDays(Number(e.target.value))}
            style={{ width: "auto", minHeight: 32 }}
          >
            {PENDING_DAYS.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
          {stale.length > 0 && (
            <button type="button" className="btn btn-red btn-sm" disabled={cleaning} onClick={() => cleanup(true)}>
              Cancelar vencidos ({stale.length})
            </button>
          )}
        </div>
        <input
          className="in"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPlaceholder")}
          style={{ maxWidth: 300 }}
        />
      </div>

      <div className="card pn-scroll pn-sticky-end" tabIndex={0} role="region" aria-label="Tabla de pedidos">
        <div style={{ minWidth: 1180 }}>
          <div className="row h" style={{ gridTemplateColumns: COLS }}>
            <span>Pedido</span>
            <span>Fecha</span>
            <span>Cliente</span>
            <span className="num">Pares</span>
            <span className="num">Total</span>
            <span>Pago</span>
            <span>Cobro</span>
            <span>Estado</span>
            <span />
          </div>
          {visible.length === 0 ? (
            <div className="pn-empty">{t("noOrdersFound")}</div>
          ) : (
            visible.map((o) => {
              const known = (ORDER_STATUSES as readonly string[]).includes(o.status);
              return (
                <div key={o.id} className="row" style={{ gridTemplateColumns: COLS, paddingTop: 6, paddingBottom: 6 }}>
                  <strong style={{ fontSize: 12.5 }}>{o.order_number}</strong>
                  <span className="pn-muted" style={{ fontSize: 12.5 }}>
                    {shortDate(o.created_at)}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>{o.customer_name}</span>
                    <span className="pn-muted" style={{ fontSize: 11.5, wordBreak: "break-all" }}>
                      {o.customer_email}
                    </span>
                  </span>
                  <span className="num" style={{ fontSize: 12.5 }}>
                    {o.total_pairs ?? "—"}
                  </span>
                  <span className="num" style={{ fontWeight: 700 }}>
                    {money(o.total)}
                    {o.currency === "USD" && o.total_charged != null && (
                      <span className="pn-muted" style={{ display: "block", fontSize: 11, fontWeight: 500 }}>
                        cobrado {money(o.total_charged, "USD")}
                      </span>
                    )}
                  </span>
                  <span style={{ fontSize: 12.5 }}>{paymentMethodLabel(o.payment_method, o.source)}</span>
                  <span>
                    <Pill tone={paymentStatusTone(o.payment_status)}>{o.payment_status ?? "—"}</Pill>
                  </span>
                  <select
                    className="in"
                    value={o.status}
                    disabled={changing === o.id}
                    aria-label={`Estado del pedido ${o.order_number}`}
                    onChange={(e) =>
                      e.target.value === "Enviado"
                        ? setShipping({ order: o, tracking: "", carrier: DEFAULT_CARRIER })
                        : changeStatus(o, e.target.value)
                    }
                    style={{ minHeight: 30, fontSize: 12.5 }}
                  >
                    {!known && (
                      <option value={o.status} disabled>
                        {o.status}
                      </option>
                    )}
                    {ORDER_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {statusLabel(s)}
                      </option>
                    ))}
                  </select>
                  <span style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                    {canConfirmPayment(o) && (
                      <button
                        type="button"
                        className="btn btn-pri btn-sm"
                        disabled={changing === o.id}
                        onClick={() => setConfirming(o)}
                        aria-label={`Confirmar pago del pedido ${o.order_number}`}
                      >
                        Confirmar pago
                      </button>
                    )}
                    {canMarkShipped(o) && (
                      <button
                        type="button"
                        className="btn btn-line btn-sm"
                        disabled={changing === o.id}
                        onClick={() => setShipping({ order: o, tracking: "", carrier: DEFAULT_CARRIER })}
                        aria-label={`Marcar enviado el pedido ${o.order_number}`}
                      >
                        Marcar enviado
                      </button>
                    )}
                    <button type="button" className="btn btn-line btn-sm" onClick={() => openDetail(o.id)}>
                      Ver
                    </button>
                    <button
                      type="button"
                      className="btn btn-red btn-sm"
                      aria-label={`${t("deleteOrder")} ${o.order_number}`}
                      onClick={() => {
                        setDeleteConfirmText("");
                        setOrderToDelete(o);
                      }}
                    >
                      ✕
                    </button>
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
      <p className="pn-note">
        Un pedido pendiente de pago es uno que se empezó y no se pagó (o una transferencia por confirmar: usa
        «Confirmar pago» cuando veas el depósito). Al cambiar
        el estado se avisa al cliente por correo; al marcarlo enviado puedes capturar la guía a mano o generarla con Envia desde «Ver». Los pagados con
        tarjeta se marcan solos cuando Stripe confirma el cobro. Los pedidos con tarjeta sin pagar se cancelan (no se
        borran) después de los días elegidos; los pagados y enviados quedan como registro.
      </p>

      <AlertDialog open={!!confirming} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar pago</AlertDialogTitle>
            <AlertDialogDescription>
              {confirming?.order_number} · {confirming?.customer_name} · {money(confirming?.total)}. Confírmalo solo si
              ya viste el depósito en la cuenta: el pedido pasa a Procesando, el cobro queda como Pagado, se descuentan
              las existencias y se avisa al cliente por correo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (confirming) confirmPayment(confirming);
              }}
              className="bg-[#1B1515] text-white hover:bg-[#3A2F2A]"
            >
              Confirmar pago
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!shipping} onOpenChange={(open) => !open && setShipping(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Marcar como enviado</DialogTitle>
            <DialogDescription>
              {shipping?.order.order_number} · {shipping?.order.customer_name}. El cliente recibe el aviso por correo con
              la guía y el link de rastreo.
            </DialogDescription>
          </DialogHeader>
          <form
            className="on-panel"
            onSubmit={(e) => {
              e.preventDefault();
              if (!shipping) return;
              const { order, tracking, carrier } = shipping;
              setShipping(null);
              changeStatus(order, "Enviado", { trackingNumber: tracking.trim(), carrier: carrier.trim() || DEFAULT_CARRIER });
            }}
            style={{ display: "flex", flexDirection: "column", gap: 10 }}
          >
            <div className="fld">
              <label className="lbl" htmlFor="ship-guia">
                Número de guía <span className="pn-muted">(opcional)</span>
              </label>
              <input
                id="ship-guia"
                className="in"
                value={shipping?.tracking ?? ""}
                onChange={(e) => setShipping((s) => (s ? { ...s, tracking: e.target.value } : s))}
                autoComplete="off"
                maxLength={40}
                autoFocus
              />
            </div>
            <div className="fld">
              <label className="lbl" htmlFor="ship-carrier">
                Paquetería
              </label>
              <input
                id="ship-carrier"
                className="in"
                value={shipping?.carrier ?? ""}
                onChange={(e) => setShipping((s) => (s ? { ...s, carrier: e.target.value } : s))}
                maxLength={40}
              />
            </div>
            <p className="pn-note">Para generar la guía con Envia (cobra del saldo de Envia), abre el pedido con «Ver».</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn btn-line btn-sm" onClick={() => setShipping(null)}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-pri btn-sm">
                Marcar enviado
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!detail} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("orderDetails")}</DialogTitle>
            <DialogDescription>{sel?.order_number ?? ""}</DialogDescription>
          </DialogHeader>
          {detail?.loading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Cargando…</p>
          ) : !sel ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No se pudo cargar la información del pedido</p>
          ) : (
            <div className="space-y-5 text-sm">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <h4 className="mb-1 font-semibold">{t("customer")}</h4>
                  <p className="text-muted-foreground">{sel.customer_name}</p>
                  <p className="text-muted-foreground break-all">{sel.customer_email}</p>
                  {sel.customer_phone && <p className="text-muted-foreground">{sel.customer_phone}</p>}
                  {sel.customer_whatsapp && (
                    <a
                      href={
                        getWhatsAppHref(
                          sel.customer_whatsapp,
                          `Hola ${sel.customer_name}, te escribimos de Oro Nacional sobre tu pedido ${sel.order_number}.`
                        ) ?? undefined
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex rounded-full bg-[#E8EEE8] px-3 py-1 text-xs font-semibold text-[#3F5A48]"
                    >
                      {t("openWhatsapp")} · {sel.customer_whatsapp}
                    </a>
                  )}
                </div>
                <div>
                  <h4 className="mb-1 font-semibold">Dirección de envío</h4>
                  <p className="text-muted-foreground">{sel.shipping_address}</p>
                  <p className="text-muted-foreground">
                    {sel.shipping_city}, {sel.shipping_state} {sel.shipping_zip_code}
                  </p>
                  <p className="text-muted-foreground">{sel.shipping_country}</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-x-8 gap-y-3">
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">Estado del pedido</p>
                  <span className="rounded-full bg-[#F1EBDB] px-3 py-1 text-xs font-semibold text-[#7E6637]">
                    {statusLabel(sel.status)}
                  </span>
                </div>
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">Cobro</p>
                  <p>{sel.payment_status ?? "—"}</p>
                </div>
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">Forma de pago</p>
                  <p>{paymentMethodLabel(sel.payment_method, sel.source)}</p>
                </div>
                {sel.currency === "USD" && (
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">Moneda</p>
                    <p>
                      USD {sel.total_charged != null ? `· ${money(sel.total_charged, "USD")}` : ""}
                      {sel.exchange_rate ? ` (TC ${sel.exchange_rate})` : ""}
                    </p>
                  </div>
                )}
                {sel.order_kind === "broquel" && (
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">Envío</p>
                    <p>{sel.shipping_method === "express" ? "Exprés" : "Estándar"}</p>
                  </div>
                )}
                {sel.tracking_number && (
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">Guía</p>
                    <p>
                      {sel.shipping_carrier || DEFAULT_CARRIER} · {sel.tracking_number}
                      {selTracking && (
                        <>
                          {" "}
                          <a href={selTracking} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#7E6637] underline">
                            Rastrear
                          </a>
                        </>
                      )}
                    </p>
                  </div>
                )}
                {sel.stripe_payment_intent_id && (
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">Stripe</p>
                    <p className="font-mono text-xs break-all">{sel.stripe_payment_intent_id}</p>
                  </div>
                )}
              </div>

              <EnviaShipment
                order={sel}
                onChanged={() => {
                  openDetail(sel.id);
                  load();
                  refreshPanelBadges();
                }}
              />

              <div>
                <h4 className="mb-2 font-semibold">Productos ({sel.items?.length || 0})</h4>
                <div className="space-y-2">
                  {sel.items?.map((item) => (
                    <div key={item.id} className="flex gap-3 border-b border-border pb-2 last:border-0">
                      <div className="h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg bg-muted">
                        {item.product_image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.product_image} alt={item.product_name} className="h-full w-full object-cover" />
                        ) : null}
                      </div>
                      <div className="flex-1">
                        <p className="font-medium">{item.product_name}</p>
                        {item.size && <p className="text-xs text-muted-foreground">Talla / clave: {item.size}</p>}
                        <p className="text-muted-foreground">
                          {item.quantity} × {money(item.unit_price)} = <strong>{money(item.subtotal)}</strong>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1 border-t border-border pt-3">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>{money(sel.subtotal)}</span>
                </div>
                {sel.shipping_cost > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      {sel.shipping_method === "express" ? "Envío exprés" : "Envío"}
                    </span>
                    <span>{money(sel.shipping_cost)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
                  <span>{t("total")}</span>
                  <span>{money(sel.total)} MXN</span>
                </div>
              </div>

              {sel.customer_notes && (
                <div>
                  <h4 className="mb-1 font-semibold">Notas del cliente</h4>
                  <p className="text-muted-foreground">{sel.customer_notes}</p>
                </div>
              )}
              {sel.admin_notes && (
                <div>
                  <h4 className="mb-1 font-semibold">Notas del admin</h4>
                  <p className="text-muted-foreground">{sel.admin_notes}</p>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!orderToDelete}
        onOpenChange={(open) => {
          if (!open && !isDeleting) {
            setOrderToDelete(null);
            setDeleteConfirmText("");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteDescription", { number: orderToDelete?.order_number ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteNeedsTyping && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-red-700" role="alert">
                {t("deletePaidWarning")}
              </p>
              <label className="sr-only" htmlFor="del-confirm">
                {t("deleteConfirmPlaceholder", { number: orderToDelete?.order_number ?? "" })}
              </label>
              <input
                id="del-confirm"
                className="h-9 w-full rounded-md border border-input px-3 text-sm"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={t("deleteConfirmPlaceholder", { number: orderToDelete?.order_number ?? "" })}
                autoComplete="off"
              />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>{t("deleteCancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={!canConfirmDelete || isDeleting}
              onClick={(e) => {
                e.preventDefault();
                handleDelete();
              }}
              className="bg-red-700 text-white hover:bg-red-800"
            >
              {isDeleting ? t("deleting") : t("deleteConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
