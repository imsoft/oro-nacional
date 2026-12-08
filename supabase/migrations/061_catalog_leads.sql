-- ============================================
-- 061: Prospectos «Avísame» del catálogo (rediseño 2026)
-- ============================================
-- En la pestaña «Próximos modelos» el cliente deja su nombre y su WhatsApp para
-- que le avisen cuando lleguen los modelos nuevos. El formulario escribe por la
-- ruta /api/catalog/avisame con el service role; el panel (etapa 4) los lista.
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT: el SQL Editor de Supabase
-- reparte las instrucciones entre conexiones distintas.

CREATE TABLE IF NOT EXISTS public.catalog_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  -- 10 dígitos (México) o con lada internacional; solo dígitos
  phone TEXT NOT NULL CHECK (phone ~ '^[0-9]{10,15}$'),
  source TEXT NOT NULL DEFAULT 'proximos' CHECK (source IN ('proximos')),
  locale TEXT NOT NULL DEFAULT 'es' CHECK (locale IN ('es', 'en')),
  -- nuevo → contactado → descartado (lo cambia el admin en el panel)
  status TEXT NOT NULL DEFAULT 'nuevo' CHECK (status IN ('nuevo', 'contactado', 'descartado')),
  notes TEXT,
  -- Veces que la misma persona volvió a pedir el aviso
  requests INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Un registro por teléfono y origen: si repite, se actualiza el nombre
CREATE UNIQUE INDEX IF NOT EXISTS catalog_leads_phone_source_key
  ON public.catalog_leads (phone, source);
CREATE INDEX IF NOT EXISTS catalog_leads_created_at_idx
  ON public.catalog_leads (created_at DESC);

ALTER TABLE public.catalog_leads ENABLE ROW LEVEL SECURITY;

-- Solo el admin lee y edita. El público no tiene acceso directo: escribe la
-- ruta de API con el service role, que valida los datos.
DROP POLICY IF EXISTS "catalog_leads_admin_all" ON public.catalog_leads;
CREATE POLICY "catalog_leads_admin_all" ON public.catalog_leads
  FOR ALL TO authenticated
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

-- Alta o repetición de un prospecto en una sola instrucción atómica
CREATE OR REPLACE FUNCTION public.upsert_catalog_lead(
  p_name TEXT,
  p_phone TEXT,
  p_source TEXT DEFAULT 'proximos',
  p_locale TEXT DEFAULT 'es'
) RETURNS UUID
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  INSERT INTO public.catalog_leads (name, phone, source, locale)
  VALUES (p_name, p_phone, p_source, p_locale)
  ON CONFLICT (phone, source) DO UPDATE
    SET name = EXCLUDED.name,
        locale = EXCLUDED.locale,
        requests = public.catalog_leads.requests + 1,
        updated_at = now()
  RETURNING id;
$$;

-- La función solo la llama el servidor (service role)
REVOKE ALL ON FUNCTION public.upsert_catalog_lead(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_catalog_lead(TEXT, TEXT, TEXT, TEXT) TO service_role;
