"use client";

// Contenido → «Biblioteca de medios» (migración 069): fotos y videos subidos
// desde el panel o la página. Filtro foto/video, búsqueda, subir (directo a
// Storage con URL firmada), texto alternativo es/en y borrar. No se borra un
// archivo que esté en uso (páginas, referencias, productos, blog o catálogo).
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { adminFetch, AdminApiError, errorText } from "@/lib/admin/client";
import { uploadMedia } from "@/lib/media/upload-client";
import {
  formatBytes,
  type MediaAsset,
  type MediaAssetKind,
  type MediaListResponse,
  type MediaUsage,
} from "@/lib/media/library";
import { formatDuration } from "@/lib/media/video";
import { PanelError, PanelLoading, Pill } from "@/components/admin/panel/ui";
import { ConfirmDialog, EmptyState, Field, PanelDialog, PanelHead, Spinner } from "@/components/admin/panel/kit";

type Filter = "all" | MediaAssetKind;

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Todo" },
  { id: "image", label: "Fotos" },
  { id: "video", label: "Videos" },
];

const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "";

export default function MediosAdmin() {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [list, setList] = useState<MediaListResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editing, setEditing] = useState<MediaAsset | null>(null);
  const [deleting, setDeleting] = useState<{ asset: MediaAsset; usages: MediaUsage[] | null } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    const kind = filter === "all" ? "" : filter;
    return adminFetch<MediaListResponse>(`/api/admin/media?kind=${kind}&q=${encodeURIComponent(query)}&limit=300`)
      .then((res) => {
        setList(res);
        setLoadError(null);
      })
      .catch((e) => setLoadError(errorText(e)));
  }, [filter, query]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), query ? 250 : 0);
    return () => clearTimeout(timer);
  }, [load, query]);

  const askDelete = async (asset: MediaAsset) => {
    setDeleting({ asset, usages: null });
    try {
      const res = await adminFetch<{ usages: MediaUsage[] }>(`/api/admin/media/usage?id=${encodeURIComponent(asset.id)}`);
      setDeleting({ asset, usages: res.usages });
    } catch (e) {
      setDeleting(null);
      toast.error(errorText(e));
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await adminFetch(`/api/admin/media?id=${encodeURIComponent(deleting.asset.id)}`, { method: "DELETE" });
      toast.success("Archivo borrado");
      setDeleting(null);
      await load();
    } catch (e) {
      // 409: se empezó a usar mientras tanto; el servidor manda dónde
      if (e instanceof AdminApiError && e.status === 409) {
        void askDelete(deleting.asset);
      }
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const copyUrl = async (asset: MediaAsset) => {
    try {
      await navigator.clipboard.writeText(asset.url);
      toast.success("Enlace copiado");
    } catch {
      toast.error("No se pudo copiar el enlace");
    }
  };

  if (loadError && !list) return <PanelError message={loadError} onRetry={() => void load()} />;

  const available = list?.available ?? true;
  const assets = list?.assets ?? [];

  return (
    <div className="c-contenido">
      <PanelHead
        title="Biblioteca de medios"
        sub="Fotos y videos subidos desde el panel o desde «Editar en la página». Úsalos en las páginas, las referencias y los productos."
        actions={
          <button type="button" className="btn btn-gold" onClick={() => setUploadOpen(true)}>
            + Subir archivo
          </button>
        }
      />

      {!available && (
        <div className="pn-alert" role="alert" style={{ marginBottom: 14 }}>
          Falta correr la migración <code>069_media_library.sql</code> en el SQL Editor de Supabase. Mientras tanto se muestran
          los archivos de Storage sin texto alternativo y no se pueden editar ni borrar desde aquí.
        </div>
      )}

      <div className="mlib-bar">
        <div className="mlib-seg" role="group" aria-label="Tipo de archivo">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        <Field label="Buscar" htmlFor="md-q" style={{ flex: "1 1 240px", margin: 0 }}>
          <input
            id="md-q"
            className="in"
            type="search"
            value={q}
            placeholder="Nombre o texto alternativo"
            onChange={(e) => {
              setQ(e.target.value);
              setQuery(e.target.value.trim());
            }}
          />
        </Field>
      </div>

      <p className="pn-hint" style={{ marginTop: 0 }}>
        Fotos JPG, PNG o WebP de hasta 10 MB; videos MP4 o WebM de hasta 50 MB. Los archivos cuentan contra el espacio de
        Supabase Storage: para videos largos conviene subirlos a YouTube o Vimeo y pegar el enlace.
      </p>

      {!list ? (
        <PanelLoading />
      ) : assets.length === 0 ? (
        <EmptyState
          title={query ? "Nada coincide con la búsqueda" : "Todavía no hay archivos"}
          action={
            !query && (
              <button type="button" className="btn btn-line" onClick={() => setUploadOpen(true)}>
                Subir el primero
              </button>
            )
          }
        />
      ) : (
        <ul className="mlib-grid" aria-label="Archivos" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {assets.map((a) => {
            const stored = !a.id.startsWith("storage:");
            const meta = [
              formatBytes(a.size),
              a.kind === "video" ? formatDuration(a.duration) : a.width && a.height ? `${a.width}×${a.height}` : "",
              shortDate(a.createdAt),
            ].filter(Boolean);
            return (
              <li key={a.id} className="mlib-card">
                <div className="mlib-thumb">
                  {a.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.url} alt={a.altEs || ""} loading="lazy" />
                  ) : (
                    <video src={a.url} preload="metadata" muted playsInline controls aria-label={`Video ${a.name}`} />
                  )}
                </div>
                <div className="mlib-card-b">
                  <div style={{ display: "flex", gap: 6, alignItems: "center", minWidth: 0 }}>
                    <Pill tone={a.kind === "image" ? "info" : "vio"}>{a.kind === "image" ? "Foto" : "Video"}</Pill>
                    <span className="mlib-card-n" title={a.name}>
                      {a.name}
                    </span>
                  </div>
                  {meta.length > 0 && <span className="mlib-card-m">{meta.join(" · ")}</span>}
                  {a.kind === "image" &&
                    (a.altEs ? (
                      <span className="mlib-card-alt">{a.altEs}</span>
                    ) : (
                      <span className="mlib-card-alt miss">Sin texto alternativo</span>
                    ))}
                  <div className="mlib-card-a">
                    {stored && (
                      <button type="button" className="btn btn-line btn-sm" onClick={() => setEditing(a)} aria-label={`Editar el texto alternativo de ${a.name}`}>
                        Texto alt.
                      </button>
                    )}
                    <button type="button" className="btn btn-line btn-sm" onClick={() => void copyUrl(a)} aria-label={`Copiar el enlace de ${a.name}`}>
                      Copiar enlace
                    </button>
                    {stored && (
                      <button type="button" className="btn btn-red btn-sm" onClick={() => void askDelete(a)} aria-label={`Borrar ${a.name}`}>
                        Borrar
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {uploadOpen && (
        <UploadDialog
          onClose={() => setUploadOpen(false)}
          onDone={async () => {
            setUploadOpen(false);
            await load();
          }}
        />
      )}

      {editing && (
        <AltDialog
          asset={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}

      {deleting && deleting.usages && deleting.usages.length > 0 && (
        <PanelDialog
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          title="No se puede borrar: está en uso"
          description="Cámbialo o quítalo de estos lugares y vuelve a intentarlo."
          footer={
            <button type="button" className="btn btn-line" onClick={() => setDeleting(null)}>
              Entendido
            </button>
          }
        >
          <p style={{ margin: 0 }}>
            <strong>{deleting.asset.name}</strong> se usa en:
          </p>
          <ul className="mlib-usage">
            {deleting.usages.map((u, i) => (
              <li key={i}>
                {u.where}: {u.detail}
              </li>
            ))}
          </ul>
        </PanelDialog>
      )}

      <ConfirmDialog
        open={!!deleting && (deleting.usages === null || deleting.usages.length === 0)}
        onOpenChange={(open) => !open && !busy && setDeleting(null)}
        title="¿Borrar este archivo?"
        confirmLabel={deleting?.usages === null ? "Revisando…" : "Borrar"}
        busy={busy || deleting?.usages === null}
        busyLabel={deleting?.usages === null ? "Revisando si está en uso…" : "Borrando…"}
        onConfirm={() => void confirmDelete()}
      >
        <p style={{ margin: 0 }}>
          {deleting?.usages === null
            ? "Revisando si el archivo está en uso…"
            : <>Se borra <strong>{deleting?.asset.name}</strong> de Storage. No está en uso en el sitio. No se puede deshacer.</>}
        </p>
      </ConfirmDialog>
    </div>
  );
}

/** Subir una foto o un video, con texto alternativo obligatorio para fotos. */
function UploadDialog({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [altEs, setAltEs] = useState("");
  const [altEn, setAltEn] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview]
  );

  const isImage = !!file && file.type.startsWith("image/");
  const isVideo = !!file && file.type.startsWith("video/");

  const submit = async () => {
    if (!file) {
      setError("Elige un archivo.");
      return;
    }
    if (isImage && !altEs.trim()) {
      setError("Escribe el texto alternativo en español: describe la foto para quien no la ve.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      await uploadMedia(file, { folder: "sitio", altEs: altEs.trim(), altEn: altEn.trim() });
      toast.success(isImage ? "Foto subida" : "Video subido");
      await onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setUploading(false);
    }
  };

  return (
    <PanelDialog
      open
      onOpenChange={(open) => !open && !uploading && onClose()}
      title="Subir a la biblioteca"
      description="El archivo sube directo a Supabase Storage. Las fotos que no sean JPG o PNG se convierten al subirlas."
      footer={
        <>
          <button type="button" className="btn btn-line" disabled={uploading} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn btn-gold" disabled={uploading || !file} onClick={() => void submit()}>
            {uploading && <Spinner />} {uploading ? "Subiendo…" : "Subir"}
          </button>
        </>
      }
    >
      <div className="pn-stack">
        <Field
          label="Archivo"
          htmlFor="md-file"
          hint="Foto JPG, PNG o WebP (hasta 10 MB) o video MP4/WebM (hasta 50 MB). Comprime los videos antes de subirlos."
        >
          <input
            id="md-file"
            className="in"
            type="file"
            accept="image/*,video/mp4,video/webm"
            disabled={uploading}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setError(null);
            }}
          />
        </Field>
        {preview && isImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="Vista previa" className="mlib-prev" />
        )}
        {preview && isVideo && <video src={preview} className="mlib-prev" controls muted playsInline aria-label="Vista previa del video" />}
        <Field label="Texto alternativo (español)" htmlFor="md-alt-es" required={isImage} hint="Describe la foto para quien no la ve (lectores de pantalla y buscadores).">
          <input id="md-alt-es" className="in" type="text" maxLength={300} value={altEs} onChange={(e) => setAltEs(e.target.value)} />
        </Field>
        <Field label="Texto alternativo (inglés)" htmlFor="md-alt-en" hint="Opcional. Si va vacío se usa el de español.">
          <input id="md-alt-en" className="in" type="text" maxLength={300} value={altEn} onChange={(e) => setAltEn(e.target.value)} />
        </Field>
        {error && (
          <p className="pn-err" role="alert">
            {error}
          </p>
        )}
      </div>
    </PanelDialog>
  );
}

/** Editar el texto alternativo es/en. */
function AltDialog({ asset, onClose, onSaved }: { asset: MediaAsset; onClose: () => void; onSaved: () => Promise<void> }) {
  const [altEs, setAltEs] = useState(asset.altEs);
  const [altEn, setAltEn] = useState(asset.altEn);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (asset.kind === "image" && !altEs.trim()) {
      setError("Escribe el texto alternativo en español.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await adminFetch("/api/admin/media", { method: "PATCH", body: JSON.stringify({ id: asset.id, altEs, altEn }) });
      toast.success("Texto alternativo guardado");
      await onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PanelDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={asset.kind === "image" ? "Texto alternativo de la foto" : "Descripción del video"}
      description={asset.name}
      footer={
        <>
          <button type="button" className="btn btn-line" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn btn-gold" disabled={saving} onClick={() => void save()}>
            {saving && <Spinner />} Guardar
          </button>
        </>
      }
    >
      <div className="pn-stack">
        {asset.kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={asset.url} alt="" className="mlib-prev" />
        ) : (
          <video src={asset.url} className="mlib-prev" controls muted playsInline preload="metadata" aria-label={`Video ${asset.name}`} />
        )}
        <Field label="Español" htmlFor="ma-es" required={asset.kind === "image"}>
          <input id="ma-es" className="in" type="text" maxLength={300} value={altEs} onChange={(e) => setAltEs(e.target.value)} />
        </Field>
        <Field label="Inglés" htmlFor="ma-en" hint="Opcional. Si va vacío se usa el de español.">
          <input id="ma-en" className="in" type="text" maxLength={300} value={altEn} onChange={(e) => setAltEn(e.target.value)} />
        </Field>
        <p className="pn-hint" style={{ margin: 0 }}>
          En las páginas, el texto alternativo de cada foto se edita en «Editar en la página»; este es el de la biblioteca.
        </p>
        {error && (
          <p className="pn-err" role="alert">
            {error}
          </p>
        )}
      </div>
    </PanelDialog>
  );
}
