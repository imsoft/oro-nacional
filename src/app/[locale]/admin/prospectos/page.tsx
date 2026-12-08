"use client";

// Prospectos «Avísame»: personas que dejaron nombre y WhatsApp en «Próximos
// modelos» del catálogo (tabla catalog_leads, migración 061). Equivale a la
// sección Clientes de Panel.dc.html. Lectura y cambios por /api/admin/leads.
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { adminFetch, errorText } from "@/lib/admin/client";
import { getWhatsAppHref } from "@/lib/whatsapp";
import type { CatalogLead, LeadStatus } from "@/lib/admin/types";
import { PanelError, PanelLoading, Pill, refreshPanelBadges, shortDate, type PillTone } from "@/components/admin/panel/ui";
import { ConfirmDialog } from "@/components/admin/panel/kit";

const STATUS: Record<LeadStatus, { label: string; tone: PillTone; desc: string; color: string; bg: string }> = {
  nuevo: { label: "Nuevos", tone: "org", desc: "Aún sin contactar", color: "#7E6637", bg: "#F1EBDB" },
  contactado: { label: "Contactados", tone: "ok", desc: "Ya se les escribió", color: "#3F5A48", bg: "#E8EEE8" },
  descartado: { label: "Descartados", tone: "mute", desc: "No interesados o duplicados", color: "#5E564B", bg: "#EFEDE8" },
};
const STATUS_ONE: Record<LeadStatus, string> = { nuevo: "Nuevo", contactado: "Contactado", descartado: "Descartado" };

type Filter = "todos" | LeadStatus;

const formatPhone = (digits: string) =>
  digits.length === 10 ? `${digits.slice(0, 2)} ${digits.slice(2, 6)} ${digits.slice(6)}` : `+${digits}`;

const waMessage = (lead: CatalogLead) =>
  lead.locale === "en"
    ? `Hi ${lead.name}, this is Oro Nacional. You asked us to let you know when the new stud earring models arrive.`
    : `Hola ${lead.name}, te escribimos de Oro Nacional. Nos pediste avisarte cuando llegaran los modelos nuevos de broqueles.`;

/** CSV con BOM para que Excel respete los acentos. */
function downloadCsv(leads: CatalogLead[]) {
  const head = ["Nombre", "WhatsApp", "Estado", "Veces que lo pidió", "Idioma", "Notas", "Primera vez", "Última vez"];
  const esc = (v: string | number | null) => {
    const s = v == null ? "" : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = leads.map((l) =>
    [
      l.name,
      l.phone,
      STATUS_ONE[l.status] ?? l.status,
      l.requests,
      l.locale,
      l.notes,
      new Date(l.created_at).toLocaleString("es-MX"),
      new Date(l.updated_at).toLocaleString("es-MX"),
    ]
      .map(esc)
      .join(",")
  );
  const blob = new Blob(["﻿" + [head.join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `prospectos-avisame-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ProspectosAdmin() {
  const [leads, setLeads] = useState<CatalogLead[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("todos");
  const [query, setQuery] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CatalogLead | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(() => {
    adminFetch<{ leads: CatalogLead[] }>("/api/admin/leads")
      .then((res) => {
        setError(null);
        setLeads(res.leads);
        setNotes(Object.fromEntries(res.leads.map((l) => [l.id, l.notes ?? ""])));
      })
      .catch((e) => setError(errorText(e)));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, "");
    return (leads ?? []).filter(
      (l) =>
        (filter === "todos" || l.status === filter) &&
        (!q ||
          l.name.toLowerCase().includes(q) ||
          (l.notes ?? "").toLowerCase().includes(q) ||
          (qDigits.length > 0 && l.phone.includes(qDigits)))
    );
  }, [leads, filter, query]);

  const save = async (lead: CatalogLead, patch: { status?: LeadStatus; notes?: string }) => {
    setSaving(lead.id);
    try {
      const res = await adminFetch<{ lead: CatalogLead }>("/api/admin/leads", {
        method: "PATCH",
        body: JSON.stringify({ id: lead.id, ...patch }),
      });
      setLeads((prev) => (prev ?? []).map((l) => (l.id === lead.id ? res.lead : l)));
      if (patch.status) {
        toast.success(`${lead.name}: ${STATUS_ONE[patch.status].toLowerCase()}`);
        refreshPanelBadges();
      } else {
        toast.success("Notas guardadas");
      }
    } catch (e) {
      toast.error("No se pudo guardar", { description: errorText(e) });
    } finally {
      setSaving(null);
    }
  };

  const remove = async (lead: CatalogLead) => {
    setDeleting(true);
    try {
      await adminFetch<{ success: boolean }>("/api/admin/leads", {
        method: "DELETE",
        body: JSON.stringify({ id: lead.id }),
      });
      setLeads((prev) => (prev ?? []).filter((l) => l.id !== lead.id));
      setPendingDelete(null);
      toast.success(`Prospecto ${lead.name} borrado`);
      refreshPanelBadges();
    } catch (e) {
      toast.error("No se pudo borrar", { description: errorText(e) });
    } finally {
      setDeleting(false);
    }
  };

  if (error) return <PanelError message={error} onRetry={load} />;
  if (!leads) return <PanelLoading text="Cargando prospectos…" />;

  const count = (f: Filter) => (f === "todos" ? leads.length : leads.filter((l) => l.status === f).length);
  const tiles: { key: Filter; label: string; desc: string; color: string; bg: string }[] = [
    { key: "todos", label: "Todos", desc: "Desde «Próximos modelos»", color: "#1B1515", bg: "#EFEDE8" },
    ...(Object.keys(STATUS) as LeadStatus[]).map((k) => ({
      key: k as Filter,
      label: STATUS[k].label,
      desc: STATUS[k].desc,
      color: STATUS[k].color,
      bg: STATUS[k].bg,
    })),
  ];

  return (
    <div className="c-clientes pn-stack">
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
          placeholder="Buscar nombre, teléfono o nota"
          aria-label="Buscar prospecto"
          style={{ maxWidth: 360 }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="pn-muted" style={{ fontSize: 12.5 }}>
            {visible.length} {visible.length === 1 ? "registro" : "registros"}
          </span>
          <button
            type="button"
            className="btn btn-line btn-sm"
            onClick={() => downloadCsv(visible)}
            disabled={visible.length === 0}
          >
            Exportar a Excel (CSV)
          </button>
        </div>
      </div>

      <div className="card pn-scroll" tabIndex={0} role="region" aria-label="Tabla de prospectos">
        <div style={{ minWidth: 1010 }}>
          <div className="row h" style={{ gridTemplateColumns: "minmax(140px,1fr) 150px 70px 130px minmax(180px,1.3fr) 96px 190px" }}>
            <span>Nombre</span>
            <span>WhatsApp</span>
            <span className="num">Veces</span>
            <span>Estado</span>
            <span>Notas</span>
            <span>Fecha</span>
            <span />
          </div>
          {visible.length === 0 ? (
            <div className="pn-empty">
              {leads.length === 0
                ? "Aún no hay prospectos. Aparecen aquí cuando alguien usa «Avísame» en Próximos modelos."
                : "Ningún prospecto coincide con la búsqueda."}
            </div>
          ) : (
            visible.map((lead) => {
              const href = getWhatsAppHref(lead.phone, waMessage(lead));
              const changed = (notes[lead.id] ?? "") !== (lead.notes ?? "");
              return (
                <div
                  key={lead.id}
                  className="row"
                  style={{ gridTemplateColumns: "minmax(140px,1fr) 150px 70px 130px minmax(180px,1.3fr) 96px 190px" }}
                >
                  <span style={{ minWidth: 0 }}>
                    <strong>{lead.name}</strong>
                    {lead.locale === "en" && (
                      <span className="pn-muted" style={{ fontSize: 11.5 }}>
                        {" "}
                        · inglés
                      </span>
                    )}
                  </span>
                  <span style={{ fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}>{formatPhone(lead.phone)}</span>
                  <span className="num">{lead.requests}</span>
                  <select
                    className="in"
                    value={lead.status}
                    aria-label={`Estado de ${lead.name}`}
                    disabled={saving === lead.id}
                    onChange={(e) => save(lead, { status: e.target.value as LeadStatus })}
                    style={{ minHeight: 30, fontSize: 12.5 }}
                  >
                    {(Object.keys(STATUS_ONE) as LeadStatus[]).map((s) => (
                      <option key={s} value={s}>
                        {STATUS_ONE[s]}
                      </option>
                    ))}
                  </select>
                  <span style={{ display: "flex", gap: 6, alignItems: "center", minWidth: 0 }}>
                    <input
                      className="in"
                      type="text"
                      value={notes[lead.id] ?? ""}
                      maxLength={1000}
                      placeholder="Agregar nota"
                      aria-label={`Notas de ${lead.name}`}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [lead.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && changed) save(lead, { notes: notes[lead.id] ?? "" });
                      }}
                      style={{ minHeight: 30, fontSize: 12.5 }}
                    />
                    {changed && (
                      <button
                        type="button"
                        className="btn btn-pri btn-sm"
                        disabled={saving === lead.id}
                        onClick={() => save(lead, { notes: notes[lead.id] ?? "" })}
                      >
                        Guardar
                      </button>
                    )}
                  </span>
                  <span style={{ fontSize: 12.5 }} className="pn-muted" title={new Date(lead.created_at).toLocaleString("es-MX")}>
                    {shortDate(lead.updated_at)}
                  </span>
                  <span style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                    {href && (
                      <a
                        className="btn btn-wa btn-sm"
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          if (lead.status === "nuevo") save(lead, { status: "contactado" });
                        }}
                      >
                        WhatsApp
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn btn-red btn-sm"
                      aria-label={`Borrar prospecto ${lead.name}`}
                      disabled={saving === lead.id || deleting}
                      onClick={() => setPendingDelete(lead)}
                    >
                      Borrar
                    </button>
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
      <p className="pn-note">
        No son cuentas de usuario: solo el nombre y el WhatsApp que cada persona dejó en «Avísame». Si alguien lo pide
        otra vez con el mismo número, se suma a «Veces». Al abrir WhatsApp de un prospecto nuevo se marca como
        contactado. <Pill tone="org">Nuevo</Pill> cuenta en el menú.
      </p>

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && !deleting && setPendingDelete(null)}
        title="Borrar prospecto"
        confirmLabel="Borrar prospecto"
        busy={deleting}
        busyLabel="Borrando…"
        onConfirm={() => pendingDelete && remove(pendingDelete)}
      >
        {pendingDelete && (
          <p>
            Se borrará a <strong>{pendingDelete.name}</strong> ({formatPhone(pendingDelete.phone)}) de la lista de
            «Avísame». Esta acción no se puede deshacer.
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
