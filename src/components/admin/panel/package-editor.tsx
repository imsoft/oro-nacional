"use client";

// Editor de los paquetes listos (Productos › PDFs y paquetes): crear paquetes
// de cualquier número de pares (2 a 500), borrarlos, qué modelos y cuántos
// pares lleva cada uno, texto de lista, descuento, caja, foto y si se vende en
// la tienda. Guarda en broquel_packages (migraciones 064 y 067) por
// /api/admin/packages; el precio lo vuelve a calcular el servidor.
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { adminFetch, errorText } from "@/lib/admin/client";
import { uploadMedia } from "@/lib/media/upload-client";
import type { PackageEditorResponse, PackageWriteResponse } from "@/lib/admin/types";
import { pairDiscountPercent } from "@/lib/broquel-catalog/discounts";
import {
  PACKAGE_MAX_PAIRS,
  PACKAGE_MAX_PAIRS_PER_MODEL,
  PACKAGE_MIN_PAIRS,
  designPackage,
  isDesignContents,
  isValidPackagePairs,
  packagePdfFileName,
  storePackagePrice,
  type StorePackage,
} from "@/lib/broquel-catalog/packages";
import { ConfirmDialog, Field, PanelDialog, Spinner } from "./kit";
import { PanelError, PanelLoading, Pill, Switch, money } from "./ui";

interface Draft {
  contents: Record<string, number>;
  list: string;
  discount: string;
  withBox: boolean;
}

const toDraft = (p: StorePackage): Draft => ({
  contents: { ...p.contents },
  list: p.list,
  discount: String(p.discount),
  withBox: p.withBox,
});

const sameContents = (a: Record<string, number>, b: Record<string, number>) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

const initials = (code: string) => code.replace(/-.*/, "").slice(0, 3);

/** Paquete que se está creando (todavía no se guarda). */
const newPackage = (pairs: number, list: string, discount: number): StorePackage => ({
  pairs,
  list,
  discount,
  basePrice: null,
  models: 0,
  photo: null,
  pdf: "",
  pdfFileName: packagePdfFileName(pairs),
  contents: {},
  active: true,
  withBox: true,
});

export function PackageEditor({ onChanged }: { onChanged?: () => void }) {
  const [data, setData] = useState<PackageEditorResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  // Paquete nuevo en preparación: se elige el contenido y se guarda con «Crear paquete»
  const [creating, setCreating] = useState<StorePackage | null>(null);
  // Borrador del paquete que se edita; al cambiar de paquete o guardar vuelve a lo guardado
  const [edit, setEdit] = useState<{ of: StorePackage; draft: Draft } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [newForm, setNewForm] = useState({ pairs: "", list: "Especial", discount: "" });
  const [newTouched, setNewTouched] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fetchPackages = useCallback(
    () =>
      adminFetch<PackageEditorResponse>("/api/admin/packages")
        .then((res) => {
          setData(res);
          setLoadError(null);
        })
        .catch((e) => setLoadError(errorText(e))),
    []
  );
  useEffect(() => {
    fetchPackages();
  }, [fetchPackages]);
  const load = () => {
    setLoadError(null);
    fetchPackages();
  };

  const saved = data?.packages.find((p) => p.pairs === sel) ?? data?.packages[0] ?? null;
  const pkg = creating ?? saved;
  const draft = pkg ? (edit?.of === pkg ? edit.draft : toDraft(pkg)) : null;
  const setDraft = (next: Draft | ((d: Draft) => Draft)) => {
    if (!pkg || !draft) return;
    setEdit({ of: pkg, draft: typeof next === "function" ? next(draft) : next });
  };

  const priceOf = useMemo(() => {
    const byCode = new Map((data?.models ?? []).map((m) => [m.code, m.price]));
    return (code: string) => byCode.get(code) ?? null;
  }, [data]);

  if (loadError) return <PanelError message={`No se pudieron leer los paquetes: ${loadError}`} onRetry={load} />;
  if (!data) return <PanelLoading text="Cargando paquetes…" />;

  // ---------- Nuevo paquete (diálogo) ----------
  const newPairs = Number(newForm.pairs);
  const newPairsError = !isValidPackagePairs(newPairs)
    ? `Escribe un número entero de ${PACKAGE_MIN_PAIRS} a ${PACKAGE_MAX_PAIRS}.`
    : data.packages.some((p) => p.pairs === newPairs)
      ? `Ya hay un paquete de ${newPairs} pares.`
      : null;
  const newList = newForm.list.trim();
  const newListError = newList.length < 1 || newList.length > 40 ? "De 1 a 40 caracteres." : null;
  const newDiscount = Number(newForm.discount.replace(",", "."));
  const newDiscountError =
    newForm.discount.trim() === "" || !Number.isFinite(newDiscount) || newDiscount < 0 || newDiscount > 90
      ? "De 0 a 90 %."
      : null;
  const openNew = () => {
    setNewForm({ pairs: "", list: "Especial", discount: "" });
    setNewTouched(false);
    setNewOpen(true);
  };
  const startNew = () => {
    setNewTouched(true);
    if (newPairsError || newListError || newDiscountError) return;
    setCreating(newPackage(newPairs, newList, Math.round(newDiscount * 100) / 100));
    setEdit(null);
    setNewOpen(false);
  };

  const chips = (
    <div className="pn-chips" role="group" aria-label="Paquete a editar">
      {data.packages.map((p) => (
        <button
          key={p.pairs}
          type="button"
          className="chipk"
          aria-pressed={!creating && p.pairs === saved?.pairs}
          onClick={() => {
            setCreating(null);
            setSel(p.pairs);
          }}
        >
          {p.pairs} pares{p.active ? "" : " · fuera"}
        </button>
      ))}
      {creating && (
        <button type="button" className="chipk" aria-pressed>
          {creating.pairs} pares · nuevo
        </button>
      )}
      <button type="button" className="btn btn-pri btn-sm" disabled={!data.has064 || saving} onClick={openNew}>
        + Nuevo paquete
      </button>
    </div>
  );

  const newDialog = (
    <PanelDialog
      open={newOpen}
      onOpenChange={setNewOpen}
      title="Nuevo paquete"
      description="Después eliges los modelos; sus pares deben sumar el tamaño del paquete."
      size="sm"
      footer={
        <>
          <button type="button" className="btn btn-line" onClick={() => setNewOpen(false)}>
            Cancelar
          </button>
          <button type="button" className="btn btn-pri" onClick={startNew}>
            Elegir modelos
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          startNew();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 12 }}
      >
        <Field
          label="Pares del paquete"
          htmlFor="pk-new-pairs"
          required
          hint={`De ${PACKAGE_MIN_PAIRS} a ${PACKAGE_MAX_PAIRS} pares, sin repetir un tamaño que ya existe.`}
          error={newTouched ? newPairsError : null}
        >
          <input
            id="pk-new-pairs"
            className="in"
            inputMode="numeric"
            autoFocus
            value={newForm.pairs}
            aria-invalid={newTouched && !!newPairsError}
            onChange={(e) => {
              const pairs = e.target.value.replace(/\D/g, "").slice(0, 3);
              const n = Number(pairs);
              setNewForm((f) => ({
                ...f,
                pairs,
                // Descuento sugerido: el de la escala por pares para ese tamaño
                discount: isValidPackagePairs(n) ? String(pairDiscountPercent(n, data.tiers)) : f.discount,
              }));
            }}
          />
        </Field>
        <Field label="Texto de lista" htmlFor="pk-new-list" required error={newTouched ? newListError : null}>
          <input
            id="pk-new-list"
            className="in"
            maxLength={40}
            value={newForm.list}
            aria-invalid={newTouched && !!newListError}
            onChange={(e) => setNewForm((f) => ({ ...f, list: e.target.value }))}
          />
        </Field>
        <Field
          label="Descuento del paquete (%)"
          htmlFor="pk-new-discount"
          required
          hint="Se sugiere el de la escala por pares; el precio será la suma de sus modelos menos este descuento."
          error={newTouched ? newDiscountError : null}
        >
          <input
            id="pk-new-discount"
            className="in"
            inputMode="decimal"
            value={newForm.discount}
            aria-invalid={newTouched && !!newDiscountError}
            onChange={(e) => setNewForm((f) => ({ ...f, discount: e.target.value }))}
          />
        </Field>
        {/* Enter envía el formulario */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </PanelDialog>
  );

  if (!pkg || !draft) {
    return (
      <div className="card pn-pk" aria-labelledby="pk-title">
        <div className="pn-bar">
          <h2 id="pk-title">Paquetes de pares</h2>
          {chips}
        </div>
        <p className="pn-muted">No hay paquetes. Crea uno con «Nuevo paquete».</p>
        {newDialog}
      </div>
    );
  }

  const isNew = creating != null;
  const size = pkg.pairs;
  const def = designPackage(size);
  const editable = data.has064 && !saving;
  const total = Object.values(draft.contents).reduce((s, n) => s + n, 0);
  const discountNum = Number(draft.discount.replace(",", "."));
  const discountOk = draft.discount.trim() !== "" && Number.isFinite(discountNum) && discountNum >= 0 && discountNum <= 90;
  const listOk = draft.list.trim().length >= 1 && draft.list.trim().length <= 40;
  const dirty =
    isNew ||
    !sameContents(draft.contents, pkg.contents) ||
    draft.list.trim() !== pkg.list ||
    (discountOk && discountNum !== pkg.discount) ||
    draft.withBox !== pkg.withBox;
  const canSave = editable && dirty && total === size && discountOk && listOk;

  const designPrice = !!def && isDesignContents(size, draft.contents) && discountOk && discountNum === def.discount;
  const price = discountOk
    ? storePackagePrice(
        { basePrice: designPrice && def ? def.basePrice : null, contents: draft.contents, discount: discountNum },
        data.ratio,
        priceOf
      )
    : null;

  // Modelos que se pueden elegir: los disponibles y los que ya están en el paquete
  const models = data.models.filter((m) => m.status === "disponible" || draft.contents[m.code] != null);
  const outside = Object.keys(draft.contents).filter((code) => {
    const m = data.models.find((x) => x.code === code);
    return !m || m.status !== "disponible";
  });

  const setQty = (code: string, n: number) =>
    setDraft((d) => {
      const contents = { ...d.contents };
      if (n <= 0) delete contents[code];
      else contents[code] = Math.min(n, PACKAGE_MAX_PAIRS_PER_MODEL);
      return { ...d, contents };
    });

  const apply = (res: PackageWriteResponse, keep: number | null) => {
    setData((prev) => (prev ? { ...prev, has064: res.has064, packages: res.packages } : prev));
    setCreating(null);
    setEdit(null);
    if (keep != null) setSel(keep);
    onChanged?.();
  };

  const request = async (method: "POST" | "PUT", body: Record<string, unknown>, done: string) => {
    setSaving(true);
    try {
      const res = await adminFetch<PackageWriteResponse>("/api/admin/packages", {
        method,
        body: JSON.stringify({ pairs: size, ...body }),
      });
      apply(res, size);
      toast.success(done);
    } catch (e) {
      toast.error(method === "POST" ? "No se pudo crear el paquete" : "No se pudo guardar el paquete", {
        description: errorText(e),
      });
    } finally {
      setSaving(false);
    }
  };

  const submit = () =>
    request(
      isNew ? "POST" : "PUT",
      {
        contents: draft.contents,
        list: draft.list.trim(),
        discount: discountNum,
        withBox: draft.withBox,
        ...(isNew ? { active: true } : {}),
      },
      isNew ? `Paquete de ${size} pares creado` : `Paquete de ${size} pares guardado`
    );

  const remove = async () => {
    setSaving(true);
    try {
      const res = await adminFetch<PackageWriteResponse>(`/api/admin/packages?pairs=${size}`, { method: "DELETE" });
      apply(res, res.deleted ? null : size);
      if (res.deleted) {
        setSel(res.packages[0]?.pairs ?? null);
        toast.success(res.message ?? `Paquete de ${size} pares borrado`);
      } else {
        toast.info(res.message ?? "El paquete se quitó de la tienda");
      }
      setConfirmDelete(false);
    } catch (e) {
      toast.error("No se pudo borrar el paquete", { description: errorText(e) });
    } finally {
      setSaving(false);
    }
  };

  const uploadPhoto = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      // Sube directo a Storage (URL firmada) y luego asigna la ruta al paquete
      const uploaded = await uploadMedia(file, {
        folder: "broqueles",
        allow: ["image"],
        prefix: `paquete-${size}`,
        altEs: `Paquete de ${size} pares`,
        altEn: `${size}-pair package`,
      });
      const res = await adminFetch<PackageWriteResponse>("/api/admin/packages/photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pairs: size, path: uploaded.path }),
      });
      // Conserva el borrador sin guardar del contenido
      setData((prev) => (prev ? { ...prev, packages: res.packages } : prev));
      const updated = res.packages.find((p) => p.pairs === size);
      if (updated && edit) setEdit({ of: updated, draft: edit.draft });
      onChanged?.();
      toast.success("Foto del paquete actualizada");
    } catch (e) {
      toast.error("No se pudo subir la foto", { description: errorText(e) });
    } finally {
      setUploading(false);
    }
  };

  // Foto propia (subida en el panel): se puede quitar; los del diseño vuelven a la de su caja
  const ownPhoto = !!pkg.photo && pkg.photo !== def?.photo;

  return (
    <div className="card pn-pk" aria-labelledby="pk-title">
      <div className="pn-bar">
        <h2 id="pk-title">Paquetes de pares</h2>
        {chips}
      </div>

      {!data.has064 && (
        <div className="pn-alert" role="status">
          Falta correr la migración 064: se muestran los paquetes del diseño y no se pueden editar.
        </div>
      )}

      <div className="pn-pk-head">
        <strong>
          {isNew ? "Nuevo paquete" : "Paquete"} de {size} pares
        </strong>
        <span className="pn-muted">marca los modelos y usa + para repetir un modelo</span>
        <Pill tone={total === size ? "ok" : "warn"}>
          {total} de {size} pares
        </Pill>
        {!isNew && !pkg.active && <Pill tone="bad">Fuera de la tienda</Pill>}
        {isNew && <Pill tone="info">Sin guardar</Pill>}
      </div>

      <div className="pn-pk-grid">
        {models.map((m) => {
          const q = draft.contents[m.code] ?? 0;
          const on = q > 0;
          return (
            <div key={m.code} className={`pn-pk-opt${on ? " on" : ""}`}>
              <button
                type="button"
                className="pn-pk-pick"
                aria-pressed={on}
                disabled={!editable}
                onClick={() => setQty(m.code, on ? 0 : 1)}
              >
                <span className="pn-tile">
                  {m.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.photo} alt="" loading="lazy" />
                  ) : (
                    <span>{initials(m.code)}</span>
                  )}
                </span>
                <span className="pn-pk-txt">
                  <strong>{m.code}</strong>
                  <span>{m.name}</span>
                </span>
              </button>
              {on && (
                <span className="pn-pk-step">
                  <button
                    type="button"
                    aria-label={`Quitar un par de ${m.code}`}
                    disabled={!editable}
                    onClick={() => setQty(m.code, q - 1)}
                  >
                    −
                  </button>
                  <b aria-live="polite">{q}</b>
                  <button
                    type="button"
                    aria-label={`Agregar un par de ${m.code}`}
                    disabled={!editable || q >= PACKAGE_MAX_PAIRS_PER_MODEL}
                    onClick={() => setQty(m.code, q + 1)}
                  >
                    +
                  </button>
                </span>
              )}
            </div>
          );
        })}
      </div>
      {outside.length > 0 && (
        <p className="pn-pk-warn">
          {outside.join(", ")} {outside.length === 1 ? "no está disponible" : "no están disponibles"} en el catálogo;
          el paquete se sigue vendiendo con {outside.length === 1 ? "ese modelo" : "esos modelos"}.
        </p>
      )}

      <div className="pn-pk-photo">
        <div className="pn-photo pn-pk-thumb">
          {pkg.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={pkg.photo} alt={`Foto del paquete de ${size} pares`} />
          ) : (
            <span className="pn-pk-ph" role="img" aria-label="Sin foto: en el sitio se ve un recuadro con el número de pares">
              <b>{size}</b>
              <small>pares</small>
            </span>
          )}
        </div>
        <div className="pn-pk-photo-txt">
          <strong>Foto de la caja</strong>
          <span className="pn-muted">
            {isNew
              ? "Primero crea el paquete; después puedes subir su foto."
              : pkg.photo
                ? "Se usa en el catálogo, el inicio y el PDF del paquete."
                : "Sin foto, el sitio y el PDF muestran un recuadro con el número de pares."}
          </span>
          {!isNew && (
            <span className="pn-chips">
              <label className="up" htmlFor="pk-photo" aria-disabled={!editable || uploading}>
                <input
                  id="pk-photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={!editable || uploading}
                  onChange={(e) => {
                    uploadPhoto(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                {uploading ? (
                  <>
                    <Spinner /> Subiendo…
                  </>
                ) : (
                  "⬆ Subir foto"
                )}
              </label>
              {ownPhoto && (
                <button
                  type="button"
                  className="btn btn-line btn-sm"
                  disabled={!editable || uploading}
                  onClick={() =>
                    request("PUT", { photo: null }, def ? "Foto del diseño restablecida" : "Foto quitada")
                  }
                >
                  {def ? "Usar la foto del diseño" : "Quitar foto"}
                </button>
              )}
            </span>
          )}
        </div>
      </div>

      <div className="pn-edit-grid">
        <div className="fld">
          <label className="lbl" htmlFor="pk-list">
            Texto de lista
          </label>
          <input
            id="pk-list"
            className="in"
            value={draft.list}
            maxLength={40}
            disabled={!editable}
            aria-invalid={!listOk}
            aria-describedby={listOk ? undefined : "pk-list-err"}
            onChange={(e) => setDraft({ ...draft, list: e.target.value })}
          />
          {!listOk && (
            <span id="pk-list-err" className="pn-pk-err" role="alert">
              De 1 a 40 caracteres
            </span>
          )}
        </div>
        <div className="fld">
          <label className="lbl" htmlFor="pk-discount">
            Descuento del paquete (%)
          </label>
          <input
            id="pk-discount"
            className="in"
            inputMode="decimal"
            value={draft.discount}
            disabled={!editable}
            aria-invalid={!discountOk}
            aria-describedby={discountOk ? undefined : "pk-discount-err"}
            onChange={(e) => setDraft({ ...draft, discount: e.target.value })}
          />
          {!discountOk && (
            <span id="pk-discount-err" className="pn-pk-err" role="alert">
              De 0 a 90 %
            </span>
          )}
        </div>
        <div className="fld">
          <span className="lbl" id="pk-box-lbl">
            Se entrega con caja
          </span>
          <span className="pn-pk-sw">
            <Switch
              checked={draft.withBox}
              disabled={!editable}
              label="Se entrega con caja"
              onChange={(withBox) => setDraft({ ...draft, withBox })}
            />
            {draft.withBox ? "Sí" : "No"}
          </span>
        </div>
      </div>

      <div className="pn-pk-foot">
        <span className="pn-muted">
          Precio en la tienda: <strong>{price != null ? money(price) : "—"}</strong>
          {price != null && ` (${money(Math.round(price / size))} por par)`}
          {" · "}
          {designPrice ? "precio del diseño reescalado" : "suma de sus modelos menos el descuento"}
        </span>
        <div className="pn-chips">
          {isNew ? (
            <button type="button" className="btn btn-line btn-sm" disabled={saving} onClick={() => setCreating(null)}>
              Cancelar
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-line btn-sm"
                disabled={!editable || !dirty}
                onClick={() => setDraft(toDraft(pkg))}
              >
                Deshacer
              </button>
              {def && (
                <button
                  type="button"
                  className="btn btn-line btn-sm"
                  disabled={
                    !editable ||
                    (isDesignContents(size, pkg.contents) && pkg.list === def.list && pkg.discount === def.discount)
                  }
                  onClick={() => request("PUT", { restore: true }, `Paquete de ${size} pares como en el diseño`)}
                >
                  Volver al del diseño
                </button>
              )}
              <button
                type="button"
                className="btn btn-line btn-sm"
                disabled={!editable}
                onClick={() =>
                  request(
                    "PUT",
                    { active: !pkg.active },
                    pkg.active ? `Paquete de ${size} pares quitado de la tienda` : `Paquete de ${size} pares otra vez en la tienda`
                  )
                }
              >
                {pkg.active ? "Quitar de la tienda" : "Volver a la tienda"}
              </button>
              <button
                type="button"
                className="btn btn-line btn-sm pn-pk-del"
                disabled={!editable}
                onClick={() => setConfirmDelete(true)}
              >
                Borrar paquete
              </button>
            </>
          )}
          <button type="button" className="btn btn-pri btn-sm" disabled={!canSave} onClick={submit}>
            {saving ? "Guardando…" : isNew ? "Crear paquete" : "Guardar paquete"}
          </button>
        </div>
      </div>

      {newDialog}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={(open) => !saving && setConfirmDelete(open)}
        title={`¿Borrar el paquete de ${size} pares?`}
        confirmLabel="Borrar paquete"
        busy={saving}
        busyLabel="Borrando…"
        onConfirm={remove}
      >
        <p style={{ margin: 0 }}>
          Sale del catálogo, del inicio, de los PDF y de las opciones del paquete personalizado. Si algún pedido ya lo
          trae no se borra: se quita de la tienda para conservar el historial y las existencias.
        </p>
      </ConfirmDialog>
    </div>
  );
}
