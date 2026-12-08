"use client";

// Contenido → «Páginas y orden» (Panel.dc.html, s_paginas): orden y
// visibilidad de las secciones de cada página, más el acceso a «Editar en la
// página». Los cambios quedan en borrador hasta «Publicar cambios» (migración
// 063, /api/admin/site-content).
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { adminFetch, errorText } from "@/lib/admin/client";
import { enterEditMode } from "@/lib/site-content/client";
import { PAGE_SECTIONS, SITE_PAGES, type SitePage, type StoredSections } from "@/lib/site-content/sections";
import type { SiteContentState } from "@/lib/site-content/types";
import { PanelError, PanelLoading, Pill, Switch } from "@/components/admin/panel/ui";

const pendingLabel = (n: number) => `${n} ${n === 1 ? "cambio sin publicar" : "cambios sin publicar"}`;

export default function PaginasAdmin() {
  const [state, setState] = useState<SiteContentState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pg, setPg] = useState<SitePage>("home");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      adminFetch<SiteContentState>("/api/admin/site-content")
        .then((res) => {
          setState(res);
          setLoadError(null);
        })
        .catch((e) => setLoadError(errorText(e))),
    []
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (loadError) return <PanelError message={loadError} onRetry={() => void load()} />;
  if (!state) return <PanelLoading />;

  const row = state.sections.find((r) => r.page === pg);
  const current: StoredSections | null = row ? (row.draft ?? row.published) : null;
  const defs = PAGE_SECTIONS[pg];

  const save = async (next: StoredSections) => {
    setBusy(true);
    try {
      await adminFetch("/api/admin/site-content", {
        method: "PUT",
        body: JSON.stringify({ type: "sections", page: pg, order: next.order, hidden: next.hidden }),
      });
      await load();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const move = (i: number, d: -1 | 1) => {
    if (!current) return;
    const order = current.order.slice();
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    void save({ order, hidden: current.hidden });
  };

  const toggle = (id: string, visible: boolean) => {
    if (!current) return;
    const hidden = current.hidden.filter((h) => h !== id);
    if (!visible) hidden.push(id);
    void save({ order: current.order, hidden });
  };

  const runAction = async (action: "publish" | "discard") => {
    setBusy(true);
    try {
      await adminFetch("/api/admin/site-content", { method: "POST", body: JSON.stringify({ action }) });
      toast.success(action === "publish" ? "Publicado: ya se ve en el sitio" : "Cambios descartados");
      await load();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const openEditor = async () => {
    setBusy(true);
    try {
      await enterEditMode(defs.path);
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };

  const fixedCount = defs.sections.filter((s) => s.fixed).length;

  return (
    <div className="c-contenido">
      {!state.available && (
        <div className="pn-alert" role="alert" style={{ marginBottom: 14 }}>
          Para guardar cambios falta correr la migración <code>063_site_content.sql</code> en el SQL Editor de Supabase.
          Mientras tanto el sitio usa el orden y los textos originales.
        </div>
      )}
      <div className="pn-pgbar">
        <p>
          Cambia el orden y oculta secciones aquí, o edita los textos directo en la página. Nada se ve en el sitio
          hasta que publicas.
        </p>
        {state.pending > 0 && <Pill tone="warn">{pendingLabel(state.pending)}</Pill>}
        <button
          type="button"
          className="btn btn-line"
          disabled={busy || state.pending === 0}
          onClick={() => void runAction("discard")}
        >
          Descartar
        </button>
        <button
          type="button"
          className="btn btn-gold"
          disabled={busy || state.pending === 0}
          onClick={() => void runAction("publish")}
        >
          Publicar cambios
        </button>
      </div>

      <div className="pn-pages">
        <div className="pn-pglist" role="group" aria-label="Páginas">
          {SITE_PAGES.map((p) => (
            <button key={p} type="button" className="chipk" aria-pressed={pg === p} onClick={() => setPg(p)}>
              {PAGE_SECTIONS[p].label}
              {state.sections.find((r) => r.page === p)?.draft ? " •" : ""}
            </button>
          ))}
        </div>
        <div className="card pn-pgcard">
          <div className="pn-pghead">
            <h2>Orden de la página: {defs.label}</h2>
            <button type="button" className="btn btn-gold btn-sm" disabled={busy} onClick={() => void openEditor()}>
              ✎ Editar en la página
            </button>
          </div>
          <p className="sub">
            Sube o baja las secciones para cambiar el orden. Apaga la que no quieras mostrar.
            {row?.draft ? " Esta página tiene cambios sin publicar." : ""}
          </p>
          {current?.order.map((id, i) => {
            const def = defs.sections.find((s) => s.id === id);
            if (!def) return null;
            const visible = !current.hidden.includes(id);
            return (
              <div key={id} className="pn-secrow">
                <span className="pill p-teal">{i + 1}</span>
                <strong className={visible ? undefined : "off"}>{def.label}</strong>
                {def.fixed ? (
                  <small>Fija · siempre visible</small>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      aria-label={`Subir ${def.label}`}
                      disabled={busy || !state.available || i <= fixedCount}
                      onClick={() => move(i, -1)}
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      aria-label={`Bajar ${def.label}`}
                      disabled={busy || !state.available || i >= current.order.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      ▼
                    </button>
                    <Switch
                      checked={visible}
                      label={`Mostrar ${def.label}`}
                      disabled={busy || !state.available}
                      onChange={(next) => toggle(id, next)}
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
