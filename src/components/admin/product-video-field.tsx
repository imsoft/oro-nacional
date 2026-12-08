"use client";

// Campo «Video del producto» (migración 069): enlace de YouTube o Vimeo o un
// video de la biblioteca de medios. Aparece al final de la galería de la ficha.
import { useState } from "react";
import { Field } from "@/components/admin/panel/kit";
import { MediaPicker } from "@/components/admin/media/media-picker";
import { normalizeProductVideo } from "@/lib/media/product-video";
import { parseVideoUrl, videoEmbedUrl, videoLabel } from "@/lib/media/video";

export function ProductVideoField({
  value,
  onChange,
  available,
}: {
  value: string;
  onChange: (value: string) => void;
  /** false si falta la migración 069 */
  available: boolean;
}) {
  const [picker, setPicker] = useState(false);
  const check = normalizeProductVideo(value);
  const parsed = value.trim() ? parseVideoUrl(value) : null;
  const embed = parsed ? videoEmbedUrl(parsed) : null;

  if (!available) {
    return (
      <p className="pn-hint" role="status">
        Para agregar video a los productos falta correr la migración <code>069_media_library.sql</code> en Supabase.
      </p>
    );
  }

  return (
    <div className="pn-stack">
      <Field
        label="Video (opcional)"
        htmlFor="pf-video"
        hint="Pega el enlace de YouTube o Vimeo, o elige un video MP4/WebM de la biblioteca (hasta 50 MB). Sale al final de las fotos."
        error={!check.ok ? check.error : undefined}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <input
            id="pf-video"
            className="in"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://youtu.be/…"
            value={value}
            aria-invalid={!check.ok}
            onChange={(e) => onChange(e.target.value)}
            style={{ flex: "1 1 260px", minWidth: 0 }}
          />
          <button type="button" className="btn btn-line" onClick={() => setPicker(true)}>
            Elegir de la biblioteca
          </button>
          {value && (
            <button type="button" className="btn btn-line" onClick={() => onChange("")}>
              Quitar
            </button>
          )}
        </div>
      </Field>
      {parsed && (
        <div style={{ maxWidth: 420 }}>
          <p className="pn-hint" style={{ marginTop: 0 }}>
            {videoLabel(parsed)}
          </p>
          <div style={{ position: "relative", aspectRatio: "16 / 9", background: "#1B1515", borderRadius: 10, overflow: "hidden" }}>
            {parsed.provider === "file" ? (
              <video
                src={parsed.src}
                controls
                preload="metadata"
                playsInline
                aria-label="Vista previa del video"
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }}
              />
            ) : (
              embed && (
                <iframe
                  src={embed}
                  title="Vista previa del video"
                  loading="lazy"
                  allow="encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
                />
              )
            )}
          </div>
        </div>
      )}
      {picker && (
        <MediaPicker
          open
          kind="video"
          onClose={() => setPicker(false)}
          onPick={(asset) => {
            onChange(asset.url);
            setPicker(false);
          }}
        />
      )}
    </div>
  );
}
