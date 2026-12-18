"use client";

// Productos del panel (Panel.dc.html): catálogo de broqueles por modelo,
// inventario, fotos en oreja, PDFs del sitio y paquetes y cotización. Lee y escribe por /api/admin/catalog, que verifica el rol en el
// servidor y regenera /catalog y el inicio cuando cambia algo visible.
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Link } from "@/i18n/routing";
import { adminFetch, errorText } from "@/lib/admin/client";
import type { AdminCatalogModel, AdminCatalogResponse, CatalogModelPatch } from "@/lib/admin/types";
import type { BroquelStatus } from "@/lib/broquel-catalog/types";
import { PanelError, PanelLoading, Pill, Switch, money, refreshPanelBadges } from "@/components/admin/panel/ui";
import { CatalogEditor } from "@/components/admin/panel/catalog-editor";
import { ConfirmDialog } from "@/components/admin/panel/kit";
import { AddModelCard } from "@/components/admin/panel/add-model-card";
import { stockState } from "@/components/admin/panel/stock";
import { PdfTab } from "@/components/admin/panel/pdf-tab";
import { PackageEditor } from "@/components/admin/panel/package-editor";
import { EarPhotosTab } from "@/components/admin/panel/ear-photos-tab";
import { PdfUploadsTab } from "@/components/admin/panel/pdf-uploads-tab";

type Tab = "cat" | "inv" | "oreja" | "pdfs" | "pdf";
type Filter = "todos" | "disponible" | "temporada" | "proximo" | "oculto";

const FILTERS: [Filter, string][] = [
  ["todos", "Todos"],
  ["disponible", "En existencia"],
  ["temporada", "Temporada"],
  ["proximo", "Próximos"],
  ["oculto", "Ocultos"],
];

const STATUS_LABEL: Record<BroquelStatus, string> = {
  disponible: "Disponible",
  proximo: "Próximo",
  oculto: "Oculto",
};

const matches = (f: Filter, m: AdminCatalogModel) => {
  if (f === "todos") return true;
  if (f === "temporada") return m.status === "disponible" && !!m.season_label;
  if (f === "disponible") return m.status === "disponible" && !m.season_label;
  return m.status === f;
};

const TINT = ["#F1EBDB", "#EFE9DA", "#F4EFE3", "#EDE6D6", "#F2ECDD", "#EAE3D2"];

export default function CatalogoAdmin() {
  const [data, setData] = useState<AdminCatalogResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("cat");
  // Sube cuando el editor de paquetes cambia algo: la pestaña de PDF los vuelve a leer
  const [packagesVersion, setPackagesVersion] = useState(0);
  const [filter, setFilter] = useState<Filter>("todos");
  const [family, setFamily] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AdminCatalogModel | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // «Desactivar solo los modelos que se agoten» (migración 064)
  const [rules, setRules] = useState<{ has064: boolean; autoHideSoldOut: boolean } | null>(null);
  const [savingRule, setSavingRule] = useState(false);

  const load = useCallback(() => {
    adminFetch<AdminCatalogResponse>("/api/admin/catalog")
      .then((res) => {
        setError(null);
        setData(res);
      })
      .catch((e) => setError(errorText(e)));
    adminFetch<{ has064: boolean; autoHideSoldOut: boolean }>("/api/admin/store-rules")
      .then(setRules)
      .catch(() => setRules({ has064: false, autoHideSoldOut: false }));
  }, []);

  const toggleAutoHide = useCallback(
    async (next: boolean) => {
      setSavingRule(true);
      try {
        const res = await adminFetch<{ has064: boolean; autoHideSoldOut: boolean; hidden: string[] }>(
          "/api/admin/store-rules",
          { method: "POST", body: JSON.stringify({ autoHideSoldOut: next }) }
        );
        setRules({ has064: res.has064, autoHideSoldOut: res.autoHideSoldOut });
        if (res.hidden.length > 0) {
          toast.success(`Se ocultaron ${res.hidden.length} modelos agotados`, { description: res.hidden.join(", ") });
          load();
          refreshPanelBadges();
        } else {
          toast.success(
            next ? "Los modelos que se agoten se ocultarán solos" : "Los modelos agotados ya no se ocultan solos"
          );
        }
      } catch (e) {
        toast.error("No se pudo cambiar la opción", { description: errorText(e) });
      } finally {
        setSavingRule(false);
      }
    },
    [load]
  );

  useEffect(() => {
    load();
  }, [load]);

  const familyName = useMemo(
    () => new Map((data?.families ?? []).map((f) => [f.key, f.name_es])),
    [data]
  );

  /** Guarda cambios de un modelo y actualiza la fila con lo que devuelve el servidor. */
  const patchModel = useCallback(
    async (code: string, patch: CatalogModelPatch, okMessage?: string) => {
      setBusy(code);
      try {
        const res = await adminFetch<{ model: AdminCatalogModel }>(`/api/admin/catalog/${encodeURIComponent(code)}`, {
          method: "PATCH",
          body: JSON.stringify(patch),
        });
        setData((prev) =>
          prev
            ? {
                ...prev,
                models: prev.models.map((m) =>
                  m.code === code ? { ...res.model, price_per_pair: m.price_per_pair } : m
                ),
              }
            : prev
        );
        if (okMessage) toast.success(okMessage);
        if ("stock" in patch || "stock_min" in patch || "status" in patch) refreshPanelBadges();
        return true;
      } catch (e) {
        toast.error(`${code}: no se pudo guardar`, { description: errorText(e) });
        return false;
      } finally {
        setBusy(null);
      }
    },
    []
  );

  const replaceModel = useCallback((code: string, changes: Partial<AdminCatalogModel>) => {
    setData((prev) =>
      prev ? { ...prev, models: prev.models.map((m) => (m.code === code ? { ...m, ...changes } : m)) } : prev
    );
  }, []);

  const askDelete = (m: AdminCatalogModel) => {
    setDeleteError(null);
    setPendingDelete(m);
  };

  /** Borra el modelo; si está en pedidos o paquetes, el servidor responde 409 con qué hacer. */
  const deleteModel = async (m: AdminCatalogModel) => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await adminFetch<{ success: boolean }>(`/api/admin/catalog/${encodeURIComponent(m.code)}`, { method: "DELETE" });
      setPendingDelete(null);
      setEditing((cur) => (cur === m.code ? null : cur));
      toast.success(`${m.code} borrado del catálogo`);
      refreshPanelBadges();
      load();
    } catch (e) {
      setDeleteError(errorText(e));
    } finally {
      setDeleting(false);
    }
  };

  if (error) return <PanelError message={error} onRetry={load} />;
  if (!data) return <PanelLoading text="Cargando catálogo…" />;

  const models = data.models;
  const q = query.trim().toLowerCase();
  const visible = models.filter(
    (m) =>
      matches(filter, m) &&
      (!family || m.family_key === family) &&
      (!q || m.code.toLowerCase().includes(q) || m.name_es.toLowerCase().includes(q) || (m.name_en ?? "").toLowerCase().includes(q))
  );
  const editModel = editing ? models.find((m) => m.code === editing) ?? null : null;
  const setStatus = (m: AdminCatalogModel, status: BroquelStatus) =>
    patchModel(
      m.code,
      { status },
      status === "oculto"
        ? `${m.code} oculto: ya no aparece en el catálogo`
        : `${m.code}: ahora es ${STATUS_LABEL[status].toLowerCase()}. Catálogo actualizado`
    );

  const familyOptions = data.families.map((f) => (
    <option key={f.key} value={f.key}>
      {f.name_es}
    </option>
  ));

  // ---------- Inventario ----------
  const active = models.filter((m) => m.status !== "oculto");
  const nLow = active.filter((m) => stockState(m).key === "bajo").length;
  const nOut = active.filter((m) => stockState(m).key === "agotado").length;

  return (
    <div className="c-productos">
      <div className="tabs" role="tablist" aria-label="Productos">
        {(
          [
            ["cat", "Catálogo"],
            ["inv", "Inventario"],
            ["oreja", "Fotos en oreja"],
            ["pdfs", "PDFs del sitio"],
            ["pdf", "Paquetes y cotización"],
          ] as [Tab, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={`tb${tab === k ? " on" : ""}`}
            onClick={() => setTab(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "cat" && (
        <div className="pn-stack">
          <div className="pn-bar">
            <div className="pn-chips">
              {FILTERS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className="chipk"
                  aria-pressed={filter === k}
                  onClick={() => setFilter(k)}
                >
                  {label} · {models.filter((m) => matches(k, m)).length}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {/* Como «⬆ Importar Excel» del diseño: el Excel de costos de Precios da de alta
                  modelos nuevos y actualiza los existentes (con revisión antes de guardar) */}
              <Link href="/admin/calculadora-precios/broquel#costos-excel" className="btn btn-line">
                ⬆ Importar Excel
              </Link>
              <button
                type="button"
                className="btn btn-pri"
                onClick={() => setAdding((v) => !v)}
                aria-expanded={adding}
              >
                + Agregar modelo
              </button>
            </div>
          </div>

          {adding && (
            <AddModelCard
              unlinked={data.unlinked}
              families={data.families}
              onCancel={() => setAdding(false)}
              onAdded={(code) => {
                setAdding(false);
                load();
                setEditing(code);
              }}
            />
          )}

          <div className="pn-bar">
            <input
              className="in"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar clave o nombre"
              aria-label="Buscar modelo"
              style={{ maxWidth: 300 }}
            />
            <select
              className="in"
              value={family}
              onChange={(e) => setFamily(e.target.value)}
              aria-label="Filtrar por familia"
              style={{ maxWidth: 260 }}
            >
              <option value="">Todas las familias</option>
              {familyOptions}
            </select>
          </div>

          {editModel && (
            <CatalogEditor
              key={editModel.code}
              model={editModel}
              families={data.families}
              allTags={Array.from(new Set(models.flatMap((m) => m.tags ?? []))).sort()}
              busy={busy === editModel.code}
              onSave={async (patch) => {
                const ok = await patchModel(editModel.code, patch, `${editModel.code} guardado. Catálogo actualizado`);
                if (ok) setEditing(null);
              }}
              onPhoto={(changes) => replaceModel(editModel.code, changes)}
              onClose={() => setEditing(null)}
              onDelete={() => askDelete(editModel)}
            />
          )}

          <ConfirmDialog
            open={pendingDelete !== null}
            onOpenChange={(open) => !open && !deleting && setPendingDelete(null)}
            title={pendingDelete ? `Borrar ${pendingDelete.code}` : "Borrar modelo"}
            confirmLabel="Borrar modelo"
            busy={deleting}
            busyLabel="Borrando…"
            onConfirm={() => pendingDelete && deleteModel(pendingDelete)}
          >
            {pendingDelete && (
              <>
                <p>
                  Se borrará <strong>{pendingDelete.code} · {pendingDelete.name_es}</strong> del catálogo, junto con
                  sus fotos. Sus costos se conservan en la calculadora y puedes volver a agregarlo después.
                </p>
                <p className="pn-muted" style={{ fontSize: 12.5, marginTop: 8 }}>
                  Solo se puede borrar si no aparece en ningún pedido ni paquete. Si ya se vendió, márcalo como
                  «Oculto» (descontinuado).
                </p>
                {deleteError && (
                  <div className="pn-alert bad" role="alert" style={{ marginTop: 10 }}>
                    {deleteError}
                  </div>
                )}
              </>
            )}
          </ConfirmDialog>

          <div className="card pn-scroll pn-sticky-end" tabIndex={0} role="region" aria-label="Tabla del catálogo">
            <div style={{ minWidth: 1000 }}>
              <div className="row h" style={{ gridTemplateColumns: COLS }}>
                <span />
                <span>Código</span>
                <span>Modelo</span>
                <span>Clasificación</span>
                <span>Familia</span>
                <span className="num">Existencia</span>
                <span className="num">Precio par</span>
                <span style={{ textAlign: "center" }}>Activo</span>
                <span />
              </div>
              {visible.length === 0 ? (
                <div className="pn-empty">Ningún modelo coincide con el filtro.</div>
              ) : (
                visible.map((m, i) => {
                  const st = stockState(m);
                  const on = m.status !== "oculto";
                  return (
                    <div
                      key={m.code}
                      className={`row${editing === m.code ? " sel" : ""}`}
                      style={{ gridTemplateColumns: COLS, paddingTop: 5, paddingBottom: 5 }}
                    >
                      <span className={`pn-tile${on ? "" : " off"}`} style={{ background: TINT[i % TINT.length] }}>
                        {m.photo_path ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={m.photo_path} alt="" loading="lazy" />
                        ) : (
                          m.code.slice(0, 3)
                        )}
                      </span>
                      <strong style={{ fontSize: 12.5 }}>{m.code}</strong>
                      <span style={{ fontSize: 13, minWidth: 0 }}>
                        {m.name_es}
                        {m.season_label && (
                          <span className="pn-muted" style={{ fontSize: 11.5 }}>
                            {" "}
                            · {m.season_label}
                          </span>
                        )}
                      </span>
                      <select
                        className="in"
                        value={m.status}
                        aria-label={`Clasificación de ${m.code}`}
                        disabled={busy === m.code}
                        onChange={(e) => setStatus(m, e.target.value as BroquelStatus)}
                        style={{ minHeight: 30, fontSize: 12.5 }}
                      >
                        <option value="disponible">{m.season_label ? "Temporada" : "En existencia"}</option>
                        <option value="proximo">Próximo</option>
                        <option value="oculto">Oculto</option>
                      </select>
                      <select
                        className="in"
                        value={m.family_key}
                        aria-label={`Familia de ${m.code}`}
                        disabled={busy === m.code}
                        onChange={(e) =>
                          patchModel(
                            m.code,
                            { family_key: e.target.value },
                            `${m.code}: familia ${familyName.get(e.target.value) ?? e.target.value}`
                          )
                        }
                        style={{ minHeight: 30, fontSize: 12.5 }}
                      >
                        {familyOptions}
                      </select>
                      <span className="num">
                        <Pill tone={st.tone}>{m.stock}</Pill>
                      </span>
                      <span className="num" style={{ fontWeight: 700, fontSize: 13 }}>
                        {m.status === "proximo" ? <span className="pn-muted">—</span> : money(m.price_per_pair)}
                      </span>
                      <span style={{ display: "flex", justifyContent: "center" }}>
                        <Switch
                          checked={on}
                          disabled={busy === m.code}
                          label={`Mostrar ${m.code} en el catálogo`}
                          onChange={(next) => setStatus(m, next ? "disponible" : "oculto")}
                        />
                      </span>
                      <span style={{ display: "flex", justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="btn btn-line btn-sm"
                          onClick={() => {
                            setEditing(m.code);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          Editar
                        </button>
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
          <p className="pn-note">
            Un modelo oculto desaparece del catálogo y del carrito, pero no se borra. Los próximos se ven sin precio
            en «Próximos modelos». El precio por par sale de la calculadora Broquel (sección Precios). Los cambios se
            ven en el sitio en cuanto se guardan.
          </p>
        </div>
      )}

      {tab === "pdf" && (
        <>
          <PackageEditor onChanged={() => setPackagesVersion((v) => v + 1)} />
          <PdfTab models={models} families={data.families} version={packagesVersion} />
        </>
      )}

      {tab === "oreja" && <EarPhotosTab models={models} families={data.families} onChanged={load} />}

      {tab === "pdfs" && <PdfUploadsTab version={packagesVersion} />}

      {tab === "inv" && (
        <div className="pn-stack">
          <div className="pn-tiles">
            <div className="pv" style={{ background: "#F1EBDB" }}>
              <b>{models.length}</b>
              <span>Modelos</span>
            </div>
            <div className="pv" style={{ background: "#E8EEE8" }}>
              <b>{active.length}</b>
              <span>Activos</span>
            </div>
            <div className="pv" style={{ background: "#F4EAC8" }}>
              <b>{nLow}</b>
              <span>Con existencia baja</span>
            </div>
            <div className="pv" style={{ background: "#F3E3E0" }}>
              <b>{nOut}</b>
              <span>Agotados</span>
            </div>
          </div>
          <div className="card pn-auto">
            <Switch
              checked={!!rules?.autoHideSoldOut}
              disabled={!rules?.has064 || savingRule}
              label="Desactivar al agotarse"
              onChange={toggleAutoHide}
            />
            <span style={{ fontWeight: 600 }}>Desactivar solo los modelos que se agoten</span>
            <span className="pn-muted" style={{ fontSize: 12 }}>
              y activarlos otra vez al recibir existencia
            </span>
            {rules && !rules.has064 && <Pill tone="warn">Falta correr la migración 064</Pill>}
          </div>
          <div className="card pn-scroll" tabIndex={0} role="region" aria-label="Tabla de inventario">
            <div style={{ minWidth: 680 }}>
              <div className="row h" style={{ gridTemplateColumns: INV_COLS }}>
                <span>Código</span>
                <span>Modelo</span>
                <span className="num">Existencia</span>
                <span className="num">Mínimo</span>
                <span>Estado</span>
                <span style={{ textAlign: "center" }}>Activo</span>
              </div>
              {models.map((m) => (
                <InventoryRow
                  key={`${m.code}-${m.stock}-${m.stock_min}`}
                  model={m}
                  busy={busy === m.code}
                  onSave={(patch) => patchModel(m.code, patch)}
                  onToggle={(next) => setStatus(m, next ? "disponible" : "oculto")}
                />
              ))}
            </div>
          </div>
          <p className="pn-note">
            Captura la existencia en pares y el mínimo para el aviso de resurtido. Con mínimo 0 el modelo no genera
            avisos. Existencia y mínimo no se muestran en el sitio. Cada pedido pagado descuenta sus pares; con la
            opción de arriba, el modelo que llega a 0 se oculta del catálogo y vuelve al capturar existencia.
          </p>
        </div>
      )}
    </div>
  );
}

const COLS = "48px 74px minmax(150px,1fr) 140px 170px 84px 92px 60px 70px";
const INV_COLS = "74px minmax(150px,1fr) 100px 100px 110px 64px";

function InventoryRow({
  model,
  busy,
  onSave,
  onToggle,
}: {
  model: AdminCatalogModel;
  busy: boolean;
  onSave: (patch: CatalogModelPatch) => Promise<boolean>;
  onToggle: (next: boolean) => void;
}) {
  const [stock, setStock] = useState(String(model.stock));
  const [min, setMin] = useState(String(model.stock_min));
  const st = stockState(model);

  const commit = (field: "stock" | "stock_min", raw: string, reset: (v: string) => void) => {
    const n = Math.max(0, Math.round(Number(raw.replace(/[^\d.]/g, ""))));
    if (!Number.isFinite(n)) {
      reset(String(model[field]));
      return;
    }
    if (n === model[field]) {
      reset(String(n));
      return;
    }
    onSave({ [field]: n }).then((ok) => {
      if (!ok) reset(String(model[field]));
    });
  };

  return (
    <div className="row" style={{ gridTemplateColumns: INV_COLS, paddingTop: 5, paddingBottom: 5 }}>
      <strong style={{ fontSize: 12.5 }}>{model.code}</strong>
      <span style={{ fontSize: 13 }}>{model.name_es}</span>
      <input
        className="in"
        type="text"
        inputMode="numeric"
        value={stock}
        disabled={busy}
        aria-label={`Existencia de ${model.code}`}
        onChange={(e) => setStock(e.target.value)}
        onBlur={() => commit("stock", stock, setStock)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        style={{ minHeight: 30, textAlign: "right" }}
      />
      <input
        className="in"
        type="text"
        inputMode="numeric"
        value={min}
        disabled={busy}
        aria-label={`Mínimo de ${model.code}`}
        onChange={(e) => setMin(e.target.value)}
        onBlur={() => commit("stock_min", min, setMin)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        style={{ minHeight: 30, textAlign: "right" }}
      />
      <span>
        <Pill tone={st.tone}>{st.label}</Pill>
      </span>
      <span style={{ display: "flex", justifyContent: "center" }}>
        <Switch
          checked={model.status !== "oculto"}
          disabled={busy}
          label={`Mostrar ${model.code} en el catálogo`}
          onChange={onToggle}
        />
      </span>
    </div>
  );
}
