"use client";

// Clientes (Panel.dc.html): los datos que cada persona dejó en un formulario,
// con su propósito según dónde los dejó (Próximos modelos, después de comprar
// o Contacto). Búsqueda, filtro por propósito y exportación a Excel. Se lee
// por /api/admin/clients (rol verificado en el servidor). El seguimiento de
// «Avísame» (estado y notas) sigue en la pestaña Avísame (/admin/prospectos).
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { adminFetch, errorText } from "@/lib/admin/client";
import type { AdminClient, AdminClientsResponse, ClientPurpose } from "@/lib/admin/clients";
import { PanelError, PanelLoading, Pill, shortDate, type PillTone } from "@/components/admin/panel/ui";

const PURPOSE: Record<ClientPurpose, { label: string; desc: string; tone: PillTone; color: string; bg: string }> = {
  nuevos: { label: "Modelos nuevos", desc: "Dejaron sus datos en Próximos modelos", tone: "org", color: "#7E6637", bg: "#F1EBDB" },
  pedido: { label: "Pedido realizado", desc: "Dejaron sus datos al comprar", tone: "info", color: "#1B1515", bg: "#EFE9DA" },
  pregunta: { label: "Resolver preguntas", desc: "Escribieron desde Contacto", tone: "teal", color: "#5A4A33", bg: "#E4DDD0" },
};

type Filter = "todos" | ClientPurpose;

const formatPhone = (raw: string | null) => {
  if (!raw) return "—";
  const d = raw.replace(/\D/g, "");
  const n = d.length === 12 && d.startsWith("52") ? d.slice(2) : d.length === 13 && d.startsWith("521") ? d.slice(3) : d;
  return n.length === 10 ? `${n.slice(0, 2)} ${n.slice(2, 6)} ${n.slice(6)}` : raw;
};

/** Excel (.xlsx) con exceljs, cargado solo al exportar. */
async function downloadXlsx(rows: AdminClient[]) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Clientes");
  ws.columns = [
    { header: "Nombre", key: "name", width: 28 },
    { header: "Correo", key: "email", width: 32 },
    { header: "Teléfono", key: "phone", width: 16 },
    { header: "Ciudad", key: "city", width: 18 },
    { header: "Propósito", key: "purpose", width: 20 },
    { header: "Fecha", key: "date", width: 20 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const c of rows) {
    ws.addRow({
      name: c.name,
      email: c.email ?? "",
      phone: formatPhone(c.phone) === "—" ? "" : formatPhone(c.phone),
      city: c.city ?? "",
      purpose: PURPOSE[c.purpose].label,
      date: new Date(c.date).toLocaleString("es-MX"),
    });
  }
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `clientes-oro-nacional-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ClientesAdmin() {
  const [data, setData] = useState<AdminClientsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("todos");
  const [query, setQuery] = useState("");
  const [exporting, setExporting] = useState(false);

  const load = useCallback(() => {
    adminFetch<AdminClientsResponse>("/api/admin/clients")
      .then((res) => {
        setError(null);
        setData(res);
      })
      .catch((e) => setError(errorText(e)));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.clients ?? []).filter(
      (c) =>
        (filter === "todos" || c.purpose === filter) &&
        (!q || [c.name, c.email, c.phone, c.city].some((v) => (v ?? "").toLowerCase().includes(q)))
    );
  }, [data, filter, query]);

  if (error) return <PanelError message={error} onRetry={load} />;
  if (!data) return <PanelLoading text="Cargando clientes…" />;

  const count = (k: Filter) => (k === "todos" ? data.clients.length : data.clients.filter((c) => c.purpose === k).length);
  const tiles: { key: Filter; label: string; desc: string; color: string; bg: string }[] = [
    { key: "todos", label: "Todos", desc: "Todos los propósitos", color: "#1B1515", bg: "#EFEDE8" },
    ...(Object.keys(PURPOSE) as ClientPurpose[]).map((k) => ({ key: k as Filter, ...PURPOSE[k] })),
  ];

  const exportRows = async () => {
    setExporting(true);
    try {
      await downloadXlsx(visible);
    } catch (e) {
      toast.error("No se pudo generar el Excel", { description: errorText(e) });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="c-clientes pn-stack">
      {data.missing.includes("nuevos") && (
        <div className="pn-alert" role="status">
          <strong>Falta correr la migración 061.</strong>
          <span>Los prospectos de «Próximos modelos» aparecen aquí cuando se corra en el SQL Editor de Supabase.</span>
        </div>
      )}
      <div className="pn-tiles">
        {tiles.map((t) => (
          <button
            key={t.key}
            type="button"
            className="pn-ctile"
            aria-pressed={filter === t.key}
            onClick={() => setFilter(t.key)}
            style={{ ["--tc" as string]: t.color, background: filter === t.key ? t.color : t.bg }}
          >
            <b>{count(t.key)}</b>
            <span>{t.label}</span>
            <small>{t.desc}</small>
          </button>
        ))}
      </div>

      <div className="pn-bar">
        <input
          className="in"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar nombre, correo, teléfono o ciudad"
          aria-label="Buscar cliente"
          style={{ maxWidth: 360 }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="pn-muted" style={{ fontSize: 12.5 }}>
            {visible.length} {visible.length === 1 ? "registro" : "registros"}
          </span>
          <button
            type="button"
            className="btn btn-line btn-sm"
            onClick={exportRows}
            disabled={visible.length === 0 || exporting}
          >
            {exporting ? "Preparando…" : "Exportar a Excel"}
          </button>
        </div>
      </div>

      <div className="card pn-tablewrap">
        <table className="pn-table pn-cards">
          <caption className="sr-only">Clientes</caption>
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Correo</th>
              <th>Teléfono</th>
              <th>Ciudad</th>
              <th>Propósito</th>
              <th>Fecha</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={6} className="pn-empty">
                  {data.clients.length === 0
                    ? "Aún no hay datos. Aparecen aquí cuando alguien deja sus datos en Próximos modelos, compra o escribe desde Contacto."
                    : "Ningún cliente coincide con la búsqueda."}
                </td>
              </tr>
            ) : (
              visible.map((c) => (
                <tr key={c.id}>
                  <td className="pn-cardtitle">
                    <strong>{c.name}</strong>
                  </td>
                  <td data-label="Correo" style={{ fontSize: 12.5, wordBreak: "break-all" }}>
                    {c.email ?? "—"}
                  </td>
                  <td data-label="Teléfono" style={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
                    {formatPhone(c.phone)}
                  </td>
                  <td data-label="Ciudad" style={{ fontSize: 12.5 }}>
                    {c.city ?? "—"}
                  </td>
                  <td data-label="Propósito">
                    <Pill tone={PURPOSE[c.purpose].tone}>{PURPOSE[c.purpose].label}</Pill>
                  </td>
                  <td data-label="Fecha" style={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
                    <span className="pn-muted">{shortDate(c.date)}</span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="pn-note">
        No son cuentas ni usuarios: solo datos que cada persona envía. El propósito se asigna solo según el formulario
        donde los dejó (Próximos modelos, al comprar o Contacto); una persona que compró varias veces aparece una vez,
        con su pedido más reciente. El seguimiento de «Avísame» (estado y notas) está en la pestaña Avísame.
      </p>
    </div>
  );
}
