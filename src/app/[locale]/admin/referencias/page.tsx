"use client";

// Contenido → «Referencias» (Panel.dc.html, s_refs): capturas de clientes con
// estrellas que salen en Nosotros. Se agregan, cambian, ordenan, ocultan y
// quitan aquí; todo queda en borrador hasta «Publicar cambios», que publica
// junto con los textos, fotos y enlaces del sitio (migración 065,
// /api/admin/site-content/references).
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { adminFetch, errorText, toPdfFriendlyImage } from "@/lib/admin/client";
import { enterEditMode } from "@/lib/site-content/client";
import type { ReferenceData, ReferenceRow, ReferenceText } from "@/lib/site-content/media";
import type { SiteContentState } from "@/lib/site-content/types";
import { PanelError, PanelLoading, Pill, Switch } from "@/components/admin/panel/ui";
import { EmptyState, Field, PanelDialog, Spinner } from "@/components/admin/panel/kit";

interface RefsResponse {
  available: boolean;
  references: ReferenceRow[];
  pending: number;
}

const MAX_BYTES = 6 * 1024 * 1024;
const pendingLabel = (n: number) => `${n} ${n === 1 ? "cambio sin publicar" : "cambios sin publicar"}`;
const starsText = (n: number) => (n ? "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n) : "Sin estrellas");
const starsLabel = (n: number) => (n ? `${n} de 5 estrellas` : "Sin estrellas");

/** Sube una foto a la carpeta sitio/ (convierte a JPG o PNG si hace falta). */
async function uploadPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Elige un archivo de imagen (JPG, PNG o WebP).");
  const ready = await toPdfFriendlyImage(file);
  if (ready.size > MAX_BYTES) throw new Error("La foto pesa más de 6 MB: usa una más ligera.");
  const form = new FormData();
  form.append("file", ready);
  const res = await adminFetch<{ url: string }>("/api/admin/site-content/upload", { method: "POST", body: form });
  return res.url;
}

export default function ReferenciasAdmin() {
  const [refs, setRefs] = useState<RefsResponse | null>(null);
  const [pending, setPending] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ReferenceRow | null>(null);

  const load = useCallback(
    () =>
      Promise.all([
        adminFetch<RefsResponse>("/api/admin/site-content/references"),
        adminFetch<SiteContentState>("/api/admin/site-content").catch(() => null),
      ])
        .then(([r, state]) => {
          setRefs(r);
          setPending(state?.pending ?? r.pending);
          setLoadError(null);
        })
        .catch((e) => setLoadError(errorText(e))),
    []
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (loadError) return <PanelError message={loadError} onRetry={() => void load()} />;
  if (!refs) return <PanelLoading />;

  const list = refs.references;

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      await load();
      return true;
    } catch (e) {
      toast.error(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = (row: ReferenceRow, data: ReferenceData, ok?: string) =>
    run(
      () => adminFetch("/api/admin/site-content/references", { method: "PUT", body: JSON.stringify({ id: row.id, data }) }),
      ok
    );

  const add = async (file: File | undefined) => {
    if (!file) return;
    setAdding(true);
    try {
      const img = await uploadPhoto(file);
      await adminFetch("/api/admin/site-content/references", {
        method: "POST",
        body: JSON.stringify({ action: "create", img }),
      });
      toast.success("Referencia agregada. Escribe su nombre y publica.");
      await load();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setAdding(false);
    }
  };

  const move = (row: ReferenceRow, dir: -1 | 1) =>
    run(() =>
      adminFetch("/api/admin/site-content/references", {
        method: "POST",
        body: JSON.stringify({ action: "move", id: row.id, dir }),
      })
    );

  const remove = (row: ReferenceRow) =>
    run(
      () => adminFetch(`/api/admin/site-content/references?id=${encodeURIComponent(row.id)}`, { method: "DELETE" }),
      row.published ? "Referencia quitada (se publica con el botón de arriba)" : "Referencia quitada"
    );

  const runAction = (action: "publish" | "discard") =>
    run(
      () => adminFetch("/api/admin/site-content", { method: "POST", body: JSON.stringify({ action }) }),
      action === "publish" ? "Publicado: ya se ve en el sitio" : "Cambios descartados"
    );

  const openAbout = async () => {
    setBusy(true);
    try {
      await enterEditMode("/about");
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };

  const status = (row: ReferenceRow) =>
    !row.published ? (
      <Pill tone="info">Nueva</Pill>
    ) : row.pending ? (
      <Pill tone="warn">Con cambios</Pill>
    ) : !row.data.visible ? (
      <Pill tone="mute">Oculta</Pill>
    ) : (
      <Pill tone="ok">Publicada</Pill>
    );

  return (
    <div className="c-contenido">
      {!refs.available && (
        <div className="pn-alert" role="alert" style={{ marginBottom: 14 }}>
          Para administrar las referencias falta correr la migración <code>065_site_media.sql</code> en el SQL Editor de
          Supabase. Mientras tanto Nosotros muestra las referencias del diseño.
        </div>
      )}
      <div className="pn-pgbar">
        <p>
          Aparecen en Nosotros. Antes de subir una captura, tapa nombres, direcciones y guías de rastreo. Nada se ve en
          el sitio hasta que publicas.
        </p>
        {pending > 0 && <Pill tone="warn">{pendingLabel(pending)}</Pill>}
        <button type="button" className="btn btn-line" disabled={busy || pending === 0} onClick={() => void runAction("discard")}>
          Descartar
        </button>
        <button type="button" className="btn btn-gold" disabled={busy || pending === 0} onClick={() => void runAction("publish")}>
          Publicar cambios
        </button>
      </div>

      <div className="pn-refs-head">
        <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => void openAbout()}>
          ✎ Ver Nosotros en la página
        </button>
        <label className={`up${!refs.available || adding ? " pn-up-off" : ""}`} htmlFor="r-new">
          <input
            id="r-new"
            type="file"
            accept="image/*"
            disabled={!refs.available || adding || busy}
            onChange={(e) => {
              void add(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {adding ? (
            <>
              <Spinner /> Subiendo…
            </>
          ) : (
            "+ Agregar referencia"
          )}
        </label>
      </div>

      {refs.available && list.length === 0 && (
        <EmptyState title="Sin referencias">
          Nosotros no muestra la sección mientras no haya referencias visibles. Agrega una captura para empezar.
        </EmptyState>
      )}

      <div className="pn-refs">
        {list.map((row, i) => {
          const r = row.data;
          return (
            <div key={row.id} className={`card pn-ref${r.visible ? "" : " off"}`}>
              <div className={`pn-ref-img${r.fit ? " fit" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.img} alt={r.es.alt || r.es.title} style={{ objectPosition: `50% ${r.y}%` }} />
              </div>
              <div className="pn-ref-b">
                <div className="pn-ref-top">
                  {status(row)}
                  <span className="pn-ref-n">{r.es.tag}</span>
                </div>
                <label className="pn-sr" htmlFor={`rt-${row.id}`}>
                  Nombre de la referencia {i + 1}
                </label>
                <input
                  id={`rt-${row.id}`}
                  key={`${row.id}-${r.es.title}`}
                  className="in"
                  type="text"
                  defaultValue={r.es.title}
                  maxLength={120}
                  disabled={busy}
                  style={{ fontWeight: 600 }}
                  onBlur={(e) => {
                    const title = e.target.value.trim();
                    if (!title || title === r.es.title) {
                      e.target.value = r.es.title;
                      return;
                    }
                    void save(row, { ...r, es: { ...r.es, title } });
                  }}
                />
                <div className="pn-ref-row">
                  <span className="stars" role="img" aria-label={starsLabel(r.stars)}>
                    {starsText(r.stars)}
                  </span>
                  <span className="pn-ref-btns">
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      aria-label="Quitar una estrella"
                      disabled={busy || r.stars <= 0}
                      onClick={() => void save(row, { ...r, stars: r.stars - 1 })}
                    >
                      −
                    </button>
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      aria-label="Agregar una estrella"
                      disabled={busy || r.stars >= 5}
                      onClick={() => void save(row, { ...r, stars: r.stars + 1 })}
                    >
                      +
                    </button>
                  </span>
                </div>
                <div className="pn-ref-row">
                  <span className="pn-ref-sw">
                    <Switch
                      checked={r.visible}
                      label={`Mostrar ${r.es.title} en el sitio`}
                      disabled={busy}
                      onChange={(visible) => void save(row, { ...r, visible })}
                    />
                    <span aria-hidden="true">{r.visible ? "Visible" : "Oculta"}</span>
                  </span>
                  <span className="pn-ref-btns">
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      aria-label={`Subir ${r.es.title}`}
                      disabled={busy || i === 0}
                      onClick={() => void move(row, -1)}
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      aria-label={`Bajar ${r.es.title}`}
                      disabled={busy || i === list.length - 1}
                      onClick={() => void move(row, 1)}
                    >
                      ▼
                    </button>
                  </span>
                </div>
                <div className="pn-ref-row">
                  <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => setEditing(row)}>
                    Editar datos
                  </button>
                  <button type="button" className="btn btn-red btn-sm" disabled={busy} onClick={() => void remove(row)}>
                    Quitar
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {editing && (
        <ReferenceDialog
          key={editing.id}
          row={editing}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={async (data) => {
            if (await save(editing, data, "Cambios guardados. Falta publicar.")) setEditing(null);
          }}
        />
      )}
    </div>
  );
}

const TEXT_FIELDS: { k: keyof ReferenceText; label: string; hint?: string; long?: boolean; max: number }[] = [
  { k: "title", label: "Nombre o título", hint: "Por ejemplo «Paola L.» o «Entrega confirmada».", max: 120 },
  { k: "tag", label: "Etiqueta u origen", hint: "Por ejemplo «Clienta» o «Conversación real».", max: 60 },
  { k: "text", label: "Texto", long: true, max: 600 },
  { k: "alt", label: "Texto alternativo de la captura", hint: "Describe la foto para quien no la ve.", max: 200 },
];

/** Todos los datos de una referencia, en español e inglés. */
function ReferenceDialog({
  row,
  busy,
  onClose,
  onSave,
}: {
  row: ReferenceRow;
  busy: boolean;
  onClose: () => void;
  onSave: (data: ReferenceData) => Promise<void>;
}) {
  const [d, setD] = useState<ReferenceData>(row.data);
  const [lang, setLang] = useState<"es" | "en">("es");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setText = (k: keyof ReferenceText, value: string) => setD({ ...d, [lang]: { ...d[lang], [k]: value } });

  const replace = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const img = await uploadPhoto(file);
      setD((cur) => ({ ...cur, img }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setUploading(false);
    }
  };

  const submit = () => {
    if (!d.es.title.trim()) {
      setLang("es");
      setError("Escribe el nombre o título en español.");
      return;
    }
    setError(null);
    void onSave(d);
  };

  return (
    <PanelDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Editar referencia"
      description="Los cambios se ven en Nosotros al publicar. En inglés, lo que dejes vacío se toma del español."
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-line" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn btn-gold" disabled={busy || uploading} onClick={submit}>
            {busy && <Spinner />} Guardar
          </button>
        </>
      }
    >
      <div className="pn-refdlg">
        <div className="pn-refdlg-pic">
          <div className={`pn-ref-img${d.fit ? " fit" : ""}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={d.img} alt="" style={{ objectPosition: `50% ${d.y}%` }} />
          </div>
          <label className="up" htmlFor="rd-file">
            <input
              id="rd-file"
              type="file"
              accept="image/*"
              disabled={uploading}
              onChange={(e) => {
                void replace(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            {uploading ? "Subiendo…" : "⬆ Cambiar la captura"}
          </label>
          <Field label="Encuadre vertical" htmlFor="rd-y">
            <input
              id="rd-y"
              type="range"
              min={0}
              max={100}
              value={d.y}
              disabled={d.fit}
              onChange={(e) => setD({ ...d, y: Number(e.target.value) })}
              style={{ width: "100%", accentColor: "#A38A56" }}
            />
          </Field>
          <label className="pn-check">
            <input type="checkbox" checked={d.fit} onChange={(e) => setD({ ...d, fit: e.target.checked })} />
            Captura completa, sin recortar (para chats)
          </label>
          <Field label="Estrellas" htmlFor="rd-stars">
            <select
              id="rd-stars"
              className="in"
              value={d.stars}
              onChange={(e) => setD({ ...d, stars: Number(e.target.value) })}
            >
              <option value={0}>Sin estrellas</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {starsText(n)} ({n})
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="pn-refdlg-txt">
          <div className="pn-refdlg-lang" role="group" aria-label="Idioma">
            {(["es", "en"] as const).map((l) => (
              <button key={l} type="button" className="chipk" aria-pressed={lang === l} onClick={() => setLang(l)}>
                {l === "es" ? "Español" : "Inglés"}
              </button>
            ))}
          </div>
          {TEXT_FIELDS.map((f) => {
            const id = `rd-${lang}-${f.k}`;
            const placeholder = lang === "en" ? d.es[f.k] : undefined;
            return (
              <Field key={id} label={f.label} htmlFor={id} hint={f.hint}>
                {f.long ? (
                  <textarea
                    id={id}
                    className="in"
                    rows={3}
                    maxLength={f.max}
                    value={d[lang][f.k]}
                    placeholder={placeholder}
                    onChange={(e) => setText(f.k, e.target.value)}
                  />
                ) : (
                  <input
                    id={id}
                    className="in"
                    type="text"
                    maxLength={f.max}
                    value={d[lang][f.k]}
                    placeholder={placeholder}
                    onChange={(e) => setText(f.k, e.target.value)}
                  />
                )}
              </Field>
            );
          })}
        </div>
      </div>
      {error && (
        <p className="pn-err" role="alert">
          {error}
        </p>
      )}
    </PanelDialog>
  );
}
