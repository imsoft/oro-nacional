-- ============================================================================
-- 071 · Activar RLS en las tablas del catálogo de productos
-- ============================================================================
-- La revisión de la base real (diciembre 2026) encontró que estas tablas
-- tienen políticas («Only admins can ...», «Anyone can view ...») pero con
-- RLS DESACTIVADO, así que las políticas no se aplicaban y cualquiera con la
-- llave pública del sitio (anon) podía crear, editar y borrar filas:
--
--   product_categories, product_images, product_sizes, product_specifications
--
-- El caso más grave es product_sizes: guarda el precio y las existencias de
-- cada talla, y el checkout cobra con esos precios.
--
-- Al activar RLS entran en vigor las políticas que ya existen:
--   - Lectura pública: categorías (todas) y tallas/imágenes/especificaciones
--     de productos activos (los admins ven también las de inactivos).
--   - Escritura: solo admins.
-- Aquí se agregan además políticas de admin con is_store_admin() (053) por si
-- alguna de las existentes faltara, y una lectura pública de categorías.
--
-- Las rutas del servidor que usan service role (checkout, pedidos, webhook)
-- no se ven afectadas: el service role ignora RLS.
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT.
-- ============================================================================

ALTER TABLE public.product_categories     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_sizes          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_specifications ENABLE ROW LEVEL SECURITY;

-- Admin: todo (complementa las políticas existentes)
DROP POLICY IF EXISTS "product_categories_admin_all" ON public.product_categories;
CREATE POLICY "product_categories_admin_all" ON public.product_categories
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

DROP POLICY IF EXISTS "product_images_admin_all" ON public.product_images;
CREATE POLICY "product_images_admin_all" ON public.product_images
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

DROP POLICY IF EXISTS "product_sizes_admin_all" ON public.product_sizes;
CREATE POLICY "product_sizes_admin_all" ON public.product_sizes
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

DROP POLICY IF EXISTS "product_specifications_admin_all" ON public.product_specifications;
CREATE POLICY "product_specifications_admin_all" ON public.product_specifications
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

-- Lectura pública de categorías (ya existe «Anyone can view categories»; se asegura)
DROP POLICY IF EXISTS "Anyone can view categories" ON public.product_categories;
CREATE POLICY "Anyone can view categories" ON public.product_categories
  FOR SELECT USING (true);

-- ============================================================================
-- Comprobación (correr aparte): tablas del esquema public SIN RLS.
-- No debería devolver filas.
--
-- SELECT c.relname
-- FROM pg_class c
-- WHERE c.relnamespace = 'public'::regnamespace
--   AND c.relkind = 'r'
--   AND NOT c.relrowsecurity
-- ORDER BY 1;
-- ============================================================================
