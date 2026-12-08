-- ============================================
-- 069: Biblioteca de medios y video
-- (rediseño 2026: /admin/medios, «Elegir de la biblioteca» y videos)
-- ============================================
-- Correr DESPUÉS de 065_site_media.sql.
--
-- 1. media_assets: cada foto o video subido desde el panel o la página
--    (bucket, ruta, tipo, mime, tamaño, ancho/alto o duración, texto
--    alternativo es/en, nombre original, fecha y quién lo subió). Solo admin.
--    El panel la lee y escribe por /api/admin/media (service role tras
--    verificar el rol en el servidor); las políticas quedan por si se usa la
--    sesión del navegador.
-- 2. site_media.kind admite 'video': los espacios «<foto>.video» (p. ej.
--    home.hero.main.video) guardan {"provider": "file", "src": URL de
--    Storage} o {"provider": "youtube" | "vimeo", "id": ...}.
-- 3. products.video_url: video opcional del producto (enlace de YouTube o
--    Vimeo, o URL de un archivo de la biblioteca).
-- 4. Respaldo: registra lo que ya está en Storage (carpetas sitio/ y
--    broqueles/ del bucket product-images) y las fotos subidas que usa
--    site_media.
--
-- Sin esta migración el sitio se ve igual: no hay videos, la biblioteca
-- muestra los archivos de Storage sin datos y el panel avisa que falta.
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT: el SQL Editor de Supabase
-- reparte las instrucciones entre conexiones distintas.

-- ---------- 1. Biblioteca ----------
CREATE TABLE IF NOT EXISTS public.media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket TEXT NOT NULL DEFAULT 'product-images' CHECK (bucket ~ '^[a-z0-9_-]{1,63}$'),
  -- Ruta dentro del bucket (sitio/123-abc-foto.jpg)
  path TEXT NOT NULL CHECK (char_length(path) BETWEEN 1 AND 300 AND path !~ '\.\.' AND path !~ '^/'),
  kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
  mime TEXT CHECK (mime IS NULL OR char_length(mime) <= 100),
  size_bytes BIGINT CHECK (size_bytes IS NULL OR size_bytes >= 0),
  width INTEGER CHECK (width IS NULL OR width > 0),
  height INTEGER CHECK (height IS NULL OR height > 0),
  duration_seconds NUMERIC(10, 2) CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  alt_es TEXT CHECK (alt_es IS NULL OR char_length(alt_es) <= 300),
  alt_en TEXT CHECK (alt_en IS NULL OR char_length(alt_en) <= 300),
  original_name TEXT CHECK (original_name IS NULL OR char_length(original_name) <= 200),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT media_assets_bucket_path_key UNIQUE (bucket, path)
);

CREATE INDEX IF NOT EXISTS media_assets_kind_created_idx
  ON public.media_assets (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS media_assets_created_idx
  ON public.media_assets (created_at DESC);

ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;

-- Nadie fuera del admin la lee (las URL públicas de Storage no dependen de esta tabla)
REVOKE ALL ON public.media_assets FROM anon;
REVOKE ALL ON public.media_assets FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.media_assets TO authenticated;
GRANT ALL ON public.media_assets TO service_role;

DROP POLICY IF EXISTS "media_assets_admin_all" ON public.media_assets;
CREATE POLICY "media_assets_admin_all" ON public.media_assets
  FOR ALL TO authenticated
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

-- ---------- 2. Video en los espacios de la página ----------
-- 065 creó el CHECK en línea (kind IN ('image', 'link')); se reemplaza por uno
-- con nombre que también admite 'video'.
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'public.site_media'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%kind%'
  LOOP
    EXECUTE format('ALTER TABLE public.site_media DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.site_media
  ADD CONSTRAINT site_media_kind_check CHECK (kind IN ('image', 'link', 'video'));

-- ---------- 3. Video del producto ----------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS video_url TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.products'::regclass AND conname = 'products_video_url_check'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_video_url_check
      CHECK (video_url IS NULL OR (char_length(video_url) <= 500 AND video_url ~ '^https://'));
  END IF;
END $$;

COMMENT ON COLUMN public.products.video_url IS
  'Video opcional del producto: enlace de YouTube o Vimeo, o URL pública de un video de la biblioteca (media_assets).';

-- ---------- 4. Respaldo de lo que ya existe ----------
-- Archivos de las carpetas del panel en Storage (si el rol puede leer storage.objects)
DO $$
BEGIN
  INSERT INTO public.media_assets (bucket, path, kind, mime, size_bytes, original_name, created_at)
  SELECT o.bucket_id,
         o.name,
         CASE WHEN COALESCE(o.metadata->>'mimetype', '') LIKE 'video/%' OR o.name ~* '\.(mp4|webm)$' THEN 'video' ELSE 'image' END,
         NULLIF(o.metadata->>'mimetype', ''),
         NULLIF(o.metadata->>'size', '')::BIGINT,
         regexp_replace(o.name, '^.*/', ''),
         COALESCE(o.created_at, now())
    FROM storage.objects o
   WHERE o.bucket_id = 'product-images'
     AND (o.name LIKE 'sitio/%' OR o.name LIKE 'broqueles/%')
     AND o.name ~* '\.(jpe?g|png|webp|mp4|webm)$'
     AND o.name !~ '\.\.'
  ON CONFLICT (bucket, path) DO NOTHING;
EXCEPTION WHEN insufficient_privilege OR undefined_table THEN
  RAISE NOTICE 'No se pudo leer storage.objects; se omite el respaldo desde Storage.';
END $$;

-- Fotos subidas que ya usa site_media (publicadas o en borrador)
INSERT INTO public.media_assets (bucket, path, kind, original_name)
SELECT DISTINCT 'product-images',
       regexp_replace(v.src, '^.*/storage/v1/object/public/product-images/', ''),
       'image',
       regexp_replace(v.src, '^.*/', '')
  FROM (
    SELECT published->>'src' AS src FROM public.site_media WHERE kind = 'image'
    UNION
    SELECT draft->>'src' FROM public.site_media WHERE kind = 'image' AND draft IS NOT NULL
  ) v
 WHERE v.src LIKE '%/storage/v1/object/public/product-images/%'
   AND v.src ~* '\.(jpe?g|png|webp)$'
   AND v.src !~ '\.\.'
ON CONFLICT (bucket, path) DO NOTHING;

-- Texto alternativo de respaldo para las capturas de referencias (alt de la referencia)
UPDATE public.media_assets m
   SET alt_es = COALESCE(m.alt_es, NULLIF(r.published->'es'->>'alt', '')),
       alt_en = COALESCE(m.alt_en, NULLIF(r.published->'en'->>'alt', ''))
  FROM public.site_references r
 WHERE r.published->>'img' LIKE '%/storage/v1/object/public/product-images/' || m.path
   AND (m.alt_es IS NULL OR m.alt_en IS NULL);
