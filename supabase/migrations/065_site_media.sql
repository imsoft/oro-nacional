-- ============================================
-- 065: Fotos, enlaces y referencias editables desde la página
-- (rediseño 2026, «Editar en la página» y Contenido → «Referencias»)
-- ============================================
-- Correr DESPUÉS de 063_site_content.sql.
--
-- site_media guarda, por espacio de la página (p. ej. home.hero.main o
-- about.visit.cta), la foto o el enlace publicado y el borrador. Sin fila, la
-- página usa la foto o el enlace del código (src/lib/site-content/media.ts).
--
-- site_references guarda las referencias de clientes de Nosotros (captura,
-- estrellas, nombre, etiqueta, texto y texto alternativo en es/en, orden y
-- visibilidad), también con borrador y publicado. Se siembran las 5 del
-- diseño para que el sitio se vea igual que antes.
--
-- «Publicar cambios» y «Descartar» llaman a publish_site_content() /
-- discard_site_content() (063) y después a publish_site_media() /
-- discard_site_media() (esta migración).
--
-- El panel escribe por /api/admin/site-content/*, que verifica el rol en el
-- servidor y usa el service role. Las políticas de admin quedan por si se
-- escribe con la sesión del navegador.
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT: el SQL Editor de Supabase
-- reparte las instrucciones entre conexiones distintas.

-- ---------- Fotos y enlaces ----------
CREATE TABLE IF NOT EXISTS public.site_media (
  -- Espacio de la página (registro en src/lib/site-content/media.ts)
  slot TEXT PRIMARY KEY CHECK (slot ~ '^[a-z][a-z0-9_.-]{0,79}$'),
  kind TEXT NOT NULL CHECK (kind IN ('image', 'link')),
  -- Foto: {"src": "...", "y": 0-100}; enlace: {"href": "..."}. NULL = el del código
  published JSONB CHECK (published IS NULL OR jsonb_typeof(published) = 'object'),
  -- Borrador pendiente; si draft_pending y draft es NULL, el borrador es
  -- «volver a la foto o al enlace original»
  draft JSONB CHECK (draft IS NULL OR jsonb_typeof(draft) = 'object'),
  draft_pending BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS site_media_pending_idx
  ON public.site_media (draft_pending) WHERE draft_pending;

-- ---------- Referencias de clientes ----------
CREATE TABLE IF NOT EXISTS public.site_references (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- {"img", "y", "fit", "stars" (0-5; 0 = sin estrellas), "visible", "sort",
  --  "es": {"tag", "title", "text", "alt"}, "en": {...}}. NULL = aún no se publica
  published JSONB CHECK (published IS NULL OR jsonb_typeof(published) = 'object'),
  -- Borrador pendiente; si draft_pending y draft es NULL, el borrador es «quitarla»
  draft JSONB CHECK (draft IS NULL OR jsonb_typeof(draft) = 'object'),
  draft_pending BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS site_references_pending_idx
  ON public.site_references (draft_pending) WHERE draft_pending;

-- ---------- RLS ----------
ALTER TABLE public.site_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_references ENABLE ROW LEVEL SECURITY;

-- El público solo lee lo publicado: filas publicadas y, por columna, sin
-- acceso a los borradores.
REVOKE SELECT ON public.site_media FROM anon, authenticated;
GRANT SELECT (slot, kind, published) ON public.site_media TO anon, authenticated;
REVOKE SELECT ON public.site_references FROM anon, authenticated;
GRANT SELECT (id, published) ON public.site_references TO anon, authenticated;

DROP POLICY IF EXISTS "site_media_public_read" ON public.site_media;
CREATE POLICY "site_media_public_read" ON public.site_media
  FOR SELECT TO anon, authenticated
  USING (published IS NOT NULL);

DROP POLICY IF EXISTS "site_references_public_read" ON public.site_references;
CREATE POLICY "site_references_public_read" ON public.site_references
  FOR SELECT TO anon, authenticated
  USING (published IS NOT NULL);

-- Solo el admin escribe (y lee los borradores)
DROP POLICY IF EXISTS "site_media_admin_all" ON public.site_media;
CREATE POLICY "site_media_admin_all" ON public.site_media
  FOR ALL TO authenticated
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

DROP POLICY IF EXISTS "site_references_admin_all" ON public.site_references;
CREATE POLICY "site_references_admin_all" ON public.site_references
  FOR ALL TO authenticated
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

GRANT INSERT, UPDATE, DELETE ON public.site_media TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.site_references TO authenticated;

-- ---------- Referencias del diseño (solo si la tabla está vacía) ----------
INSERT INTO public.site_references (published, published_at)
SELECT v.data, now()
  FROM (VALUES
    ('{"img": "/rediseno/nosotros/ref-caja.jpg", "y": 55, "fit": false, "stars": 5, "visible": true, "sort": 10,
       "es": {"tag": "Clienta", "title": "Paola L.", "text": "“Ya me llegó, todo bien. ¡Muy bien empaquetado!”", "alt": "Caja de Oro Nacional empacada con la tarjeta Gracias por tu compra"},
       "en": {"tag": "Customer", "title": "Paola L.", "text": "“It arrived, all good. Very well packaged!”", "alt": "Oro Nacional box packed with the Thank you for your purchase card"}}'::jsonb),
    ('{"img": "/rediseno/nosotros/ref-gracias.jpg", "y": 50, "fit": false, "stars": 0, "visible": true, "sort": 20,
       "es": {"tag": "Empaque", "title": "Entrega especial", "text": "Cada pedido lleva su tarjeta de agradecimiento y empaque cuidado.", "alt": "Pedido empacado con la tarjeta Gracias por tu compra"},
       "en": {"tag": "Packaging", "title": "Special delivery", "text": "Every order comes with a thank-you card and careful packaging.", "alt": "Order packed with the Thank you for your purchase card"}}'::jsonb),
    ('{"img": "/rediseno/nosotros/ref-envio.jpg", "y": 40, "fit": false, "stars": 0, "visible": true, "sort": 30,
       "es": {"tag": "Envíos", "title": "Así salen nuestros pedidos", "text": "Con su guía y su empaque, rumbo a todo México.", "alt": "Paquete listo para envío por paquetería"},
       "en": {"tag": "Shipping", "title": "How our orders ship", "text": "With tracking and proper packaging, headed all over Mexico.", "alt": "Package ready to ship by courier"}}'::jsonb),
    ('{"img": "/rediseno/nosotros/chat-entrega.jpg", "y": 50, "fit": true, "stars": 0, "visible": true, "sort": 40,
       "es": {"tag": "Conversación real", "title": "Entrega confirmada", "text": "La clienta avisa que su pedido llegó bien empaquetado.", "alt": "Chat: la clienta confirma que su pedido llegó"},
       "en": {"tag": "Real conversation", "title": "Delivery confirmed", "text": "The customer lets us know her order arrived well packaged.", "alt": "Chat: the customer confirms her order arrived"}}'::jsonb),
    ('{"img": "/rediseno/nosotros/chat-pago.jpg", "y": 50, "fit": true, "stars": 0, "visible": true, "sort": 50,
       "es": {"tag": "Conversación real", "title": "Compra y descuento", "text": "El descuento ya viene incluido y el pago se confirma por transferencia.", "alt": "Chat: compra con descuento incluido"},
       "en": {"tag": "Real conversation", "title": "Purchase and discount", "text": "The discount is already included and payment is confirmed by bank transfer.", "alt": "Chat: purchase with the discount included"}}'::jsonb)
  ) AS v(data)
 WHERE NOT EXISTS (SELECT 1 FROM public.site_references);

-- ---------- Publicar y descartar (junto con los textos de 063) ----------
CREATE OR REPLACE FUNCTION public.publish_site_media(p_user UUID DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  n_media INTEGER;
  n_refs INTEGER;
BEGIN
  UPDATE public.site_media
     SET published = draft,
         draft = NULL,
         draft_pending = false,
         published_at = now(),
         updated_at = now(),
         updated_by = COALESCE(p_user, updated_by)
   WHERE draft_pending;
  GET DIAGNOSTICS n_media = ROW_COUNT;

  -- Fotos y enlaces que volvieron al original: ya no hacen falta
  DELETE FROM public.site_media
   WHERE published IS NULL AND NOT draft_pending;

  UPDATE public.site_references
     SET published = draft,
         draft = NULL,
         draft_pending = false,
         published_at = now(),
         updated_at = now(),
         updated_by = COALESCE(p_user, updated_by)
   WHERE draft_pending;
  GET DIAGNOSTICS n_refs = ROW_COUNT;

  -- Referencias quitadas
  DELETE FROM public.site_references
   WHERE published IS NULL AND NOT draft_pending;

  RETURN n_media + n_refs;
END;
$$;

CREATE OR REPLACE FUNCTION public.discard_site_media()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  n_media INTEGER;
  n_refs INTEGER;
BEGIN
  UPDATE public.site_media
     SET draft = NULL, draft_pending = false, updated_at = now()
   WHERE draft_pending;
  GET DIAGNOSTICS n_media = ROW_COUNT;

  DELETE FROM public.site_media
   WHERE published IS NULL AND NOT draft_pending;

  UPDATE public.site_references
     SET draft = NULL, draft_pending = false, updated_at = now()
   WHERE draft_pending;
  GET DIAGNOSTICS n_refs = ROW_COUNT;

  -- Referencias nuevas que nunca se publicaron
  DELETE FROM public.site_references
   WHERE published IS NULL AND NOT draft_pending;

  RETURN n_media + n_refs;
END;
$$;

-- Las funciones solo las llama el servidor (service role) desde /api/admin/site-content
REVOKE ALL ON FUNCTION public.publish_site_media(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_site_media(UUID) TO service_role;
REVOKE ALL ON FUNCTION public.discard_site_media() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.discard_site_media() TO service_role;
