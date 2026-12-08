"use client";

// Formulario de artículo del blog (nuevo y editar) con el diseño del panel
// (Panel.dc.html, Contenido → Blog): texto a la izquierda; publicación,
// clasificación, portada y vista previa a la derecha. Solo presenta: el
// estado y el guardado viven en cada página.
import type { ReactNode } from "react";
import { Save, Upload, X } from "lucide-react";
import { Field, Spinner } from "@/components/admin/panel/kit";
import { Pill } from "@/components/admin/panel/ui";
import type { BlogCategory } from "@/types/blog";

type Status = "draft" | "published";

export interface BlogPostEditorProps {
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
  busy: boolean;
  submitLabel: string;
  busyLabel: string;
  title: string;
  setTitle: (v: string) => void;
  excerpt: string;
  setExcerpt: (v: string) => void;
  content: string;
  setContent: (v: string) => void;
  categoryId: string;
  setCategoryId: (v: string) => void;
  categories: BlogCategory[];
  tags: string;
  setTags: (v: string) => void;
  status: Status;
  setStatus: (v: Status) => void;
  availableLanguages: string[];
  setAvailableLanguages: (v: string[]) => void;
  /** Bloque de la portada (cambia entre nuevo y editar) */
  imageSlot: ReactNode;
  /** Imagen que se ve en la vista previa */
  previewImage: string | null;
}

export function BlogPostEditor(p: BlogPostEditorProps) {
  const category = p.categories.find((c) => c.id === p.categoryId);
  return (
    <form onSubmit={p.onSubmit} className="pn-bpform">
      <div className="pn-bp-main pn-stack">
        <section className="card pn-stack" aria-labelledby="bp-info">
          <h2 id="bp-info">Información básica</h2>
          <Field label="Título" htmlFor="title" required>
            <input
              id="title"
              className="in"
              value={p.title}
              onChange={(e) => p.setTitle(e.target.value)}
              placeholder="Ej: Cómo cuidar tus joyas de oro"
              required
            />
          </Field>
          <Field label="Extracto" htmlFor="excerpt" hint="Este texto se mostrará en las tarjetas de vista previa">
            <textarea
              id="excerpt"
              className="in"
              value={p.excerpt}
              onChange={(e) => p.setExcerpt(e.target.value)}
              placeholder="Un breve resumen del post (opcional)"
              rows={3}
            />
          </Field>
          <Field label="Contenido" htmlFor="content" required hint="Puedes usar Markdown para dar formato al contenido">
            <textarea
              id="content"
              className="in pn-mono"
              value={p.content}
              onChange={(e) => p.setContent(e.target.value)}
              placeholder="Escribe el contenido completo de tu post aquí..."
              rows={18}
              required
            />
          </Field>
        </section>
      </div>

      <div className="pn-formfoot pn-bp-foot">
        <button type="button" className="btn btn-line" onClick={p.onCancel} disabled={p.busy}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-pri" disabled={p.busy}>
          {p.busy ? <Spinner /> : <Save className="h-4 w-4" aria-hidden="true" />}
          {p.busy ? p.busyLabel : p.submitLabel}
        </button>
      </div>

      <div className="pn-bp-aside pn-stack">
        <section className="card pn-stack" aria-labelledby="bp-pub">
          <h2 id="bp-pub">Publicación</h2>
          <Field label="Estado" htmlFor="status" hint="Los borradores no aparecerán en el blog público">
            <select
              id="status"
              className="in"
              value={p.status}
              onChange={(e) => p.setStatus(e.target.value as Status)}
            >
              <option value="draft">Borrador</option>
              <option value="published">Publicado</option>
            </select>
          </Field>
          <Field label="Idioma" htmlFor="available_languages" hint="El post se mostrará solo en el idioma seleccionado">
            <select
              id="available_languages"
              className="in"
              value={p.availableLanguages[0] || "es"}
              onChange={(e) => {
                const value = e.target.value;
                const languages = value === "es" ? ["es"] : ["en"];
                p.setAvailableLanguages(languages);
              }}
            >
              <option value="es">Español</option>
              <option value="en">Inglés</option>
            </select>
          </Field>
        </section>

        <section className="card pn-stack" aria-labelledby="bp-cls">
          <h2 id="bp-cls">Clasificación</h2>
          <Field label="Categoría" htmlFor="category">
            <select
              id="category"
              className="in"
              value={p.categoryId}
              onChange={(e) => p.setCategoryId(e.target.value)}
            >
              <option value="" disabled={p.categoryId !== ""}>
                Selecciona una categoría
              </option>
              {p.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Etiquetas" htmlFor="tags" hint="Separa las etiquetas con comas">
            <input
              id="tags"
              className="in"
              value={p.tags}
              onChange={(e) => p.setTags(e.target.value)}
              placeholder="oro, cuidados, limpieza"
            />
          </Field>
        </section>

        <section className="card pn-stack" aria-labelledby="bp-img">
          <h2 id="bp-img">Imagen destacada</h2>
          {p.imageSlot}
        </section>

        <div>
          <div className="eyebrow" style={{ marginBottom: 6 }}>
            Vista previa
          </div>
          <div className="card pn-bpv">
            <div className="pn-bpv-img">
              {p.previewImage && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.previewImage} alt="" />
              )}
            </div>
            <div className="pn-bpv-b">
              <div className="pn-actions" style={{ marginBottom: 6 }}>
                <Pill tone={p.status === "published" ? "ok" : "warn"}>
                  {p.status === "published" ? "Publicado" : "Borrador"}
                </Pill>
                {category && <Pill tone="mute">{category.name}</Pill>}
              </div>
              <h3>{p.title.trim() || "Título del artículo"}</h3>
              <p>{p.excerpt.trim() || "El extracto aparece aquí."}</p>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}

/** Zona para elegir la imagen destacada (input de archivo con etiqueta). */
export function BlogImageDrop({ onChange }: { onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <label htmlFor="featured-image" className="pn-drop">
      <Upload className="h-6 w-6" aria-hidden="true" />
      <span>
        <strong>Clic para subir</strong> una imagen
      </span>
      <span className="pn-hint" style={{ margin: 0 }}>
        PNG, JPG, WEBP (máx. 5 MB)
      </span>
      <input id="featured-image" type="file" accept="image/*" onChange={onChange} />
    </label>
  );
}

/** Imagen elegida o actual con botón para quitarla. */
export function BlogImageShown({
  src,
  caption,
  onRemove,
  removeLabel,
}: {
  src: string;
  caption?: ReactNode;
  onRemove: () => void;
  removeLabel: string;
}) {
  return (
    <div className="pn-stack" style={{ gap: 6 }}>
      {caption && <p className="pn-note">{caption}</p>}
      <div className="pn-media">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={typeof caption === "string" ? caption : "Imagen destacada"} />
        <button type="button" className="btn btn-red btn-sm btn-icon pn-media-x" onClick={onRemove} aria-label={removeLabel}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
