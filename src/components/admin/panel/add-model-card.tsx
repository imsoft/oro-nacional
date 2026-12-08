"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Link } from "@/i18n/routing";
import { adminFetch, errorText } from "@/lib/admin/client";
import type { UnlinkedBroquelSubcategory } from "@/lib/admin/types";
import type { BroquelFamilyRow, BroquelStatus } from "@/lib/broquel-catalog/types";

/**
 * Alta de un modelo en el catálogo. El modelo (clave y costos) se crea antes
 * como subcategoría de Broquel; aquí solo se le da ficha pública.
 */
export function AddModelCard({
  unlinked,
  families,
  onCancel,
  onAdded,
}: {
  unlinked: UnlinkedBroquelSubcategory[];
  families: BroquelFamilyRow[];
  onCancel: () => void;
  onAdded: (code: string) => void;
}) {
  const [subId, setSubId] = useState(unlinked[0]?.id ?? "");
  const [family, setFamily] = useState(families[0]?.key ?? "");
  const [name, setName] = useState(unlinked[0]?.name ?? "");
  const [status, setStatus] = useState<BroquelStatus>("oculto");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    try {
      const res = await adminFetch<{ code: string }>("/api/admin/catalog", {
        method: "POST",
        body: JSON.stringify({ subcategory_id: subId, family_key: family, name_es: name, status }),
      });
      toast.success(`${res.code} agregado al catálogo`);
      onAdded(res.code);
    } catch (e) {
      toast.error("No se pudo agregar", { description: errorText(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card pn-edit">
      <div className="pn-bar">
        <h2>Modelo nuevo</h2>
        <span className="pn-muted" style={{ fontSize: 12 }}>
          Primero crea el modelo con su clave y costos en{" "}
          <Link href="/admin/categorias-internas" style={{ fontWeight: 700, color: "#7A6232" }}>
            Categorías internas → Broquel
          </Link>
          ; aquí le das su ficha en el catálogo.
        </span>
      </div>
      {unlinked.length === 0 ? (
        <p className="sub" style={{ marginTop: 10 }}>
          Todas las subcategorías de Broquel ya están en el catálogo.
        </p>
      ) : (
        <div className="pn-edit-grid" style={{ marginTop: 10 }}>
          <div className="fld">
            <label className="lbl" htmlFor="np-sub">
              Subcategoría (clave)
            </label>
            <select
              id="np-sub"
              className="in"
              value={subId}
              onChange={(e) => {
                setSubId(e.target.value);
                const sub = unlinked.find((s) => s.id === e.target.value);
                if (sub) setName(sub.name);
              }}
            >
              {unlinked.map((s) => (
                <option key={s.id} value={s.id}>
                  {(s.special_code || "Sin clave") + " · " + s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="np-name">
              Nombre público
            </label>
            <input id="np-name" className="in" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="np-fam">
              Familia
            </label>
            <select id="np-fam" className="in" value={family} onChange={(e) => setFamily(e.target.value)}>
              {families.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.name_es}
                </option>
              ))}
            </select>
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="np-st">
              Clasificación
            </label>
            <select
              id="np-st"
              className="in"
              value={status}
              onChange={(e) => setStatus(e.target.value as BroquelStatus)}
            >
              <option value="oculto">Oculto (completar antes de mostrar)</option>
              <option value="disponible">En existencia</option>
              <option value="proximo">Próximo</option>
            </select>
          </div>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button
          type="button"
          className="btn btn-pri"
          onClick={submit}
          disabled={saving || !subId || !family || !name.trim()}
        >
          {saving ? "Guardando…" : "Agregar al catálogo"}
        </button>
        <button type="button" className="btn btn-line" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
