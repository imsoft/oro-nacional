-- ============================================
-- 063: Textos del sitio editables en la página y orden de secciones
-- (rediseño 2026, «Editar en la página» y Contenido → «Páginas y orden»)
-- ============================================
-- site_content guarda, por clave de messages/{es,en}.json e idioma, el texto
-- en borrador y el publicado. El sitio pinta messages/*.json con los textos
-- publicados encima (src/i18n/request.ts); el borrador solo lo ve el admin en
-- el modo edición. site_sections guarda el orden y las secciones ocultas de
-- cada página, también con borrador y publicado.
--
-- El panel escribe por /api/admin/site-content, que verifica el rol en el
-- servidor y usa el service role. Las políticas de admin quedan por si se
-- escribe con la sesión del navegador.
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT: el SQL Editor de Supabase
-- reparte las instrucciones entre conexiones distintas.

-- ---------- Textos ----------
CREATE TABLE IF NOT EXISTS public.site_content (
  -- Ruta de la clave en messages/*.json, por ejemplo home.hero.title o
  -- shipping.steps.items.0.title (los arreglos usan el índice)
  key TEXT NOT NULL CHECK (key ~ '^[A-Za-z0-9_.-]+$' AND char_length(key) <= 200),
  locale TEXT NOT NULL CHECK (locale IN ('es', 'en')),
  -- Texto publicado; NULL = el de messages/*.json
  published_value TEXT CHECK (published_value IS NULL OR char_length(published_value) <= 5000),
  -- Borrador pendiente; si draft_pending y draft_value es NULL, el borrador
  -- es «volver al texto original»
  draft_value TEXT CHECK (draft_value IS NULL OR char_length(draft_value) <= 5000),
  draft_pending BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  PRIMARY KEY (key, locale)
);

CREATE INDEX IF NOT EXISTS site_content_pending_idx
  ON public.site_content (draft_pending) WHERE draft_pending;

-- ---------- Orden y visibilidad de secciones ----------
CREATE TABLE IF NOT EXISTS public.site_sections (
  -- Página: home, about, contact, blog (registro en src/lib/site-content/sections.ts)
  page TEXT PRIMARY KEY CHECK (page ~ '^[a-z][a-z0-9_-]{0,39}$'),
  -- {"order": ["hero", "avisos", ...], "hidden": ["promo"]}; NULL = orden del código
  published JSONB,
  -- Borrador pendiente; NULL = sin cambios
  draft JSONB,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

-- ---------- RLS ----------
ALTER TABLE public.site_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_sections ENABLE ROW LEVEL SECURITY;

-- El público solo lee lo publicado: filas con texto publicado y, por columna,
-- sin acceso a los borradores.
REVOKE SELECT ON public.site_content FROM anon, authenticated;
GRANT SELECT (key, locale, published_value) ON public.site_content TO anon, authenticated;
REVOKE SELECT ON public.site_sections FROM anon, authenticated;
GRANT SELECT (page, published) ON public.site_sections TO anon, authenticated;

DROP POLICY IF EXISTS "site_content_public_read" ON public.site_content;
CREATE POLICY "site_content_public_read" ON public.site_content
  FOR SELECT TO anon, authenticated
  USING (published_value IS NOT NULL);

DROP POLICY IF EXISTS "site_sections_public_read" ON public.site_sections;
CREATE POLICY "site_sections_public_read" ON public.site_sections
  FOR SELECT TO anon, authenticated
  USING (published IS NOT NULL);

-- Solo el admin escribe (y lee los borradores)
DROP POLICY IF EXISTS "site_content_admin_all" ON public.site_content;
CREATE POLICY "site_content_admin_all" ON public.site_content
  FOR ALL TO authenticated
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

DROP POLICY IF EXISTS "site_sections_admin_all" ON public.site_sections;
CREATE POLICY "site_sections_admin_all" ON public.site_sections
  FOR ALL TO authenticated
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

GRANT INSERT, UPDATE, DELETE ON public.site_content TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.site_sections TO authenticated;

-- ---------- Publicar y descartar (todo junto, como el botón del diseño) ----------
CREATE OR REPLACE FUNCTION public.publish_site_content(p_user UUID DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  n_texts INTEGER;
  n_sections INTEGER;
BEGIN
  UPDATE public.site_content
     SET published_value = draft_value,
         draft_value = NULL,
         draft_pending = false,
         published_at = now(),
         updated_at = now(),
         updated_by = COALESCE(p_user, updated_by)
   WHERE draft_pending;
  GET DIAGNOSTICS n_texts = ROW_COUNT;

  -- Filas que volvieron al texto original: ya no hacen falta
  DELETE FROM public.site_content
   WHERE published_value IS NULL AND NOT draft_pending;

  UPDATE public.site_sections
     SET published = draft,
         draft = NULL,
         published_at = now(),
         updated_at = now(),
         updated_by = COALESCE(p_user, updated_by)
   WHERE draft IS NOT NULL;
  GET DIAGNOSTICS n_sections = ROW_COUNT;

  RETURN n_texts + n_sections;
END;
$$;

CREATE OR REPLACE FUNCTION public.discard_site_content()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  n_texts INTEGER;
  n_sections INTEGER;
BEGIN
  UPDATE public.site_content
     SET draft_value = NULL, draft_pending = false, updated_at = now()
   WHERE draft_pending;
  GET DIAGNOSTICS n_texts = ROW_COUNT;

  DELETE FROM public.site_content
   WHERE published_value IS NULL AND NOT draft_pending;

  UPDATE public.site_sections
     SET draft = NULL, updated_at = now()
   WHERE draft IS NOT NULL;
  GET DIAGNOSTICS n_sections = ROW_COUNT;

  RETURN n_texts + n_sections;
END;
$$;

-- Las funciones solo las llama el servidor (service role) desde /api/admin/site-content
REVOKE ALL ON FUNCTION public.publish_site_content(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_site_content(UUID) TO service_role;
REVOKE ALL ON FUNCTION public.discard_site_content() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.discard_site_content() TO service_role;
