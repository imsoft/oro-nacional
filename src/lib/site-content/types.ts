// Respuesta de GET /api/admin/site-content (panel y modo edición).
import type { SitePage, StoredSections } from "./sections";
import type { ImageValue, LinkValue, MediaKind, VideoValue } from "./media";

export interface SiteTextRow {
  key: string;
  locale: "es" | "en";
  /** Texto publicado; null = el de messages/*.json */
  published: string | null;
  /** Borrador; si pending y es null, el borrador es «volver al original» */
  draft: string | null;
  pending: boolean;
}

export interface SiteSectionsRow {
  page: SitePage;
  published: StoredSections;
  /** null = sin cambios pendientes */
  draft: StoredSections | null;
}

/** Foto o enlace guardado de un espacio (migración 065). */
export interface SiteMediaRow {
  slot: string;
  kind: MediaKind;
  /** Publicado; null = el del código */
  published: ImageValue | LinkValue | VideoValue | null;
  /** Borrador; si pending y es null, el borrador es «volver al original» */
  draft: ImageValue | LinkValue | VideoValue | null;
  pending: boolean;
}

export interface SiteContentState {
  /** false si la migración 063 aún no se corre */
  available: boolean;
  /** false si la migración 065 (fotos, enlaces y referencias) aún no se corre */
  mediaAvailable: boolean;
  /** false si la migración 069 (videos en las páginas) aún no se corre */
  videoAvailable: boolean;
  texts: SiteTextRow[];
  sections: SiteSectionsRow[];
  media: SiteMediaRow[];
  /** Referencias con cambios sin publicar */
  referencesPending: number;
  /** false si la migración 068 (menú y pie) aún no se corre */
  navAvailable: boolean;
  /** Enlaces del menú y del pie con cambios sin publicar */
  navPending: number;
  /** Cambios sin publicar (textos + páginas con orden en borrador + fotos, enlaces, referencias, menú y pie) */
  pending: number;
}
