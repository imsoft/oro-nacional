"use client";

// Editor de los paquetes listos (Productos › PDFs y paquetes): qué modelos y
// cuántos pares lleva cada paquete, texto de lista, descuento, caja y si se
// vende en la tienda. Guarda en broquel_packages (migración 064) por
// /api/admin/packages; el precio lo vuelve a calcular el servidor.
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { adminFetch, errorText } from "@/lib/admin/client";
import type { PackageEditorResponse } from "@/lib/admin/types";
import {
  BROQUEL_PACKAGES,
  PACKAGE_MAX_PAIRS_PER_MODEL,
  isDesignContents,
  storePackagePrice,
  type StorePackage,
} from "@/lib/broquel-catalog/packages";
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

export function PackageEditor() {
  const [data, setData] = useState<PackageEditorResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sel, setSel] = useState<number>(BROQUEL_PACKAGES[0].pairs);
  // Borrador del paquete que se edita; al cambiar de paquete o guardar vuelve a lo guardado
  const [edit, setEdit] = useState<{ of: StorePackage; draft: Draft } | null>(null);
  const [saving, setSaving] = useState(false);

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

  const pkg = data?.packages.find((p) => p.pairs === sel) ?? null;
  const draft = pkg ? (edit?.of === pkg ? edit.draft : toDraft(pkg)) : null;
  const setDraft = (next: Draft | ((d: Draft) => Draft)) => {
    if (!pkg || !draft) return;
    setEdit({ of: pkg, draft: typeof next === "function" ? next(draft) : next });
  };

  const def = BROQUEL_PACKAGES.find((p) => p.pairs === sel)!;
  const priceOf = useMemo(() => {
    const byCode = new Map((data?.models ?? []).map((m) => [m.code, m.price]));
    return (code: string) => byCode.get(code) ?? null;
  }, [data]);

  if (loadError) return <PanelError message={`No se pudieron leer los paquetes: ${loadError}`} onRetry={load} />;
  if (!data || !pkg || !draft) return <PanelLoading text="Cargando paquetes…" />;

  const editable = data.has064 && !saving;
  const total = Object.values(draft.contents).reduce((s, n) => s + n, 0);
  const discountNum = Number(draft.discount.replace(",", "."));
  const discountOk = draft.discount.trim() !== "" && Number.isFinite(discountNum) && discountNum >= 0 && discountNum <= 90;
  const listOk = draft.list.trim().length >= 1 && draft.list.trim().length <= 40;
  const dirty =
    !sameContents(draft.contents, pkg.contents) ||
    draft.list.trim() !== pkg.list ||
    (discountOk && discountNum !== pkg.discount) ||
    draft.withBox !== pkg.withBox;
  const canSave = editable && dirty && total === sel && discountOk && listOk;

  const designPrice = isDesignContents(sel, draft.contents) && discountOk && discountNum === def.discount;
  const price = discountOk
    ? storePackagePrice(
        { basePrice: designPrice ? def.basePrice : null, contents: draft.contents, discount: discountNum },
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

  const save = async (body: Record<string, unknown>, done: string) => {
    setSaving(true);
    try {
      const res = await adminFetch<{ packages: StorePackage[] }>("/api/admin/packages", {
        method: "PUT",
        body: JSON.stringify({ pairs: sel, ...body }),
      });
      setData((prev) => (prev ? { ...prev, packages: res.packages } : prev));
      toast.success(done);
    } catch (e) {
      toast.error("No se pudo guardar el paquete", { description: errorText(e) });
    } finally {
      setSaving(false);
    }
  };

  const submit = () =>
    save(
      { contents: draft.contents, list: draft.list.trim(), discount: discountNum, withBox: draft.withBox },
      `Paquete de ${sel} pares guardado`
    );

  return (
    <div className="card pn-pk" aria-labelledby="pk-title">
      <div className="pn-bar">
        <h2 id="pk-title">Paquetes de pares</h2>
        <div className="pn-chips" role="group" aria-label="Paquete a editar">
          {data.packages.map((p) => (
            <button
              key={p.pairs}
              type="button"
              className="chipk"
              aria-pressed={p.pairs === sel}
              onClick={() => setSel(p.pairs)}
            >
              {p.pairs} pares{p.active ? "" : " · fuera"}
            </button>
          ))}
        </div>
      </div>

      {!data.has064 && (
        <div className="pn-alert" role="status">
          Falta correr la migración 064: se muestran los paquetes del diseño y no se pueden editar.
        </div>
      )}

      <div className="pn-pk-head">
        <strong>Paquete de {sel} pares</strong>
        <span className="pn-muted">marca los modelos y usa + para repetir un modelo</span>
        <Pill tone={total === sel ? "ok" : "warn"}>
          {total} de {sel} pares
        </Pill>
        {!pkg.active && <Pill tone="bad">Fuera de la tienda</Pill>}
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
            onChange={(e) => setDraft({ ...draft, list: e.target.value })}
          />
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
          {price != null && ` (${money(Math.round(price / sel))} por par)`}
          {" · "}
          {designPrice ? "precio del diseño reescalado" : "suma de sus modelos menos el descuento"}
        </span>
        <div className="pn-chips">
          <button
            type="button"
            className="btn btn-line btn-sm"
            disabled={!editable || !dirty}
            onClick={() => setDraft(toDraft(pkg))}
          >
            Deshacer
          </button>
          <button
            type="button"
            className="btn btn-line btn-sm"
            disabled={!editable || (isDesignContents(sel, pkg.contents) && pkg.list === def.list && pkg.discount === def.discount)}
            onClick={() => save({ restore: true }, `Paquete de ${sel} pares como en el diseño`)}
          >
            Volver al del diseño
          </button>
          <button
            type="button"
            className="btn btn-line btn-sm"
            disabled={!editable}
            onClick={() =>
              save(
                { active: !pkg.active },
                pkg.active ? `Paquete de ${sel} pares quitado de la tienda` : `Paquete de ${sel} pares otra vez en la tienda`
              )
            }
          >
            {pkg.active ? "Quitar de la tienda" : "Volver a la tienda"}
          </button>
          <button type="button" className="btn btn-pri btn-sm" disabled={!canSave} onClick={submit}>
            {saving ? "Guardando…" : "Guardar paquete"}
          </button>
        </div>
      </div>
    </div>
  );
}
