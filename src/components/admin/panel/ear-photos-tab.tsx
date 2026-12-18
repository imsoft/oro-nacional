"use client";

// Pestaña «Fotos en oreja» de Productos: una foto real de cada modelo puesto
// en la oreja. Cada tarjeta muestra el visor «En la oreja» tal como sale en el
// catálogo (con el dibujo a escala mientras no haya foto). La foto se sube
// directo a Storage (uploadMedia) y se asigna en /api/admin/catalog/[code]/ear-photo.
import { useMemo, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { adminFetch, errorText } from "@/lib/admin/client";
import { uploadMedia } from "@/lib/media/upload-client";
import type { AdminCatalogModel } from "@/lib/admin/types";
import type { BroquelFamilyRow, BroquelModel } from "@/lib/broquel-catalog/types";
import { EarGradients, EarViewer } from "@/components/broquel-catalog/ear-viewer";
import { Pill } from "@/components/admin/panel/ui";
import { ConfirmDialog, Spinner } from "@/components/admin/panel/kit";

type Filter = "todos" | "sin" | "con";

const num = (v: number | string | null | undefined) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Modelo del visor público armado con la fila del panel. */
function toViewerModel(m: AdminCatalogModel, earPhoto: string | null): BroquelModel {
  return {
    code: m.code,
    name: m.name_es,
    nameEn: m.name_en,
    family: m.family_key,
    status: m.status === "proximo" ? "proximo" : "disponible",
    seasonLabel: m.season_label,
    measureLabel: m.measure_label,
    measureMm: num(m.measure_mm),
    measureApprox: m.measure_approx,
    viewerShape: m.viewer_shape,
    photo: m.photo_path,
    photoFull: m.photo_full_path ?? m.photo_path,
    face: m.face_width && m.face_height ? { photo: m.face_photo_path, width: m.face_width, height: m.face_height } : null,
    earPhoto,
    tags: m.tags ?? [],
    sortOrder: m.sort_order,
    pricePerPair: null,
  };
}

function EarCard({
  model,
  family,
  earPhoto,
  busy,
  onFile,
  onRemove,
}: {
  model: AdminCatalogModel;
  family: BroquelFamilyRow | undefined;
  earPhoto: string | null;
  busy: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const vm = toViewerModel(model, earPhoto);
  const drawable = !!family?.viewer_shape && vm.measureMm != null;

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && !busy) onFile(file);
  };

  return (
    <div
      className={`card pn-earcard${over ? " over" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <div className="pn-earprev">
        {earPhoto || drawable ? (
          <EarViewer model={vm} shape={family?.viewer_shape ?? "bola"} numbered={family?.measure_unit === "numero"} />
        ) : (
          <div className="pn-earnone">
            <span>Sin visor</span>
            <small>Esta familia no dibuja el broquel. Con una foto aparece el visor «En la oreja».</small>
          </div>
        )}
        {busy && (
          <div className="pn-earbusy" aria-live="polite">
            <Spinner size={18} />
            <span>Subiendo…</span>
          </div>
        )}
      </div>
      <div className="pn-earmeta">
        <div className="pn-bar" style={{ gap: 6 }}>
          <strong>{model.code}</strong>
          {earPhoto ? <Pill tone="ok">Foto real</Pill> : <Pill tone="mute">{drawable ? "Dibujo" : "Sin foto"}</Pill>}
        </div>
        <span className="pn-muted pn-earname">{model.name_es}</span>
        {model.status === "proximo" && (
          <span className="pn-muted" style={{ fontSize: 11.5 }}>
            Próximo: se verá cuando pase a disponible
          </span>
        )}
      </div>
      <div className="pn-pdfa">
        <button
          type="button"
          className={`btn btn-sm ${earPhoto ? "btn-line" : "btn-pri"}`}
          onClick={() => input.current?.click()}
          disabled={busy}
          aria-label={`${earPhoto ? "Cambiar" : "Subir"} foto en oreja de ${model.code}`}
        >
          {earPhoto ? "Cambiar foto" : "Subir foto"}
        </button>
        {earPhoto && (
          <button type="button" className="btn btn-line btn-sm" onClick={onRemove} disabled={busy}>
            Quitar
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </div>
  );
}

export function EarPhotosTab({
  models,
  families,
  onChanged,
}: {
  models: AdminCatalogModel[];
  families: BroquelFamilyRow[];
  onChanged: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("todos");
  const [query, setQuery] = useState("");
  const [family, setFamily] = useState("");
  // Cambios ya guardados mientras se vuelve a leer el catálogo
  const [local, setLocal] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<AdminCatalogModel | null>(null);

  const famByKey = useMemo(() => new Map(families.map((f) => [f.key, f])), [families]);
  const earOf = (m: AdminCatalogModel) => (m.code in local ? local[m.code] : m.ear_photo_path ?? null);

  // Solo los que se ven en el sitio: disponibles primero y luego próximos, por familia
  const visible = useMemo(
    () =>
      models
        .filter((m) => m.status !== "oculto")
        .sort(
          (a, b) =>
            (a.status === "proximo" ? 1 : 0) - (b.status === "proximo" ? 1 : 0) ||
            (famByKey.get(a.family_key)?.sort_disponibles ?? 999) - (famByKey.get(b.family_key)?.sort_disponibles ?? 999) ||
            a.sort_order - b.sort_order
        ),
    [models, famByKey]
  );
  const withPhoto = visible.filter((m) => earOf(m)).length;

  const q = query.trim().toLowerCase();
  const list = visible.filter(
    (m) =>
      (filter === "todos" || (filter === "con") === !!earOf(m)) &&
      (!family || m.family_key === family) &&
      (!q || m.code.toLowerCase().includes(q) || m.name_es.toLowerCase().includes(q))
  );

  const upload = async (m: AdminCatalogModel, file: File) => {
    setBusy(m.code);
    try {
      const up = await uploadMedia(file, {
        folder: "broqueles",
        allow: ["image"],
        prefix: `oreja-${m.code}`,
        altEs: `Broquel ${m.code} puesto en la oreja`,
        altEn: `${m.code} stud earring worn on the ear`,
      });
      const res = await adminFetch<{ ear_photo_path: string | null }>(
        `/api/admin/catalog/${encodeURIComponent(m.code)}/ear-photo`,
        { method: "POST", body: JSON.stringify({ path: up.path }) }
      );
      setLocal((s) => ({ ...s, [m.code]: res.ear_photo_path }));
      toast.success(`Foto en oreja de ${m.code} publicada`, { description: "Ya se ve en el catálogo, en «En la oreja»." });
      onChanged();
    } catch (e) {
      toast.error(`No se pudo subir la foto de ${m.code}`, { description: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!removing) return;
    const m = removing;
    setBusy(m.code);
    try {
      await adminFetch(`/api/admin/catalog/${encodeURIComponent(m.code)}/ear-photo`, { method: "DELETE" });
      setLocal((s) => ({ ...s, [m.code]: null }));
      setRemoving(null);
      toast.success(`Se quitó la foto en oreja de ${m.code}`);
      onChanged();
    } catch (e) {
      toast.error("No se pudo quitar la foto", { description: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const familyOptions = families
    .filter((f) => visible.some((m) => m.family_key === f.key))
    .map((f) => (
      <option key={f.key} value={f.key}>
        {f.name_es.trim()}
      </option>
    ));

  return (
    <div className="pn-stack">
      <div className="card pn-pdfintro">
        <div>
          <h2>Fotos en oreja</h2>
          <p>
            En el catálogo, cada familia tiene el visor <strong>«En la oreja»</strong>: hoy dibuja el broquel a escala
            sobre una oreja de muestra. Si subes una <strong>foto real del modelo puesto</strong>, el visor muestra tu foto
            en su lugar cuando el cliente elige ese modelo. Cada tarjeta de abajo es exactamente lo que verá el cliente.
          </p>
        </div>
        <ul className="pn-pdfintro-tips">
          <li>Foto vertical (3:4), con el broquel en el lóbulo y centrado.</li>
          <li>Fondo claro y luz pareja; que se vea el brillo del oro.</li>
          <li>JPG, PNG o WebP. También puedes arrastrar la foto sobre la tarjeta.</li>
        </ul>
      </div>

      <div className="pn-bar">
        <div className="pn-chips" role="group" aria-label="Filtrar por foto">
          {(
            [
              ["todos", `Todos · ${visible.length}`],
              ["sin", `Sin foto · ${visible.length - withPhoto}`],
              ["con", `Con foto · ${withPhoto}`],
            ] as [Filter, string][]
          ).map(([k, label]) => (
            <button key={k} type="button" className="chipk" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <input
            className="in"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar clave o nombre"
            aria-label="Buscar modelo"
            style={{ width: 220, maxWidth: "100%" }}
          />
          <select
            className="in"
            value={family}
            onChange={(e) => setFamily(e.target.value)}
            aria-label="Filtrar por familia"
            style={{ width: 220, maxWidth: "100%" }}
          >
            <option value="">Todas las familias</option>
            {familyOptions}
          </select>
        </div>
      </div>

      {list.length === 0 ? (
        <p className="pn-muted" style={{ margin: 0 }}>
          No hay modelos con ese filtro.
        </p>
      ) : (
        <div className="on-cat pn-eargrid">
          <EarGradients />
          {list.map((m) => (
            <EarCard
              key={m.code}
              model={m}
              family={famByKey.get(m.family_key)}
              earPhoto={earOf(m)}
              busy={busy === m.code}
              onFile={(file) => upload(m, file)}
              onRemove={() => setRemoving(m)}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`¿Quitar la foto en oreja de ${removing?.code ?? ""}?`}
        confirmLabel="Quitar foto"
        busy={!!removing && busy === removing.code}
        busyLabel="Quitando…"
        onConfirm={remove}
      >
        <p style={{ margin: 0 }}>
          El visor del catálogo vuelve a dibujar el broquel sobre la oreja de muestra. La foto sigue en Medios por si la
          quieres usar después.
        </p>
      </ConfirmDialog>
    </div>
  );
}
