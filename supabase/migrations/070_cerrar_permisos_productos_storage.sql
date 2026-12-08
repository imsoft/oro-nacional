-- ============================================================================
-- 070 · Cerrar permisos de productos y de Storage
-- ============================================================================
-- La revisión de pg_policies en la base real (diciembre 2026) encontró:
--
--   1. products tenía políticas creadas desde el panel de Supabase que dejaban
--      a CUALQUIER usuario con sesión (cualquier cliente que se registre)
--      crear, editar y borrar productos:
--        products_insert_authenticated  (WITH CHECK true)
--        products_update_authenticated  (USING true)
--        products_delete_authenticated  (USING true)
--        products_select_authenticated  (veía también los inactivos)
--
--   2. El bucket hero-images conservaba políticas viejas que dejaban a
--      cualquier usuario con sesión subir, reemplazar y borrar archivos:
--        "Authenticated users can upload" / "... can update" / "... can delete"
--      (la 053 borraba otras con nombre parecido, no estas).
--
-- Aquí se quitan y la escritura de products queda solo para admins
-- (is_store_admin(), de la 053). El público sigue leyendo solo los productos
-- activos ("Public can view active products" / products_select_public).
--
-- También se fija search_path en funciones antiguas SECURITY DEFINER.
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT.
-- ============================================================================

-- 1. products --------------------------------------------------------------
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "products_insert_authenticated" ON public.products;
DROP POLICY IF EXISTS "products_update_authenticated" ON public.products;
DROP POLICY IF EXISTS "products_delete_authenticated" ON public.products;
DROP POLICY IF EXISTS "products_select_authenticated" ON public.products;

DROP POLICY IF EXISTS "products_admin_all" ON public.products;
CREATE POLICY "products_admin_all" ON public.products
  FOR ALL
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

-- La lectura pública de activos ya existe (051); se asegura por si faltara.
DROP POLICY IF EXISTS "Public can view active products" ON public.products;
CREATE POLICY "Public can view active products" ON public.products
  FOR SELECT
  USING (is_active = true);

-- 2. Storage: políticas viejas de hero-images --------------------------------
DROP POLICY IF EXISTS "Authenticated users can upload" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete" ON storage.objects;

-- 3. search_path en funciones antiguas ---------------------------------------
DO $$
BEGIN
  IF to_regprocedure('public.get_featured_categories()') IS NOT NULL THEN
    EXECUTE 'ALTER FUNCTION public.get_featured_categories() SET search_path = public';
  END IF;
  IF to_regprocedure('public.get_public_settings()') IS NOT NULL THEN
    EXECUTE 'ALTER FUNCTION public.get_public_settings() SET search_path = public';
  END IF;
  IF to_regprocedure('public.get_setting(text)') IS NOT NULL THEN
    EXECUTE 'ALTER FUNCTION public.get_setting(text) SET search_path = public';
  END IF;
END $$;

-- ============================================================================
-- Comprobación (correr aparte). Lista las políticas de escritura que no
-- exigen ser admin. Las únicas aceptables son las de «su propia fila»
-- (auth.uid() = id / user_id), como profiles o direcciones; products,
-- product_* y storage.objects no deben aparecer.
--
-- SELECT tablename, policyname, cmd, roles, qual, with_check
-- FROM pg_policies
-- WHERE schemaname IN ('public', 'storage')
--   AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
--   AND coalesce(qual, '') NOT ILIKE '%admin%'
--   AND coalesce(with_check, '') NOT ILIKE '%admin%'
-- ORDER BY tablename, policyname;
-- ============================================================================
