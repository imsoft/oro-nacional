"use client";

// Resumen del panel (Panel.dc.html): indicadores, paridad del oro, pedidos por
// atender, existencias bajas y pendientes para abrir la tienda. Todo con datos
// reales: pedidos y ajustes con la sesión del admin (RLS), catálogo y
// prospectos por /api/admin/* (rol verificado en el servidor).
import { useEffect, useState } from "react";
import { Link } from "@/i18n/routing";
import { supabase } from "@/lib/supabase/client";
import { getAllOrders } from "@/lib/supabase/orders";
import { STORE_SETTINGS_062_COLUMNS, getStoreSettings, type StoreSettings } from "@/lib/supabase/settings";
import { STORE_SETTINGS_066_MARKER } from "@/lib/site-contact-settings";
import { adminFetch } from "@/lib/admin/client";
import type { AdminCatalogResponse, CatalogLead } from "@/lib/admin/types";
import type { OrderListItem } from "@/types/order";
import { Icon, PanelLoading, Pill, money, type PillTone } from "@/components/admin/panel/ui";
import { needsAttention, orderStatusTone } from "@/components/admin/panel/order-labels";
import { stockState } from "@/components/admin/panel/stock";

interface Summary {
  orders: OrderListItem[];
  catalog: AdminCatalogResponse | null;
  leads: CatalogLead[] | null;
  gold: number | null;
  settings: StoreSettings | null;
}

const KPI_ICONS = {
  pedidos: "M3 4h2l2.4 11h10.2L20 8H6.2",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  productos: "M3 8l9-5 9 5-9 5-9-5zM3 8v8l9 5 9-5V8",
  clientes: "M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z",
  ventas: "M12 3v18M16 7.5c0-1.7-1.8-3-4-3s-4 1.1-4 2.8 1.8 2.4 4 3 4 1.3 4 3-1.8 2.8-4 2.8-4-1.2-4-3",
};

export default function AdminDashboard() {
  const [data, setData] = useState<Summary | null>(null);

  useEffect(() => {
    // Cada fuente falla por separado: si una migración falta, el resto se ve
    Promise.all([
      getAllOrders(),
      adminFetch<AdminCatalogResponse>("/api/admin/catalog").catch(() => null),
      adminFetch<{ leads: CatalogLead[] }>("/api/admin/leads")
        .then((r) => r.leads)
        .catch(() => null),
      supabase
        .from("pricing_parameters")
        .select("gold_quotation")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle()
        .then(({ data: row }) => (row ? Number(row.gold_quotation) : null)),
      getStoreSettings(),
    ]).then(([orders, catalog, leads, gold, settings]) => setData({ orders, catalog, leads, gold, settings }));
  }, []);

  if (!data) return <PanelLoading text="Cargando resumen…" />;

  const { orders, catalog, leads, gold, settings } = data;
  const toAttend = orders.filter(needsAttention);
  const unpaidLinks = orders.filter(
    (o) =>
      (o.source === "payment_link" || o.payment_method === "Link de pago") &&
      o.payment_status !== "Pagado" &&
      o.status !== "Cancelado"
  );
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const soldThisMonth = orders
    .filter((o) => o.payment_status === "Pagado" && new Date(o.created_at) >= monthStart)
    .reduce((sum, o) => sum + Number(o.total || 0), 0);

  const models = catalog?.models ?? [];
  const active = models.filter((m) => m.status !== "oculto");
  const low = active
    .filter((m) => ["bajo", "agotado"].includes(stockState(m).key))
    .sort((a, b) => a.stock - b.stock);
  const newLeads = leads?.filter((l) => l.status === "nuevo").length ?? null;

  const kpis: { key: keyof typeof KPI_ICONS; v: string; t: string; href: string }[] = [
    { key: "pedidos", v: String(toAttend.length), t: "Pedidos por atender", href: "/admin/pedidos" },
    { key: "link", v: String(unpaidLinks.length), t: "Links sin pagar", href: "/admin/enlaces-pago" },
    {
      key: "productos",
      v: catalog ? `${active.length} / ${models.length}` : "—",
      t: "Modelos activos",
      href: "/admin/catalogo",
    },
    { key: "clientes", v: newLeads == null ? "—" : String(newLeads), t: "Prospectos nuevos", href: "/admin/prospectos" },
    { key: "ventas", v: money(soldThisMonth), t: "Cobrado este mes", href: "/admin/pedidos" },
  ];

  // Pendientes para abrir la tienda, según lo capturado
  const has062 = !!settings && STORE_SETTINGS_062_COLUMNS.every((c) => c in settings);
  const has066 = !!settings && STORE_SETTINGS_066_MARKER in settings;
  const filled = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  const proxNoPhoto = models.filter((m) => m.status === "proximo" && !m.photo_path).length;
  const checks: { t: string; state: "ok" | "pend" | "later" | "mig" | "mig066"; note?: string }[] = [
    {
      t: "Datos bancarios para transferencia",
      state: !has062 ? "mig" : filled(settings?.bank_clabe) && filled(settings?.bank_name) ? "ok" : "pend",
    },
    {
      t: "Razón social, RFC y domicilio fiscal",
      state: !has062
        ? "mig"
        : filled(settings?.legal_name) && filled(settings?.legal_rfc) && filled(settings?.legal_address)
          ? "ok"
          : "pend",
    },
    {
      t: "Costos de envío",
      state: settings?.standard_shipping_cost != null || settings?.free_shipping_from != null ? "ok" : "pend",
    },
    {
      t: "Fotos de los modelos próximos",
      state: !catalog ? "pend" : proxNoPhoto === 0 ? "ok" : "pend",
      note: proxNoPhoto > 0 ? `${proxNoPhoto} sin foto` : undefined,
    },
    { t: "Existencias y mínimos del inventario", state: models.some((m) => m.stock_min > 0) ? "ok" : "pend" },
    {
      t: "Descuento por efectivo en mostrador",
      state: !has066 ? "mig066" : settings?.cash_discount_percent != null && settings.cash_discount_percent !== "" ? "ok" : "pend",
    },
    { t: "Cotización en vivo con Envia (Configuración)", state: "later" },
    { t: "Factura (CFDI)", state: "later" },
  ];
  const checkPill: Record<string, [PillTone, string]> = {
    ok: ["ok", "Listo"],
    pend: ["warn", "Pendiente"],
    later: ["mute", "Después"],
    mig: ["bad", "Falta migración 062"],
    mig066: ["bad", "Falta migración 066"],
  };

  return (
    <div className="pn-stack" style={{ gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
        {kpis.map((k) => (
          <Link key={k.key} href={k.href} className={`card kp c-${k.key === "ventas" ? "precios" : k.key}`}>
            <span className="ic">
              <Icon d={KPI_ICONS[k.key]} size={20} />
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="kp-v">{k.v}</div>
              <div className="kp-t">{k.t}</div>
            </div>
          </Link>
        ))}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "stretch" }}>
        <div className="card c-precios" style={{ flex: "1 1 280px", background: "linear-gradient(135deg,#fff 40%,#E8EEE8)" }}>
          <div className="pn-bar">
            <h2>Paridad del oro</h2>
            <Pill tone="ok">En la tienda</Pill>
          </div>
          <div
            className="gt"
            style={{ fontSize: 34, fontWeight: 800, letterSpacing: "-.03em", lineHeight: 1.1, margin: "8px 0 10px" }}
          >
            {gold ? money(gold) : "—"}
            <span style={{ fontSize: 13, fontWeight: 600, color: "#6F675E", WebkitTextFillColor: "#6F675E" }}> / g</span>
          </div>
          <Link href="/admin/calculadora-precios/broquel" className="btn btn-pri btn-sm">
            Actualizar paridad
          </Link>
        </div>

        <div className="card c-pedidos" style={{ flex: "2 1 360px" }}>
          <div className="pn-bar" style={{ marginBottom: 6 }}>
            <h2>Pedidos por atender</h2>
            <Link href="/admin/pedidos" className="btn btn-line btn-sm">
              Ver todos
            </Link>
          </div>
          {toAttend.length === 0 ? (
            <p className="sub" style={{ margin: "8px 0 0" }}>
              No hay pedidos pagados por enviar ni transferencias por confirmar.
            </p>
          ) : (
            toAttend.slice(0, 5).map((o) => (
              <div key={o.id} className="pn-li">
                <div style={{ minWidth: 0 }}>
                  <strong>{o.order_number}</strong> <span className="pn-muted">· {o.customer_name}</span>
                </div>
                <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <span className="num" style={{ fontWeight: 700, fontSize: 13 }}>
                    {money(o.total)}
                  </span>
                  <Pill tone={orderStatusTone(o.status)}>{o.status}</Pill>
                </span>
              </div>
            ))
          )}
        </div>

        <div className="card c-productos" style={{ flex: "1 1 260px" }}>
          <div className="pn-bar" style={{ marginBottom: 6 }}>
            <h2>Existencias bajas</h2>
            <Link href="/admin/catalogo" className="btn btn-line btn-sm">
              Ver
            </Link>
          </div>
          {!catalog ? (
            <p className="sub" style={{ margin: "8px 0 0" }}>
              No se pudo leer el catálogo.
            </p>
          ) : low.length === 0 ? (
            <p className="sub" style={{ margin: "8px 0 0" }}>
              Ningún modelo activo está por debajo de su mínimo.
            </p>
          ) : (
            low.slice(0, 5).map((m) => (
              <div key={m.code} className="pn-li">
                <span>
                  <strong>{m.code}</strong> <span className="pn-muted">{m.name_es}</span>
                </span>
                <Pill tone={m.stock === 0 ? "bad" : "warn"}>{m.stock} pares</Pill>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="card c-config">
        <h2>Pendientes para abrir la tienda</h2>
        <div
          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: "0 28px", marginTop: 6 }}
        >
          {checks.map((c) => (
            <div key={c.t} className="pn-li">
              <span>
                {c.t}
                {c.note && <span className="pn-muted"> · {c.note}</span>}
              </span>
              <Pill tone={checkPill[c.state][0]}>{checkPill[c.state][1]}</Pill>
            </div>
          ))}
        </div>
        <p className="pn-note" style={{ marginTop: 8 }}>
          Los datos bancarios, legales y de envío se capturan en{" "}
          <Link href="/admin/configuracion" style={{ fontWeight: 700, color: "#7A6232" }}>
            Configuración
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
