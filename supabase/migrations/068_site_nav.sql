-- ============================================
-- 068: Menú principal y columnas del pie editables
-- (rediseño 2026, Contenido → «Menú y pie» y «Editar en la página»)
-- ============================================
-- Correr DESPUÉS de 063_site_content.sql y 065_site_media.sql.
--
-- site_nav guarda cada enlace del menú principal (escritorio, barra fija y
-- móvil) y de las columnas del pie: ubicación, etiqueta en es/en, destino
-- (ruta del sitio, https://, mailto:, tel: o pdf:<documento> del catálogo),
-- orden y visibilidad, con borrador y publicado como site_references (065).
--
-- Mientras una ubicación no tenga filas, el sitio pinta los enlaces del código
-- (src/lib/site-content/nav.ts), así que correr esta migración no cambia nada
-- hasta que se publique un cambio.
--
-- «Publicar cambios» y «Descartar» (POST /api/admin/site-content) llaman
-- también a publish_site_nav() / discard_site_nav().
--
-- El panel escribe por /api/admin/site-content/nav, que verifica el rol en el
-- servidor y usa el service role. Las políticas de admin quedan por si se
-- escribe con la sesión del navegador.
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT: el SQL Editor de Supabase
-- reparte las instrucciones entre conexiones distintas.

-- Destino permitido: nada de javascript:, data: ni // (también lo valida el servidor)
CREATE OR REPLACE FUNCTION public.site_nav_valid(p JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT p IS NULL OR (
    jsonb_typeof(p) = 'object'
    AND jsonb_typeof(p -> 'href') = 'string'
    AND char_length(p ->> 'href') <= 500
    AND (p ->> 'href') ~ '^(/([^/]|$)|https://|mailto:|tel:|pdf:[a-z0-9-]+$)'
    AND jsonb_typeof(p -> 'es') = 'string'
    AND jsonb_typeof(p -> 'en') = 'string'
    AND char_length(p ->> 'es') BETWEEN 1 AND 80
    AND char_length(p ->> 'en') BETWEEN 1 AND 80
  )
$$;

CREATE TABLE IF NOT EXISTS public.site_nav (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- header = menú principal; footer.<columna> = columna del pie
  -- (registro en src/lib/site-content/nav.ts)
  location TEXT NOT NULL CHECK (location ~ '^(header|footer\.(shop|company|service|legal))$'),
  -- {"es": "Catálogo", "en": "Catalog", "href": "/catalog", "visible": true, "sort": 10}
  -- NULL = aún no se publica
  published JSONB CHECK (public.site_nav_valid(published)),
  -- Borrador pendiente; si draft_pending y draft es NULL, el borrador es «quitarlo»
  draft JSONB CHECK (public.site_nav_valid(draft)),
  draft_pending BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS site_nav_location_idx ON public.site_nav (location);
CREATE INDEX IF NOT EXISTS site_nav_pending_idx
  ON public.site_nav (draft_pending) WHERE draft_pending;

-- ---------- RLS ----------
ALTER TABLE public.site_nav ENABLE ROW LEVEL SECURITY;

-- El público solo lee lo publicado: filas publicadas y, por columna, sin
-- acceso a los borradores.
REVOKE SELECT ON public.site_nav FROM anon, authenticated;
GRANT SELECT (id, location, published) ON public.site_nav TO anon, authenticated;

DROP POLICY IF EXISTS "site_nav_public_read" ON public.site_nav;
CREATE POLICY "site_nav_public_read" ON public.site_nav
  FOR SELECT TO anon, authenticated
  USING (published IS NOT NULL);

-- Solo el admin escribe (y lee los borradores)
DROP POLICY IF EXISTS "site_nav_admin_all" ON public.site_nav;
CREATE POLICY "site_nav_admin_all" ON public.site_nav
  FOR ALL TO authenticated
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

GRANT INSERT, UPDATE, DELETE ON public.site_nav TO authenticated;

-- ---------- Publicar y descartar (junto con textos, fotos y enlaces) ----------
CREATE OR REPLACE FUNCTION public.publish_site_nav(p_user UUID DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  n_nav INTEGER;
BEGIN
  UPDATE public.site_nav
     SET published = draft,
         draft = NULL,
         draft_pending = false,
         published_at = now(),
         updated_at = now(),
         updated_by = COALESCE(p_user, updated_by)
   WHERE draft_pending;
  GET DIAGNOSTICS n_nav = ROW_COUNT;

  -- Enlaces quitados (si una ubicación se queda sin filas, vuelven los del código)
  DELETE FROM public.site_nav
   WHERE published IS NULL AND NOT draft_pending;

  RETURN n_nav;
END;
$$;

CREATE OR REPLACE FUNCTION public.discard_site_nav()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  n_nav INTEGER;
BEGIN
  UPDATE public.site_nav
     SET draft = NULL, draft_pending = false, updated_at = now()
   WHERE draft_pending;
  GET DIAGNOSTICS n_nav = ROW_COUNT;

  -- Enlaces nuevos que nunca se publicaron
  DELETE FROM public.site_nav
   WHERE published IS NULL AND NOT draft_pending;

  RETURN n_nav;
END;
$$;

-- Las funciones solo las llama el servidor (service role) desde /api/admin/site-content
REVOKE ALL ON FUNCTION public.publish_site_nav(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_site_nav(UUID) TO service_role;
REVOKE ALL ON FUNCTION public.discard_site_nav() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.discard_site_nav() TO service_role;
