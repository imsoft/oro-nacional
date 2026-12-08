"use client";

// Contenido → «Menú y pie»: enlaces del menú principal (escritorio, barra fija
// y celular) y de las columnas del pie. Se agregan, quitan, ordenan, ocultan y
// renombran en español e inglés; todo queda en borrador hasta «Publicar
// cambios», que publica junto con los textos, fotos y referencias
// (migración 068, /api/admin/site-content/nav).
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { adminFetch, errorText } from "@/lib/admin/client";
import { enterEditMode } from "@/lib/site-content/client";
import {
  isNavLocation,
  MAX_NAV_ITEMS,
  MAX_NAV_LABEL,
  NAV_LOCATION_LABELS,
  NAV_LOCATIONS,
  NAV_SUGGESTIONS,
  normalizeNavHref,
  type NavEditItem,
  type NavEditState,
  type NavLocation,
} from "@/lib/site-content/nav";
import type { SiteContentState } from "@/lib/site-content/types";
import { PanelError, PanelLoading, Pill, Switch } from "@/components/admin/panel/ui";
import { Spinner } from "@/components/admin/panel/kit";

const pendingLabel = (n: number) => `${n} ${n === 1 ? "cambio sin publicar" : "cambios sin publicar"}`;

/** Fila del editor: `key` estable para React aunque el enlace aún no tenga id. */
type Row = NavEditItem & { key: string };

let rowSeq = 0;
const toRows = (items: NavEditItem[], loc: NavLocation): Row[] =>
  items.map((it, i) => ({ ...it, key: it.id ?? `${loc}-${i}` }));
const plain = (rows: Row[]) => JSON.stringify(rows.map((r) => [r.id, r.es, r.en, r.href, r.visible]));
const sameRows = (a: Row[], b: Row[]) => plain(a) === plain(b);

/** Problemas de una fila (null = válida). */
function rowProblem(r: Row): string | null {
  if (!r.es.trim()) return "Falta el nombre en español.";
  if (!r.en.trim()) return "Falta el nombre en inglés.";
  if (!normalizeNavHref(r.href)) return "El destino debe empezar con / (página del sitio), https://, mailto: o tel:.";
  return null;
}

const describeHref = (href: string) => {
  const s = NAV_SUGGESTIONS.find((x) => x.href === href);
  if (s) return s.label;
  if (href.startsWith("/")) return "Página del sitio";
  if (href.startsWith("mailto:")) return "Correo";
  if (href.startsWith("tel:")) return "Teléfono";
  if (href.startsWith("https://")) return "Sitio externo (se abre en otra pestaña)";
  return "";
};

export default function MenuAdminPage() {
  return (
    <Suspense fallback={<PanelLoading />}>
      <MenuAdmin />
    </Suspense>
  );
}

function MenuAdmin() {
  const params = useSearchParams();
  const initial = params.get("lugar");
  const [state, setState] = useState<NavEditState | null>(null);
  const [pending, setPending] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loc, setLoc] = useState<NavLocation>(isNavLocation(initial) ? initial : "header");
  // Cambios sin guardar de la ubicación elegida (null = la lista guardada)
  const [edit, setEdit] = useState<{ loc: NavLocation; rows: Row[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const load = () =>
    Promise.all([
      adminFetch<NavEditState>("/api/admin/site-content/nav"),
      adminFetch<SiteContentState>("/api/admin/site-content").catch(() => null),
    ])
      .then(([nav, content]) => {
        setState(nav);
        setEdit(null);
        setPending(content?.pending ?? nav.pending);
        setLoadError(null);
      })
      .catch((e) => setLoadError(errorText(e)));

  useEffect(() => {
    void load();
    // Solo al abrir la pantalla
  }, []);

  if (loadError) return <PanelError message={loadError} onRetry={() => void load()} />;
  const current = state?.locations.find((l) => l.location === loc) ?? null;
  if (!state || !current) return <PanelLoading />;

  const saved = toRows(current.items, loc);
  const rows = edit && edit.loc === loc ? edit.rows : saved;
  const setRows = (next: Row[]) => setEdit({ loc, rows: next });

  const dirty = !sameRows(rows, saved);
  const problems = rows.map(rowProblem);
  const label = NAV_LOCATION_LABELS[loc];

  const pick = (next: NavLocation) => {
    if (next === loc) return;
    if (dirty && !window.confirm("Tienes cambios sin guardar en esta lista. ¿Salir sin guardarlos?")) return;
    setEdit(null);
    setShowErrors(false);
    setLoc(next);
  };

  const update = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = rows.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setRows(next);
  };
  const remove = (i: number) => setRows(rows.filter((_, j) => j !== i));
  const add = () =>
    setRows([...rows, { id: null, key: `n${++rowSeq}`, es: "", en: "", href: "/", visible: true }]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await load();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (problems.some(Boolean)) {
      setShowErrors(true);
      toast.error("Revisa los enlaces marcados antes de guardar.");
      return;
    }
    if (rows.length === 0) {
      toast.error("Deja al menos un enlace (puedes ocultarlo).");
      return;
    }
    void run(
      () =>
        adminFetch("/api/admin/site-content/nav", {
          method: "PUT",
          body: JSON.stringify({
            location: loc,
            items: rows.map((r) => ({ id: r.id, es: r.es.trim(), en: r.en.trim(), href: r.href.trim(), visible: r.visible })),
          }),
        }),
      "Guardado como borrador. Falta publicar."
    );
  };

  const reset = () => {
    if (!window.confirm(`¿Volver «${label}» a los enlaces originales? Se aplica al publicar.`)) return;
    void run(
      () => adminFetch("/api/admin/site-content/nav", { method: "POST", body: JSON.stringify({ action: "reset", location: loc }) }),
      "Quedará con los enlaces originales al publicar."
    );
  };

  const runAction = (action: "publish" | "discard") => {
    if (dirty && !window.confirm("Tienes cambios sin guardar en esta lista; no se incluirán. ¿Continuar?")) return;
    void run(
      () => adminFetch("/api/admin/site-content", { method: "POST", body: JSON.stringify({ action }) }),
      action === "publish" ? "Publicado: ya se ve en el sitio" : "Cambios descartados"
    );
  };

  const openEditor = async () => {
    setBusy(true);
    try {
      await enterEditMode("/");
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };

  const disabled = busy || !state.available;

  return (
    <div className="c-contenido">
      {!state.available && (
        <div className="pn-alert" role="alert" style={{ marginBottom: 14 }}>
          Para cambiar el menú y el pie falta correr la migración <code>068_site_nav.sql</code> en el SQL Editor de
          Supabase. Mientras tanto el sitio usa los enlaces originales.
        </div>
      )}
      <div className="pn-pgbar">
        <p>
          Agrega, quita, ordena y renombra los enlaces del menú y del pie en español e inglés. Guarda la lista y luego
          publica: nada se ve en el sitio hasta que publicas.
        </p>
        {pending > 0 && <Pill tone="warn">{pendingLabel(pending)}</Pill>}
        <button type="button" className="btn btn-line" disabled={busy || pending === 0} onClick={() => runAction("discard")}>
          Descartar
        </button>
        <button type="button" className="btn btn-gold" disabled={busy || pending === 0} onClick={() => runAction("publish")}>
          Publicar cambios
        </button>
      </div>

      <div className="pn-pages">
        <div className="pn-pglist" role="group" aria-label="Lugares con enlaces">
          {NAV_LOCATIONS.map((l) => {
            const info = state.locations.find((x) => x.location === l);
            return (
              <button key={l} type="button" className="chipk" aria-pressed={loc === l} onClick={() => pick(l)}>
                {NAV_LOCATION_LABELS[l]}
                {info?.pending ? " •" : ""}
              </button>
            );
          })}
        </div>

        <div className="card pn-pgcard">
          <div className="pn-pghead">
            <h2>{label}</h2>
            <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => void openEditor()}>
              ✎ Ver en la página
            </button>
          </div>
          <p className="sub">
            {loc === "header"
              ? "Se ve en el encabezado, en la barra fija al bajar y en el celular."
              : "Columna del pie de página. Su título se edita como texto en «Editar en la página»."}{" "}
            {current.custom ? "Usa enlaces cambiados desde el panel." : "Usa los enlaces originales del sitio."}
            {current.pending ? " Tiene cambios sin publicar." : ""}
          </p>

          <ol className="pn-navlist">
            {rows.map((r, i) => {
              const problem = showErrors ? problems[i] : null;
              const base = `nv-${r.key}`;
              return (
                <li key={r.key} className={`pn-navrow${r.visible ? "" : " off"}`}>
                  <div className="pn-navrow-h">
                    <span className="pill p-teal">{i + 1}</span>
                    <strong>{r.es || "Enlace nuevo"}</strong>
                    {!r.visible && <Pill tone="mute">Oculto</Pill>}
                    <span className="pn-ref-btns">
                      <button
                        type="button"
                        className="btn btn-line btn-sm"
                        aria-label={`Subir ${r.es || `el enlace ${i + 1}`}`}
                        disabled={disabled || i === 0}
                        onClick={() => move(i, -1)}
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        className="btn btn-line btn-sm"
                        aria-label={`Bajar ${r.es || `el enlace ${i + 1}`}`}
                        disabled={disabled || i === rows.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        ▼
                      </button>
                    </span>
                  </div>
                  <div className="pn-navrow-f">
                    <div className="fld">
                      <label className="lbl" htmlFor={`${base}-es`}>
                        Nombre en español
                      </label>
                      <input
                        id={`${base}-es`}
                        className="in"
                        type="text"
                        maxLength={MAX_NAV_LABEL}
                        value={r.es}
                        disabled={disabled}
                        onChange={(e) => update(i, { es: e.target.value })}
                      />
                    </div>
                    <div className="fld">
                      <label className="lbl" htmlFor={`${base}-en`}>
                        Nombre en inglés
                      </label>
                      <input
                        id={`${base}-en`}
                        className="in"
                        type="text"
                        lang="en"
                        maxLength={MAX_NAV_LABEL}
                        value={r.en}
                        disabled={disabled}
                        onChange={(e) => update(i, { en: e.target.value })}
                      />
                    </div>
                    <div className="fld pn-navrow-dest">
                      <label className="lbl" htmlFor={`${base}-href`}>
                        Destino
                      </label>
                      <input
                        id={`${base}-href`}
                        className="in"
                        type="text"
                        inputMode="url"
                        list="nv-dests"
                        maxLength={500}
                        value={r.href}
                        disabled={disabled}
                        aria-invalid={problem ? true : undefined}
                        aria-describedby={`${base}-hint`}
                        onChange={(e) => update(i, { href: e.target.value })}
                      />
                      <p className="pn-hint" id={`${base}-hint`}>
                        {describeHref(r.href.trim()) || "Ruta del sitio (/catalog), https://…, mailto: o tel:"}
                      </p>
                    </div>
                  </div>
                  {problem && (
                    <p className="pn-err" role="alert">
                      {problem}
                    </p>
                  )}
                  <div className="pn-ref-row">
                    <span className="pn-ref-sw">
                      <Switch
                        checked={r.visible}
                        label={`Mostrar ${r.es || `el enlace ${i + 1}`} en el sitio`}
                        disabled={disabled}
                        onChange={(visible) => update(i, { visible })}
                      />
                      <span aria-hidden="true">{r.visible ? "Visible" : "Oculto"}</span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-red btn-sm"
                      disabled={disabled || rows.length <= 1}
                      onClick={() => remove(i)}
                    >
                      Quitar
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
          <datalist id="nv-dests">
            {NAV_SUGGESTIONS.map((s) => (
              <option key={s.href} value={s.href}>
                {s.label}
              </option>
            ))}
          </datalist>

          <div className="pn-navfoot">
            <button type="button" className="btn btn-line btn-sm" disabled={disabled || rows.length >= MAX_NAV_ITEMS} onClick={add}>
              + Agregar enlace
            </button>
            <span className="pn-navfoot-sp" />
            <button
              type="button"
              className="btn btn-line btn-sm"
              disabled={busy || (!current.custom && !current.pending)}
              onClick={reset}
            >
              Volver al original
            </button>
            <button type="button" className="btn btn-line btn-sm" disabled={busy || !dirty} onClick={() => setEdit(null)}>
              Deshacer
            </button>
            <button type="button" className="btn btn-gold btn-sm" disabled={disabled || !dirty} onClick={save}>
              {busy && <Spinner />} Guardar borrador
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
