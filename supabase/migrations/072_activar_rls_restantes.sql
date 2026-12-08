-- ============================================================================
-- 072 · Activar RLS en las tablas que quedaban sin él
-- ============================================================================
-- Después de la 071, esta consulta en la base real (diciembre 2026)
--   select relname from pg_class
--   where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;
-- devolvió 8 tablas. Sin RLS, cualquiera con la llave pública del sitio
-- (anon) podía leer y modificar todo su contenido:
--
--   contact_messages  nombre, correo, teléfono y mensaje de cada contacto
--   user_addresses    direcciones de envío de los clientes
--   user_profiles     tabla antigua (el sitio no la usa)
--   site_settings     tabla antigua (el sitio no la usa; get_public_settings
--                     es SECURITY DEFINER y sigue funcionando)
--   blog_posts, blog_categories, blog_tags, blog_post_tags
--
-- Aquí se activa RLS y se dejan las políticas correctas en cada una:
--   - Admin (is_store_admin(), de la 053): todo.
--   - Público: solo lo que el sitio muestra (blog publicado, categorías,
--     etiquetas) y crear un mensaje de contacto con límites de largo.
--   - Cada cliente: sus propias direcciones y sus propios mensajes.
--
-- El service role (rutas del servidor) ignora RLS: no se ve afectado.
-- Se puede correr más de una vez. Sin BEGIN/COMMIT.
-- ============================================================================

-- 1. Blog --------------------------------------------------------------------
ALTER TABLE public.blog_posts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blog_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blog_tags       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blog_post_tags  ENABLE ROW LEVEL SECURITY;

-- La política original de la 019 dejaba ver borradores a cualquier usuario
-- con sesión («status = 'published' OR auth.uid() IS NOT NULL»).
DROP POLICY IF EXISTS "Cualquiera puede ver posts publicados" ON public.blog_posts;
CREATE POLICY "Cualquiera puede ver posts publicados" ON public.blog_posts
  FOR SELECT USING (status = 'published');

DROP POLICY IF EXISTS "blog_posts_admin_all" ON public.blog_posts;
CREATE POLICY "blog_posts_admin_all" ON public.blog_posts
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

DROP POLICY IF EXISTS "Cualquiera puede ver categorías" ON public.blog_categories;
CREATE POLICY "Cualquiera puede ver categorías" ON public.blog_categories
  FOR SELECT USING (true);
DROP POLICY IF EXISTS "blog_categories_admin_all" ON public.blog_categories;
CREATE POLICY "blog_categories_admin_all" ON public.blog_categories
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

DROP POLICY IF EXISTS "Cualquiera puede ver etiquetas" ON public.blog_tags;
CREATE POLICY "Cualquiera puede ver etiquetas" ON public.blog_tags
  FOR SELECT USING (true);
DROP POLICY IF EXISTS "blog_tags_admin_all" ON public.blog_tags;
CREATE POLICY "blog_tags_admin_all" ON public.blog_tags
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

DROP POLICY IF EXISTS "Cualquiera puede ver relación post-tags" ON public.blog_post_tags;
CREATE POLICY "Cualquiera puede ver relación post-tags" ON public.blog_post_tags
  FOR SELECT USING (true);
DROP POLICY IF EXISTS "blog_post_tags_admin_all" ON public.blog_post_tags;
CREATE POLICY "blog_post_tags_admin_all" ON public.blog_post_tags
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

-- 2. Mensajes de contacto ----------------------------------------------------
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

-- Crear: cualquiera, pero solo como mensaje nuevo, a su nombre o anónimo y
-- con largos máximos (los mismos que el formulario).
DROP POLICY IF EXISTS "Anyone can insert contact messages" ON public.contact_messages;
CREATE POLICY "Anyone can insert contact messages" ON public.contact_messages
  FOR INSERT
  WITH CHECK (
    (user_id IS NULL OR user_id = auth.uid())
    AND coalesce(status, 'pending') = 'pending'
    AND admin_notes IS NULL
    AND char_length(name) BETWEEN 1 AND 120
    AND char_length(email) BETWEEN 3 AND 254
    AND char_length(coalesce(phone, '')) <= 30
    AND char_length(subject) BETWEEN 1 AND 200
    AND char_length(message) BETWEEN 1 AND 5000
  );

DROP POLICY IF EXISTS "Users can view their own messages" ON public.contact_messages;
CREATE POLICY "Users can view their own messages" ON public.contact_messages
  FOR SELECT USING (user_id IS NOT NULL AND auth.uid() = user_id);

DROP POLICY IF EXISTS "contact_messages_admin_all" ON public.contact_messages;
CREATE POLICY "contact_messages_admin_all" ON public.contact_messages
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

-- 3. Direcciones de clientes -------------------------------------------------
ALTER TABLE public.user_addresses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own addresses" ON public.user_addresses;
CREATE POLICY "Users can view their own addresses" ON public.user_addresses
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own addresses" ON public.user_addresses;
CREATE POLICY "Users can insert their own addresses" ON public.user_addresses
  FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own addresses" ON public.user_addresses;
CREATE POLICY "Users can update their own addresses" ON public.user_addresses
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete their own addresses" ON public.user_addresses;
CREATE POLICY "Users can delete their own addresses" ON public.user_addresses
  FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_addresses_admin_read" ON public.user_addresses;
CREATE POLICY "user_addresses_admin_read" ON public.user_addresses
  FOR SELECT USING (public.is_store_admin());

-- 4. Tablas antiguas que el sitio no usa -------------------------------------
-- Solo admin. A user_profiles se le deja además escribir al rol de Supabase
-- Auth, por si algún trigger antiguo de registro todavía inserta ahí y no es
-- SECURITY DEFINER (así el registro de clientes no se rompe).
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "site_settings_admin_all" ON public.site_settings;
CREATE POLICY "site_settings_admin_all" ON public.site_settings
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "user_profiles_admin_all" ON public.user_profiles;
CREATE POLICY "user_profiles_admin_all" ON public.user_profiles
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    EXECUTE 'DROP POLICY IF EXISTS "user_profiles_auth_admin" ON public.user_profiles';
    EXECUTE 'CREATE POLICY "user_profiles_auth_admin" ON public.user_profiles
             FOR ALL TO supabase_auth_admin USING (true) WITH CHECK (true)';
  END IF;
END $$;

-- ============================================================================
-- Comprobación (correr aparte): no debe devolver filas.
--
-- SELECT relname FROM pg_class
-- WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT relrowsecurity
-- ORDER BY 1;
-- ============================================================================
