// Respuesta de GET /api/admin/site-content (panel y modo edición).
import type { SitePage, StoredSections } from "./sections";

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

export interface SiteContentState {
  /** false si la migración 063 aún no se corre */
  available: boolean;
  texts: SiteTextRow[];
  sections: SiteSectionsRow[];
  /** Cambios sin publicar (textos + páginas con orden en borrador) */
  pending: number;
}
