"use client";

// «Elegir de la biblioteca»: diálogo con los archivos de la biblioteca de
// medios (migración 069) para escoger una foto o un video. Se usa en el modo
// edición de la página y en el panel (video del producto). Lleva
// data-onp-ui para que el editor de la página no intercepte sus clics.
// Estilos en src/styles/media-library.css (clases mlib-).
import { useCallback, useEffect, useId, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { adminFetch, errorText } from "@/lib/admin/client";
import { formatBytes, type MediaAsset, type MediaAssetKind, type MediaListResponse } from "@/lib/media/library";
import { formatDuration } from "@/lib/media/video";
import { uploadMedia } from "@/lib/media/upload-client";

export function MediaPicker({
  open,
  onClose,
  kind,
  onPick,
  title,
}: {
  open: boolean;
  onClose: () => void;
  kind: MediaAssetKind;
  onPick: (asset: MediaAsset) => void;
  title?: string;
}) {
  const ids = useId();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [list, setList] = useState<MediaListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [alt, setAlt] = useState("");

  const load = useCallback(
    (text: string) => {
      setError(null);
      adminFetch<MediaListResponse>(`/api/admin/media?kind=${kind}&limit=200&q=${encodeURIComponent(text)}`)
        .then(setList)
        .catch((e) => setError(errorText(e)));
    },
    [kind]
  );

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => load(query), query ? 250 : 0);
    return () => clearTimeout(timer);
  }, [open, query, load]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (kind === "image" && !alt.trim()) {
      setError("Escribe el texto alternativo antes de subir la foto.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const res = await uploadMedia(file, { folder: "sitio", allow: [kind], altEs: alt.trim() });
      if (res.asset) onPick(res.asset);
      else {
        onPick({
          id: `storage:${res.path}`,
          bucket: "product-images",
          path: res.path,
          url: res.url,
          kind: res.kind,
          mime: file.type,
          size: file.size,
          width: null,
          height: null,
          duration: null,
          altEs: alt.trim(),
          altEn: "",
          name: file.name,
          createdAt: null,
        });
      }
      setAlt("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setUploading(false);
    }
  };

  const noun = kind === "image" ? "fotos" : "videos";

  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="mlib-ovl" data-onp-ui="1" />
        <Dialog.Content className="mlib-dlg" data-onp-ui="1" aria-describedby={`${ids}-d`}>
          <div className="mlib-dlg-h">
            <Dialog.Title className="mlib-dlg-t">{title ?? (kind === "image" ? "Elegir una foto de la biblioteca" : "Elegir un video de la biblioteca")}</Dialog.Title>
            <Dialog.Close className="mlib-x" aria-label="Cerrar">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </Dialog.Close>
          </div>
          <p id={`${ids}-d`} className="mlib-help">
            {kind === "image"
              ? "Fotos subidas desde la página o el panel. Elige una o sube una nueva."
              : "Videos MP4 o WebM de hasta 50 MB. Para videos largos conviene YouTube o Vimeo: pega el enlace en lugar de subir el archivo."}
          </p>
          <div className="mlib-tools">
            <div className="mlib-fld">
              <label htmlFor={`${ids}-q`} className="mlib-lbl">
                Buscar
              </label>
              <input
                id={`${ids}-q`}
                className="mlib-in"
                type="search"
                value={q}
                placeholder="Nombre o texto alternativo"
                onChange={(e) => {
                  setQ(e.target.value);
                  setQuery(e.target.value.trim());
                }}
              />
            </div>
            <div className="mlib-fld mlib-up-fld">
              {kind === "image" && (
                <>
                  <label htmlFor={`${ids}-alt`} className="mlib-lbl">
                    Texto alternativo de la foto nueva <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id={`${ids}-alt`}
                    className="mlib-in"
                    type="text"
                    maxLength={300}
                    value={alt}
                    onChange={(e) => setAlt(e.target.value)}
                    placeholder="Describe la foto"
                  />
                </>
              )}
              <label className={`mlib-up${uploading ? " off" : ""}`} htmlFor={`${ids}-file`}>
                <input
                  id={`${ids}-file`}
                  type="file"
                  accept={kind === "image" ? "image/*" : "video/mp4,video/webm"}
                  disabled={uploading}
                  onChange={(e) => {
                    void upload(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                {uploading ? "Subiendo…" : kind === "image" ? "⬆ Subir una foto" : "⬆ Subir un video"}
              </label>
            </div>
          </div>
          {list && !list.available && (
            <p className="mlib-note" role="status">
              Falta la migración 069: se muestran los archivos de Storage sin sus datos.
            </p>
          )}
          {error && (
            <p className="mlib-err" role="alert">
              {error}
            </p>
          )}
          <div className="mlib-pick" role="list" aria-label={`Biblioteca de ${noun}`}>
            {!list && !error && <p className="mlib-help">Cargando…</p>}
            {list && list.assets.length === 0 && <p className="mlib-help">No hay {noun} {query ? "que coincidan" : "todavía"}.</p>}
            {list?.assets.map((a) => (
              <div role="listitem" key={a.id}>
                <button type="button" className="mlib-pick-b" onClick={() => onPick(a)}>
                  <span className="mlib-thumb">
                    {a.kind === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.url} alt="" loading="lazy" />
                    ) : (
                      <video src={a.url} preload="metadata" muted playsInline aria-hidden="true" tabIndex={-1} />
                    )}
                  </span>
                  <span className="mlib-pick-n">{a.altEs || a.name}</span>
                  <span className="mlib-pick-m">
                    {[formatBytes(a.size), a.kind === "video" ? formatDuration(a.duration) : a.width && a.height ? `${a.width}×${a.height}` : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </button>
              </div>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
