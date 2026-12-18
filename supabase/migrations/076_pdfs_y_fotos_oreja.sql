-- ============================================
-- 076: PDFs propios y fotos en oreja
-- ============================================
-- - Productos › «PDFs del sitio»: el admin puede subir su propio PDF para el
--   catálogo digital, los próximos modelos o cualquier paquete, en español,
--   inglés o ambos. Si hay uno subido, /api/catalogo/pdf/[locale]/[doc] manda
--   ese archivo; si no, sigue armando el PDF automático con el catálogo del día.
-- - Productos › «Fotos en oreja»: una foto real de cada modelo puesto en la
--   oreja. Si existe, el visor «En la oreja» del catálogo la muestra en lugar
--   del dibujo sobre la oreja artificial.
--
-- Los archivos van al bucket product-images (carpetas pdfs/ y broqueles/) con URL
-- firmada desde el panel; nunca pasan por una función de Vercel.
-- Se puede correr más de una vez.

-- ============================================
-- 1. PDFs subidos por el admin
-- ============================================
CREATE TABLE IF NOT EXISTS public.catalog_pdf_uploads (
  -- catalogo-digital, proximos o paquete-N
  doc TEXT NOT NULL CHECK (doc ~ '^(catalogo-digital|proximos|paquete-[1-9][0-9]{0,2})$'),
  locale TEXT NOT NULL CHECK (locale IN ('es', 'en')),
  -- Ruta dentro del bucket product-images (pdfs/...)
  path TEXT NOT NULL CHECK (path ~ '^pdfs/[A-Za-z0-9_.-]+\.pdf$'),
  -- URL pública de Storage
  url TEXT NOT NULL,
  file_name TEXT CHECK (char_length(file_name) <= 200),
  size_bytes INTEGER CHECK (size_bytes IS NULL OR size_bytes >= 0),
  uploaded_by UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (doc, locale)
);

ALTER TABLE public.catalog_pdf_uploads ENABLE ROW LEVEL SECURITY;

-- Los PDF son públicos (cualquiera los descarga del sitio): lectura abierta.
-- Escribir, solo administradores (el panel escribe con service role).
DROP POLICY IF EXISTS catalog_pdf_uploads_public_read ON public.catalog_pdf_uploads;
CREATE POLICY catalog_pdf_uploads_public_read ON public.catalog_pdf_uploads
  FOR SELECT USING (true);

DROP POLICY IF EXISTS catalog_pdf_uploads_admin_all ON public.catalog_pdf_uploads;
CREATE POLICY catalog_pdf_uploads_admin_all ON public.catalog_pdf_uploads
  FOR ALL USING (public.is_store_admin()) WITH CHECK (public.is_store_admin());

-- ============================================
-- 2. Foto en oreja de cada modelo
-- ============================================
ALTER TABLE public.broquel_catalog
  ADD COLUMN IF NOT EXISTS ear_photo_path TEXT CHECK (ear_photo_path IS NULL OR char_length(ear_photo_path) <= 500);

-- La 061 da lectura por columna al público: hay que sumar la nueva
GRANT SELECT (ear_photo_path) ON public.broquel_catalog TO anon, authenticated;

COMMENT ON COLUMN public.broquel_catalog.ear_photo_path IS
  'URL pública de la foto del modelo puesto en la oreja (Productos › Fotos en oreja). NULL = el visor dibuja el broquel sobre la oreja artificial.';
