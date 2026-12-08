"use client";

// Ficha de un modelo del catálogo de broqueles (nombre, familia, estado,
// temporada, medida, etiquetas, orden, inventario y fotos).
import { useState } from "react";
import { toast } from "sonner";
import { adminFetch, errorText } from "@/lib/admin/client";
import { uploadMedia } from "@/lib/media/upload-client";
import type { AdminCatalogModel, CatalogModelPatch } from "@/lib/admin/types";
import type { BroquelFamilyRow, BroquelStatus } from "@/lib/broquel-catalog/types";
import { money } from "./ui";

export function CatalogEditor({
  model,
  families,
  allTags,
  busy,
  onSave,
  onPhoto,
  onClose,
  onDelete,
}: {
  model: AdminCatalogModel;
  families: BroquelFamilyRow[];
  allTags: string[];
  busy: boolean;
  onSave: (patch: CatalogModelPatch) => void;
  onPhoto: (changes: Partial<AdminCatalogModel>) => void;
  onClose: () => void;
  /** Pide borrar el modelo (la pantalla confirma y llama a la API). */
  onDelete?: () => void;
}) {
  const [f, setF] = useState({
    name_es: model.name_es,
    name_en: model.name_en ?? "",
    family_key: model.family_key,
    status: model.status,
    season_label: model.season_label ?? "",
    measure_label: model.measure_label ?? "",
    measure_mm: model.measure_mm == null ? "" : String(model.measure_mm),
    measure_approx: model.measure_approx,
    tags: (model.tags ?? []).join(", "),
    sort_order: String(model.sort_order),
    stock: String(model.stock),
    stock_min: String(model.stock_min),
  });
  const [uploading, setUploading] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  const submit = () => {
    const mm = f.measure_mm.trim() === "" ? null : Number(f.measure_mm.replace(",", "."));
    if (mm != null && !Number.isFinite(mm)) {
      toast.error("La medida en mm debe ser un número");
      return;
    }
    onSave({
      name_es: f.name_es,
      name_en: f.name_en || null,
      family_key: f.family_key,
      status: f.status,
      season_label: f.season_label || null,
      measure_label: f.measure_label || null,
      measure_mm: mm,
      measure_approx: f.measure_approx,
      tags: f.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      sort_order: Number(f.sort_order) || 0,
      stock: Math.max(0, Math.round(Number(f.stock) || 0)),
      stock_min: Math.max(0, Math.round(Number(f.stock_min) || 0)),
    });
  };

  const upload = async (file: File | undefined, kind: "both" | "zoom") => {
    if (!file) return;
    setUploading(kind);
    try {
      // Sube directo a Storage (ya convertida a JPG o PNG) y después la asigna
      const uploaded = await uploadMedia(file, {
        folder: "broqueles",
        allow: ["image"],
        prefix: model.code,
        altEs: `Broquel ${model.code} ${model.name_es}`.trim(),
      });
      const res = await adminFetch<{ photo_path?: string; photo_full_path?: string }>(
        `/api/admin/catalog/${encodeURIComponent(model.code)}/photo`,
        { method: "POST", body: JSON.stringify({ path: uploaded.path, kind }) }
      );
      const changes: Partial<AdminCatalogModel> = {};
      if (res.photo_path) changes.photo_path = res.photo_path;
      if (res.photo_full_path) changes.photo_full_path = res.photo_full_path;
      onPhoto(changes);
      toast.success(kind === "zoom" ? "Foto del zoom actualizada" : "Foto actualizada en el catálogo");
    } catch (e) {
      toast.error("No se pudo subir la foto", { description: errorText(e) });
    } finally {
      setUploading(null);
    }
  };

  return (
    <div className="card pn-edit" aria-label={`Editar ${model.code}`}>
      <div className="pn-bar">
        <h2>
          {model.code} · {model.name_es}
        </h2>
        <span className="pn-muted" style={{ fontSize: 12 }}>
          Precio por par: <strong>{model.status === "proximo" ? "sin precio (próximo)" : money(model.price_per_pair)}</strong>
          {model.sia_price != null && <> · SIA de referencia {money(Number(model.sia_price))}</>}
        </span>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 12, alignItems: "flex-start" }}>
        <div style={{ flex: "0 0 150px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="pn-photo">
            {model.photo_path ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={model.photo_path} alt={`Foto de ${model.code}`} />
            ) : (
              <span>Sin foto</span>
            )}
          </div>
          <label className="up" htmlFor="ce-photo">
            <input
              id="ce-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={!!uploading}
              onChange={(e) => {
                upload(e.target.files?.[0], "both");
                e.target.value = "";
              }}
            />
            {uploading === "both" ? "Subiendo…" : "⬆ Subir foto"}
          </label>
          <label className="up" htmlFor="ce-zoom" style={{ minHeight: 30, fontSize: 12 }}>
            <input
              id="ce-zoom"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={!!uploading}
              onChange={(e) => {
                upload(e.target.files?.[0], "zoom");
                e.target.value = "";
              }}
            />
            {uploading === "zoom" ? "Subiendo…" : "Solo foto del zoom"}
          </label>
        </div>

        <div className="pn-edit-grid" style={{ flex: "1 1 460px" }}>
          <div className="fld" style={{ gridColumn: "span 2" }}>
            <label className="lbl" htmlFor="ce-name">
              Nombre (español)
            </label>
            <input id="ce-name" className="in" value={f.name_es} maxLength={120} onChange={set("name_es")} />
          </div>
          <div className="fld" style={{ gridColumn: "span 2" }}>
            <label className="lbl" htmlFor="ce-name-en">
              Nombre (inglés)
            </label>
            <input id="ce-name-en" className="in" value={f.name_en} maxLength={120} onChange={set("name_en")} />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="ce-status">
              Clasificación
            </label>
            <select
              id="ce-status"
              className="in"
              value={f.status}
              onChange={(e) => setF((p) => ({ ...p, status: e.target.value as BroquelStatus }))}
            >
              <option value="disponible">Disponible</option>
              <option value="proximo">Próximo</option>
              <option value="oculto">Oculto</option>
            </select>
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="ce-season">
              Temporada
            </label>
            <input
              id="ce-season"
              className="in"
              value={f.season_label}
              maxLength={60}
              placeholder="Invierno 2026"
              onChange={set("season_label")}
            />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="ce-family">
              Familia
            </label>
            <select id="ce-family" className="in" value={f.family_key} onChange={set("family_key")}>
              {families.map((fam) => (
                <option key={fam.key} value={fam.key}>
                  {fam.name_es}
                </option>
              ))}
            </select>
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="ce-order">
              Orden en la familia
            </label>
            <input id="ce-order" className="in" inputMode="numeric" value={f.sort_order} onChange={set("sort_order")} />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="ce-mlabel">
              Medida (tarjeta)
            </label>
            <input
              id="ce-mlabel"
              className="in"
              value={f.measure_label}
              maxLength={40}
              placeholder="3 mm, #4, aprox. 12 mm"
              onChange={set("measure_label")}
            />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="ce-mm">
              Medida para la oreja (mm)
            </label>
            <input id="ce-mm" className="in" inputMode="decimal" value={f.measure_mm} onChange={set("measure_mm")} />
          </div>
          <label className="pn-check" style={{ alignSelf: "end" }}>
            <input
              type="checkbox"
              checked={f.measure_approx}
              onChange={(e) => setF((p) => ({ ...p, measure_approx: e.target.checked }))}
            />
            Medida aproximada
          </label>
          <div className="fld">
            <label className="lbl" htmlFor="ce-stock">
              Existencia (pares)
            </label>
            <input id="ce-stock" className="in" inputMode="numeric" value={f.stock} onChange={set("stock")} />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="ce-min">
              Mínimo (aviso)
            </label>
            <input id="ce-min" className="in" inputMode="numeric" value={f.stock_min} onChange={set("stock_min")} />
          </div>
          <div className="fld" style={{ gridColumn: "1 / -1" }}>
            <label className="lbl" htmlFor="ce-tags">
              Etiquetas de filtro (separadas por coma)
            </label>
            <input id="ce-tags" className="in" value={f.tags} onChange={set("tags")} list="ce-tag-list" />
            <datalist id="ce-tag-list">
              {allTags.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            {allTags.length > 0 && (
              <span className="pn-muted" style={{ fontSize: 11.5, marginTop: 4 }}>
                En uso: {allTags.join(", ")}
              </span>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
        <button type="button" className="btn btn-pri" onClick={submit} disabled={busy}>
          {busy ? "Guardando…" : "Guardar modelo"}
        </button>
        <button type="button" className="btn btn-line" onClick={onClose}>
          Cerrar
        </button>
        {onDelete && (
          <button
            type="button"
            className="btn btn-danger"
            onClick={onDelete}
            disabled={busy || !!uploading}
            style={{ marginLeft: "auto" }}
          >
            Borrar modelo
          </button>
        )}
      </div>
    </div>
  );
}
