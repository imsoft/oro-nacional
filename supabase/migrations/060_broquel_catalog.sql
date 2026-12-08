-- Migración 060: Catálogo de broqueles por modelo (rediseño, etapa 1a)
--
-- El rediseño vende broqueles por MODELO y por par, no los productos viejos.
-- Cada modelo ya existe como subcategoría de la categoría interna "Broquel"
-- (internal_subcategories, con su clave en special_code) y sus costos viven en
-- subcategory_broquel_pricing. Esta migración agrega lo que necesitan el
-- catálogo público, la oreja a escala y el panel:
--
--   1. broquel_families: familias (Bola, Bisel redondo, Arracada...) con su
--      orden en "Disponibles" y en "Próximos modelos" y el visor de la oreja.
--   2. broquel_catalog: datos públicos de cada modelo (1:1 con la subcategoría).
--   3. RLS: lectura pública de familias y de modelos no ocultos; escritura
--      solo para administradores (is_store_admin()).
--   4. Siembra de los 105 modelos del diseño del cliente (versión 1796670659):
--      100 disponibles, 3 próximos y 2 ocultos (desactivados en el diseño).
--
-- Los COSTOS no se exponen al público: el precio por par lo calcula el
-- servidor (service role) con la fórmula de calculateBroquelBreakdown y los
-- parámetros generales de broquel_pricing_parameters.
--
-- Idempotente: se puede correr más de una vez. No borra nada.
-- Sin BEGIN/COMMIT a propósito (ver el bloque DO de la siembra).
-- OJO: al volver a correrla, los costos de los modelos del diseño se
-- sobrescriben con los del diseño (oro, merma, mano de obra, piedra, kilataje).
-- Los datos de broquel_catalog NO se sobrescriben si el modelo ya existe (solo
-- se completan las fotos que sigan vacías).


-- ============================================
-- 1. Familias
-- ============================================
CREATE TABLE IF NOT EXISTS public.broquel_families (
  key TEXT PRIMARY KEY,                          -- clave del diseño: BB, BR, BRCO, BA...
  name_es TEXT NOT NULL,
  name_en TEXT,
  sort_disponibles INTEGER NOT NULL DEFAULT 0,   -- orden en la vista "Disponibles"
  sort_proximos INTEGER,                         -- orden en "Próximos modelos" (NULL: al final)
  viewer_shape TEXT CHECK (viewer_shape IN ('bola', 'bisel', 'corazon', 'hongo', 'arracada', 'foto')),
  viewer_default_code TEXT,                      -- modelo que muestra la oreja al abrir la familia
  measure_unit TEXT NOT NULL DEFAULT 'mm' CHECK (measure_unit IN ('mm', 'numero')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.broquel_families IS 'Familias del catálogo de broqueles (rediseño 2026). La familia agrupa modelos en el catálogo y define el visor de la oreja a escala.';
COMMENT ON COLUMN public.broquel_families.viewer_shape IS 'Figura que dibuja la oreja a escala (NULL: la familia no tiene visor de medidas)';
COMMENT ON COLUMN public.broquel_families.measure_unit IS 'mm: medida en milímetros; numero: medida en número (#3), que la oreja toma como milímetros';

-- ============================================
-- 2. Modelos del catálogo
-- ============================================
CREATE TABLE IF NOT EXISTS public.broquel_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subcategory_id UUID NOT NULL UNIQUE REFERENCES public.internal_subcategories(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,                     -- clave del modelo (copia de special_code para lectura pública)
  name_es TEXT NOT NULL,                         -- nombre público, como en el diseño
  name_en TEXT,
  family_key TEXT NOT NULL REFERENCES public.broquel_families(key) ON UPDATE CASCADE,
  status TEXT NOT NULL DEFAULT 'disponible' CHECK (status IN ('disponible', 'proximo', 'oculto')),
  season_label TEXT,                             -- temporada, p. ej. 'Invierno 2026' (opcional)
  measure_label TEXT,                            -- medida tal como se ve en la tarjeta: '3 mm', '#4', 'aprox. 12 mm'
  measure_mm NUMERIC(6, 2),                      -- medida para la oreja a escala (en # se toma como mm)
  measure_approx BOOLEAN NOT NULL DEFAULT false,
  viewer_shape TEXT CHECK (viewer_shape IN ('bola', 'bisel', 'corazon', 'hongo', 'arracada', 'foto')),
  photo_path TEXT,                               -- foto de la tarjeta (ruta pública, p. ej. /rediseno/modelos/BR-2.jpg)
  photo_full_path TEXT,                          -- foto grande para el zoom
  face_photo_path TEXT,                          -- recorte del modelo sobre la oreja (visor 'foto')
  face_width INTEGER,                            -- proporciones del recorte (ancho:alto)
  face_height INTEGER,
  tags TEXT[] NOT NULL DEFAULT '{}',             -- filtros de diseño: Corazón, Con bolitas, Diamantado, Con piedra...
  sort_order INTEGER NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),          -- inventario (etapa 4)
  stock_min INTEGER NOT NULL DEFAULT 0 CHECK (stock_min >= 0),  -- mínimo para alertas (etapa 4)
  sia_price NUMERIC(10, 2),                      -- referencia: "precio de menudeo (SIA)" que trae el diseño; NO se usa para cobrar
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.broquel_catalog IS 'Catálogo público de broqueles por modelo (rediseño 2026). 1:1 con internal_subcategories de la categoría Broquel; los costos siguen en subcategory_broquel_pricing y no son públicos.';
COMMENT ON COLUMN public.broquel_catalog.status IS 'disponible: a la venta; proximo: se muestra sin precio en "Próximos modelos"; oculto: no se muestra';
COMMENT ON COLUMN public.broquel_catalog.sia_price IS 'Precio de menudeo de referencia (SIA) del diseño del cliente. Solo informativo: el precio real sale de la calculadora.';

CREATE INDEX IF NOT EXISTS idx_broquel_catalog_family ON public.broquel_catalog(family_key, sort_order);
CREATE INDEX IF NOT EXISTS idx_broquel_catalog_status ON public.broquel_catalog(status);

-- updated_at automático
CREATE OR REPLACE FUNCTION public.broquel_catalog_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_broquel_families_updated_at ON public.broquel_families;
CREATE TRIGGER trg_broquel_families_updated_at
  BEFORE UPDATE ON public.broquel_families
  FOR EACH ROW EXECUTE FUNCTION public.broquel_catalog_set_updated_at();

DROP TRIGGER IF EXISTS trg_broquel_catalog_updated_at ON public.broquel_catalog;
CREATE TRIGGER trg_broquel_catalog_updated_at
  BEFORE UPDATE ON public.broquel_catalog
  FOR EACH ROW EXECUTE FUNCTION public.broquel_catalog_set_updated_at();

-- ============================================
-- 3. RLS
-- ============================================
ALTER TABLE public.broquel_families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broquel_catalog ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Broquel families are public" ON public.broquel_families;
CREATE POLICY "Broquel families are public"
  ON public.broquel_families FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage broquel families" ON public.broquel_families;
CREATE POLICY "Admins can manage broquel families"
  ON public.broquel_families FOR ALL
  TO authenticated
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

-- El público ve los modelos disponibles y próximos; los ocultos solo el admin
DROP POLICY IF EXISTS "Visible broquel models are public" ON public.broquel_catalog;
CREATE POLICY "Visible broquel models are public"
  ON public.broquel_catalog FOR SELECT
  TO anon, authenticated
  USING (status <> 'oculto' OR public.is_store_admin());

DROP POLICY IF EXISTS "Admins can manage broquel catalog" ON public.broquel_catalog;
CREATE POLICY "Admins can manage broquel catalog"
  ON public.broquel_catalog FOR ALL
  TO authenticated
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

GRANT SELECT ON public.broquel_families TO anon, authenticated;
GRANT SELECT ON public.broquel_catalog TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.broquel_families TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.broquel_catalog TO authenticated;

-- ============================================
-- 4. Siembra: familias del diseño
-- ============================================
-- (clave, nombre es, nombre en, orden disponibles, orden próximos, visor, modelo inicial del visor, unidad)
INSERT INTO public.broquel_families
  (key, name_es, name_en, sort_disponibles, sort_proximos, viewer_shape, viewer_default_code, measure_unit)
VALUES
  ('BB', 'Bola', 'Ball', 10, NULL, 'bola', 'BB-4', 'mm'),
  ('BR', 'Bisel redondo', 'Round bezel', 20, NULL, 'bisel', 'BR-2', 'mm'),
  ('BRCO', 'Bisel de corazón', 'Heart bezel', 30, NULL, 'corazon', 'BR-CO2', 'mm'),
  ('BRB', 'Bisel redondo con bolitas', 'Round bezel with beads', 40, NULL, 'bisel', 'BR-B3', 'numero'),
  ('BRD', 'Bisel diamantado', 'Diamond-cut bezel', 50, NULL, 'bisel', 'BR-D3', 'numero'),
  ('BRO', 'Bisel cuadrado y flor', 'Square and flower bezel', 60, NULL, 'foto', 'BR-CU4', 'numero'),
  ('BRT', 'Bisel trébol', 'Clover bezel', 230, 20, NULL, NULL, 'mm'),
  ('BRDO', 'Bisel dona y doble bisel', 'Donut and double bezel', 240, 30, NULL, NULL, 'mm'),
  ('BRR', 'Recto', 'Straight', 70, NULL, 'bisel', 'BRR-2', 'numero'),
  ('BAB', 'Barril', 'Barrel', 80, 10, 'bisel', 'BAB-2', 'numero'),
  ('BH', 'Hongo', 'Mushroom', 90, NULL, 'hongo', 'BH-2', 'mm'),
  ('BL', 'Luneta de corazón', 'Heart lunette', 100, NULL, 'corazon', 'BL-2', 'numero'),
  ('BA', 'Arracada', 'Hoop', 110, NULL, 'arracada', 'BA-2', 'mm'),
  ('BAD', 'Arracada diamantada', 'Diamond-cut hoop', 120, NULL, 'arracada', 'BA-D2', 'mm'),
  ('BAM', 'Media arracada', 'Half hoop', 130, NULL, 'foto', 'BA-M1', 'mm'),
  ('BF', 'Florentino', 'Florentine', 140, 80, 'foto', 'BF-CR1', 'mm'),
  ('BT', 'Figuras', 'Figures', 150, 70, 'foto', 'BT-CO1', 'mm'),
  ('BD', 'Figuras 3D', '3D figures', 160, 90, NULL, NULL, 'mm'),
  ('BM', 'Mini', 'Mini', 170, 60, NULL, NULL, 'mm'),
  ('BC', 'Corazón y espejo', 'Heart and mirror', 180, 50, NULL, NULL, 'mm'),
  ('BP', 'Perla', 'Pearl', 190, 40, NULL, NULL, 'mm'),
  ('BE', 'Esmaltado', 'Enameled', 200, 100, NULL, NULL, 'mm'),
  ('BCR', 'Cruces', 'Crosses', 210, 110, NULL, NULL, 'mm'),
  ('BN', 'Figuras con piedra', 'Figures with stone', 220, 120, NULL, NULL, 'mm')
ON CONFLICT (key) DO NOTHING;

-- ============================================
-- 5. Siembra: modelos del diseño
-- ============================================
-- Costos tomados del panel del diseño: oro (g a 10K), merma (%), mano de obra y
-- piedra (MXN por par). Con los parámetros actuales dan, por ejemplo,
-- BR-2 = $377, BB-1 = $333, BA-1 = $441, BT-GL1 = $675 y BB-7 = $911 por par.
-- Fotos en public/rediseno: modelos/<CLAVE>.jpg (tarjeta), modelos/<CLAVE>-zoom.jpg
-- (foto grande del zoom) y oreja/<CLAVE>.png (recorte para la oreja a escala).
-- Toda la siembra va en UN solo bloque DO: el SQL Editor de Supabase reparte las
-- instrucciones entre distintas conexiones, así que las tablas de apoyo
-- (temporales) solo funcionan si todo se ejecuta como una sola instrucción.
-- El bloque es atómico: si algo falla, no se guarda nada de la siembra.
DO $seed$
BEGIN

DROP TABLE IF EXISTS _broquel_seed;
CREATE TEMP TABLE _broquel_seed (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  family_key TEXT NOT NULL,
  status TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  measure_label TEXT,
  measure_mm NUMERIC,
  measure_approx BOOLEAN NOT NULL,
  viewer_shape TEXT,
  face_width INTEGER,
  face_height INTEGER,
  tags TEXT[] NOT NULL,
  gold_grams NUMERIC,
  merma NUMERIC,
  labor_cost NUMERIC,
  stone_cost NUMERIC,
  sia_price NUMERIC,
  photo_path TEXT,
  photo_full_path TEXT,
  face_photo_path TEXT
);

INSERT INTO _broquel_seed
  (code, name, family_key, status, sort_order, measure_label, measure_mm, measure_approx, viewer_shape,
   face_width, face_height, tags, gold_grams, merma, labor_cost, stone_cost, sia_price,
   photo_path, photo_full_path, face_photo_path)
VALUES
  ('BB-1', 'Bola #000', 'BB', 'disponible', 10, '2 mm', 2, false, 'bola', NULL, NULL, '{}'::text[], 0.099, 10, 20.34, 0, 278.48, '/rediseno/modelos/BB-1.jpg', '/rediseno/modelos/BB-1-zoom.jpg', NULL),
  ('BB-2', 'Bola #00', 'BB', 'disponible', 20, '2,5 mm', 2.5, false, 'bola', NULL, NULL, '{}'::text[], 0.107, 10, 21.52, 0, 298.44, '/rediseno/modelos/BB-2.jpg', '/rediseno/modelos/BB-2-zoom.jpg', NULL),
  ('BB-3', 'Bola #0', 'BB', 'oculto', 30, '3 mm', 3, false, 'bola', NULL, NULL, '{}'::text[], 0.118, 10, 21.52, 0, 322.64, '/rediseno/modelos/BB-3.jpg', '/rediseno/modelos/BB-3-zoom.jpg', NULL),
  ('BB-4', 'Bola #01', 'BB', 'disponible', 40, '4 mm', 4, false, 'bola', NULL, NULL, '{}'::text[], 0.158, 10, 24.21, 0, 416.02, '/rediseno/modelos/BB-4.jpg', '/rediseno/modelos/BB-4-zoom.jpg', NULL),
  ('BB-5', 'Bola #02', 'BB', 'disponible', 50, '5 mm', 5, false, 'bola', NULL, NULL, '{}'::text[], 0.209, 10, 24.21, 0, 528.22, '/rediseno/modelos/BB-5.jpg', '/rediseno/modelos/BB-5-zoom.jpg', NULL),
  ('BB-6', 'Bola #03', 'BB', 'disponible', 60, '5,5 mm', 5.5, false, 'bola', NULL, NULL, '{}'::text[], 0.23, 10, 26.72, 0, 579.44, '/rediseno/modelos/BB-6.jpg', '/rediseno/modelos/BB-6-zoom.jpg', NULL),
  ('BR-1', 'Bisel redondo #2', 'BR', 'disponible', 70, '2 mm', 2, false, 'bisel', NULL, NULL, '{}'::text[], 0.101, 8, 20.05, 0.2, 278.66, '/rediseno/modelos/BR-1.jpg', '/rediseno/modelos/BR-1-zoom.jpg', NULL),
  ('BR-2', 'Bisel redondo #3', 'BR', 'disponible', 80, '3 mm', 3, false, 'bisel', NULL, NULL, '{}'::text[], 0.1165, 8, 20.05, 0.3, 312.34, '/rediseno/modelos/BR-2.jpg', '/rediseno/modelos/BR-2-zoom.jpg', NULL),
  ('BR-3', 'Bisel redondo #4', 'BR', 'disponible', 90, '4 mm', 4, false, 'bisel', NULL, NULL, '{}'::text[], 0.135, 8, 20.05, 0.8, 353.3, '/rediseno/modelos/BR-3.jpg', '/rediseno/modelos/BR-3-zoom.jpg', NULL),
  ('BR-4', 'Bisel redondo #5', 'BR', 'disponible', 100, '5 mm', 5, false, 'bisel', NULL, NULL, '{}'::text[], 0.16, 8, 20.05, 1, 407.7, '/rediseno/modelos/BR-4.jpg', '/rediseno/modelos/BR-4-zoom.jpg', NULL),
  ('BRR-1', 'Recto #2', 'BRR', 'disponible', 110, '#2', 2, false, 'bisel', NULL, NULL, '{}'::text[], 0.0912, 8, 14.55, 0.2, 246.49, '/rediseno/modelos/BRR-1.jpg', '/rediseno/modelos/BRR-1-zoom.jpg', NULL),
  ('BRR-2', 'Recto #3', 'BRR', 'disponible', 120, '#3', 3, false, 'bisel', NULL, NULL, '{}'::text[], 0.0961, 8, 14.55, 0.3, 257.28, '/rediseno/modelos/BRR-2.jpg', '/rediseno/modelos/BRR-2-zoom.jpg', NULL),
  ('BRR-3', 'Recto #4', 'BRR', 'disponible', 130, '#4', 4, false, 'bisel', NULL, NULL, '{}'::text[], 0.1112, 8, 15.28, 0.62, 291.99, '/rediseno/modelos/BRR-3.jpg', '/rediseno/modelos/BRR-3-zoom.jpg', NULL),
  ('BR-CO1', 'Bisel de corazón #3', 'BRCO', 'disponible', 140, '3 mm', 3, false, 'corazon', NULL, NULL, ARRAY['Corazón']::text[], 0.126, 8, 20.05, 0.8, 333.86, '/rediseno/modelos/BR-CO1.jpg', '/rediseno/modelos/BR-CO1-zoom.jpg', NULL),
  ('BR-CO2', 'Bisel de corazón #4', 'BRCO', 'disponible', 150, '4 mm', 4, false, 'corazon', NULL, NULL, ARRAY['Corazón']::text[], 0.1434, 8, 20.05, 0.9, 371.64, '/rediseno/modelos/BR-CO2.jpg', '/rediseno/modelos/BR-CO2-zoom.jpg', NULL),
  ('BR-CO3', 'Bisel de corazón #5', 'BRCO', 'disponible', 160, '5 mm', 5, false, 'corazon', NULL, NULL, ARRAY['Corazón']::text[], 0.159, 8, 20.05, 1.26, 406.06, '/rediseno/modelos/BR-CO3.jpg', '/rediseno/modelos/BR-CO3-zoom.jpg', NULL),
  ('BR-CO4', 'Bisel de corazón #6', 'BRCO', 'disponible', 170, '6 mm', 6, false, 'corazon', NULL, NULL, ARRAY['Corazón']::text[], 0.19, 8, 20.05, 1.7, 473.9, '/rediseno/modelos/BR-CO4.jpg', '/rediseno/modelos/BR-CO4-zoom.jpg', NULL),
  ('BA-M1', 'Media arracada 1.5 mm', 'BAM', 'disponible', 180, NULL, 12, true, 'foto', 63, 137, '{}'::text[], 0.2287, 8, 23, 5.6, 571.19, '/rediseno/modelos/BA-M1.jpg', '/rediseno/modelos/BA-M1-zoom.jpg', '/rediseno/oreja/BA-M1.png'),
  ('BA-1', 'Arracada 6 mm', 'BA', 'disponible', 190, '6 mm', 6, false, 'arracada', NULL, NULL, '{}'::text[], 0.14, 8, 19.32, 0, 361.04, '/rediseno/modelos/BA-1.jpg', '/rediseno/modelos/BA-1-zoom.jpg', NULL),
  ('BA-2', 'Arracada 9 mm', 'BA', 'disponible', 200, '9 mm', 9, false, 'arracada', NULL, NULL, '{}'::text[], 0.201, 8, 20.95, 0, 496.06, '/rediseno/modelos/BA-2.jpg', '/rediseno/modelos/BA-2-zoom.jpg', NULL),
  ('BA-3', 'Arracada 12 mm', 'BA', 'disponible', 210, '12 mm', 12, false, 'arracada', NULL, NULL, '{}'::text[], 0.267, 8, 22.58, 0, 641.88, '/rediseno/modelos/BA-3.jpg', '/rediseno/modelos/BA-3-zoom.jpg', NULL),
  ('BRR-4', 'Recto #5', 'BRR', 'oculto', 220, '#5', 5, false, 'bisel', NULL, NULL, '{}'::text[], 0.116, 8, 16.01, 1, 304.58, '/rediseno/modelos/BRR-4.jpg', '/rediseno/modelos/BRR-4-zoom.jpg', NULL),
  ('BR-D3', 'Bisel diamantado redondo #4', 'BRD', 'disponible', 230, '#4', 4, false, 'bisel', NULL, NULL, ARRAY['Diamantado']::text[], 0.155, 8, 23.31, 0.62, 402.66, '/rediseno/modelos/BR-D3.jpg', '/rediseno/modelos/BR-D3-zoom.jpg', NULL),
  ('BR-D4', 'Bisel diamantado redondo #5', 'BRD', 'disponible', 240, '#5', 5, false, 'bisel', NULL, NULL, ARRAY['Diamantado']::text[], 0.1887, 8, 23.31, 1, 476.21, '/rediseno/modelos/BR-D4.jpg', '/rediseno/modelos/BR-D4-zoom.jpg', NULL),
  ('BL-1', 'Luneta de corazón #3', 'BL', 'disponible', 250, '#3', 3, false, 'corazon', NULL, NULL, ARRAY['Corazón']::text[], 0.132, 10, 23.52, 0, 357.44, '/rediseno/modelos/BL-1.jpg', '/rediseno/modelos/BL-1-zoom.jpg', NULL),
  ('BL-2', 'Luneta de corazón #4', 'BL', 'disponible', 260, '#4', 4, false, 'corazon', NULL, NULL, ARRAY['Corazón']::text[], 0.162, 10, 24.59, 0, 425.58, '/rediseno/modelos/BL-2.jpg', '/rediseno/modelos/BL-2-zoom.jpg', NULL),
  ('BL-3', 'Luneta de corazón #5', 'BL', 'disponible', 270, '#5', 5, false, 'corazon', NULL, NULL, ARRAY['Corazón']::text[], 0.203, 10, 26.57, 0, 519.74, '/rediseno/modelos/BL-3.jpg', '/rediseno/modelos/BL-3-zoom.jpg', NULL),
  ('BT-GL1', 'Globo liso', 'BT', 'disponible', 280, 'aprox. 6 mm', 6, true, 'foto', 82, 79, '{}'::text[], 0.22, 8, 23.18, 0, 541.56, '/rediseno/modelos/BT-GL1.jpg', '/rediseno/modelos/BT-GL1-zoom.jpg', '/rediseno/oreja/BT-GL1.png'),
  ('BH-3', 'Hongo 5 mm', 'BH', 'disponible', 290, '5 mm', 5, false, 'hongo', NULL, NULL, '{}'::text[], 0.234, 10, 24.57, 0, 583.94, '/rediseno/modelos/BH-3.jpg', '/rediseno/modelos/BH-3-zoom.jpg', NULL),
  ('BH-1', 'Hongo 3 mm', 'BH', 'disponible', 300, '3 mm', 3, false, 'hongo', NULL, NULL, '{}'::text[], 0.1314, 10, 21.52, 0, 352.12, '/rediseno/modelos/BH-1.jpg', '/rediseno/modelos/BH-1-zoom.jpg', NULL),
  ('BH-2', 'Hongo 4 mm', 'BH', 'disponible', 310, '4 mm', 4, false, 'hongo', NULL, NULL, '{}'::text[], 0.1686, 10, 22.59, 0, 436.1, '/rediseno/modelos/BH-2.jpg', '/rediseno/modelos/BH-2-zoom.jpg', NULL),
  ('BB-7', 'Bola #04', 'BB', 'disponible', 320, '6 mm', 6, false, 'bola', NULL, NULL, '{}'::text[], 0.293, 10, 29.77, 0, 724.14, '/rediseno/modelos/BB-7.jpg', '/rediseno/modelos/BB-7-zoom.jpg', NULL),
  ('BT-CO1', 'Cometa tres estrellas', 'BT', 'disponible', 330, 'aprox. 14 mm', 14, true, 'foto', 140, 90, '{}'::text[], 0.158, 8, 16.01, 0, 393.3, '/rediseno/modelos/BT-CO1.jpg', '/rediseno/modelos/BT-CO1-zoom.jpg', '/rediseno/oreja/BT-CO1.png'),
  ('BAB-1', 'Barril bolitas #3', 'BAB', 'disponible', 340, '#3', 3, false, 'bisel', NULL, NULL, ARRAY['Con bolitas']::text[], 0.1421, 8, 23, 0.3, 373.54, '/rediseno/modelos/BAB-1.jpg', '/rediseno/modelos/BAB-1-zoom.jpg', NULL),
  ('BAB-2', 'Barril bolitas #4', 'BAB', 'disponible', 350, '#4', 4, false, 'bisel', NULL, NULL, ARRAY['Con bolitas']::text[], 0.1882, 8, 23, 0.62, 473.75, '/rediseno/modelos/BAB-2.jpg', '/rediseno/modelos/BAB-2-zoom.jpg', NULL),
  ('BAB-3', 'Barril bolitas #5', 'BAB', 'disponible', 360, '#5', 5, false, 'bisel', NULL, NULL, ARRAY['Con bolitas']::text[], 0.2348, 8, 44.83, 1, 618.83, '/rediseno/modelos/BAB-3.jpg', '/rediseno/modelos/BAB-3-zoom.jpg', NULL),
  ('BR-CU4', 'Bisel cuadrado #4', 'BRO', 'disponible', 370, '#4', 4, false, 'foto', 87, 121, '{}'::text[], 0.15, 8, 20.05, 0.58, 385.26, '/rediseno/modelos/BR-CU4.jpg', '/rediseno/modelos/BR-CU4-zoom.jpg', '/rediseno/oreja/BR-CU4.png'),
  ('BR-F2', 'Bisel bolitas flor #4', 'BRO', 'disponible', 380, '#4', 4, false, 'foto', 96, 132, ARRAY['Con bolitas']::text[], 0.1451, 8, 21.74, 1.3, 379.5, '/rediseno/modelos/BR-F2.jpg', '/rediseno/modelos/BR-F2-zoom.jpg', '/rediseno/oreja/BR-F2.png'),
  ('BF-VI2', 'Florentino 3 colores, Virgen de Guadalupe', 'BF', 'disponible', 390, 'aprox. 14 mm', 14, true, 'foto', 136, 187, ARRAY['Florentino']::text[], 0.2518, 8, 22.01, 0, 607.91, '/rediseno/modelos/BF-VI2.jpg', '/rediseno/modelos/BF-VI2-zoom.jpg', '/rediseno/oreja/BF-VI2.png'),
  ('BF-CR1', 'Florentino 3 colores, cruz', 'BF', 'disponible', 400, 'aprox. 12 mm', 12, true, 'foto', 163, 205, ARRAY['Florentino']::text[], 0.1817, 8, 24.74, 0.26, 462.47, '/rediseno/modelos/BF-CR1.jpg', '/rediseno/modelos/BF-CR1-zoom.jpg', '/rediseno/oreja/BF-CR1.png'),
  ('BR-B2', 'Bisel redondo bolitas #3', 'BRB', 'disponible', 410, '#3', 3, false, 'bisel', NULL, NULL, ARRAY['Con bolitas']::text[], 0.1241, 8, 21.74, 0.3, 332.14, '/rediseno/modelos/BR-B2.jpg', '/rediseno/modelos/BR-B2-zoom.jpg', NULL),
  ('BR-B3', 'Bisel redondo bolitas #4', 'BRB', 'disponible', 420, '#4', 4, false, 'bisel', NULL, NULL, ARRAY['Con bolitas']::text[], 0.142, 8, 21.74, 0.58, 371.36, '/rediseno/modelos/BR-B3.jpg', '/rediseno/modelos/BR-B3-zoom.jpg', NULL),
  ('BR-B4', 'Bisel redondo bolitas #5', 'BRB', 'disponible', 430, '#5', 5, false, 'bisel', NULL, NULL, ARRAY['Con bolitas']::text[], 0.162, 8, 21.74, 0.96, 415.32, '/rediseno/modelos/BR-B4.jpg', '/rediseno/modelos/BR-B4-zoom.jpg', NULL),
  ('BA-D2', 'Arracada diamantada 9 mm', 'BAD', 'disponible', 440, '9 mm', 9, false, 'arracada', NULL, NULL, ARRAY['Diamantado']::text[], 0.1871, 10, 24.87, 0, 481.36, '/rediseno/modelos/BA-D2.jpg', '/rediseno/modelos/BA-D2-zoom.jpg', NULL),
  ('BA-D3', 'Arracada diamantada 12 mm', 'BAD', 'disponible', 450, '12 mm', 12, false, 'arracada', NULL, NULL, ARRAY['Diamantado']::text[], 0.2564, 10, 24.87, 0, 633.82, '/rediseno/modelos/BA-D3.jpg', '/rediseno/modelos/BA-D3-zoom.jpg', NULL),
  ('BA-D1', 'Arracada diamantada 6 mm', 'BAD', 'disponible', 460, '6 mm', 6, false, 'arracada', NULL, NULL, ARRAY['Diamantado']::text[], 0.1267, 10, 24.87, 0, 348.48, '/rediseno/modelos/BA-D1.jpg', '/rediseno/modelos/BA-D1-zoom.jpg', NULL),
  ('BCR-L1', 'Cruz lisa', 'BCR', 'disponible', 470, NULL, NULL, false, NULL, NULL, NULL, '{}'::text[], 0.1396, 8, 16.01, 0, 353.56, '/rediseno/modelos/BCR-L1.jpg', '/rediseno/modelos/BCR-L1-zoom.jpg', NULL),
  ('BCR-IN1', 'Cruz inflada', 'BCR', 'disponible', 480, NULL, NULL, false, NULL, NULL, NULL, '{}'::text[], 0.164, 8, 16.01, 0, 406.26, '/rediseno/modelos/BCR-IN1.jpg', '/rediseno/modelos/BCR-IN1-zoom.jpg', NULL),
  ('BCR-PI1', 'Cruz 2 mm con piedra', 'BCR', 'disponible', 490, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Con piedra']::text[], 0.2961, 8, 40.49, 1.2, 742.96, '/rediseno/modelos/BCR-PI1.jpg', '/rediseno/modelos/BCR-PI1-zoom.jpg', NULL),
  ('BT-DE2', 'Delfín 1.5 mm con piedra', 'BT', 'disponible', 500, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Con piedra']::text[], 0.1804, 8, 31.96, 1.04, 475.66, '/rediseno/modelos/BT-DE2.jpg', '/rediseno/modelos/BT-DE2-zoom.jpg', NULL),
  ('BP-1', 'Perla 4 mm', 'BP', 'disponible', 510, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Perla']::text[], 0.1242, 8, 21.19, 12.77, 356.19, '/rediseno/modelos/BP-1.jpg', '/rediseno/modelos/BP-1-zoom.jpg', NULL),
  ('BP-3', 'Perla 6 mm', 'BP', 'disponible', 520, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Perla']::text[], 0.14, 8, 21.19, 14.46, 393.7, '/rediseno/modelos/BP-3.jpg', '/rediseno/modelos/BP-3-zoom.jpg', NULL),
  ('BT-IN1', 'Infinito love', 'BT', 'disponible', 530, NULL, NULL, false, NULL, NULL, NULL, '{}'::text[], 0.1478, 8, 16.01, 0, 371.27, '/rediseno/modelos/BT-IN1.jpg', '/rediseno/modelos/BT-IN1-zoom.jpg', NULL),
  ('BT-SE1', 'Serpiente', 'BT', 'disponible', 540, NULL, NULL, false, NULL, NULL, NULL, '{}'::text[], 0.1798, 8, 16.01, 0, 440.39, '/rediseno/modelos/BT-SE1.jpg', '/rediseno/modelos/BT-SE1-zoom.jpg', NULL),
  ('BC-IN1', 'Corazón #5 inflado', 'BC', 'disponible', 550, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón']::text[], 0.1638, 8, 16.01, 0, 405.83, '/rediseno/modelos/BC-IN1.jpg', '/rediseno/modelos/BC-IN1-zoom.jpg', NULL),
  ('BT-MA1', 'Mariposa inflada', 'BT', 'disponible', 560, NULL, NULL, false, NULL, NULL, NULL, '{}'::text[], 0.2207, 8, 16.01, 0, 528.73, '/rediseno/modelos/BT-MA1.jpg', '/rediseno/modelos/BT-MA1-zoom.jpg', NULL),
  ('BC-BD1', 'Corazón bolitas diamantado', 'BC', 'disponible', 570, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón','Con bolitas','Diamantado']::text[], 0.2025, 8, 16.01, 0, 489.42, '/rediseno/modelos/BC-BD1.jpg', '/rediseno/modelos/BC-BD1-zoom.jpg', NULL),
  ('BC-B1', 'Corazón contorno bolitas', 'BC', 'disponible', 580, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón','Con bolitas']::text[], 0.1358, 8, 16.01, 0, 345.35, '/rediseno/modelos/BC-B1.jpg', '/rediseno/modelos/BC-B1-zoom.jpg', NULL),
  ('BT-MA2', 'Mariposa arenada', 'BT', 'disponible', 590, NULL, NULL, false, NULL, NULL, NULL, '{}'::text[], 0.1796, 8, 22.6, 0.26, 453.66, '/rediseno/modelos/BT-MA2.jpg', '/rediseno/modelos/BT-MA2-zoom.jpg', NULL),
  ('BT-VI1', 'Virgen de Guadalupe con piedra', 'BT', 'disponible', 600, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Con piedra']::text[], 0.2252, 8, 32.59, 3, 577.61, '/rediseno/modelos/BT-VI1.jpg', '/rediseno/modelos/BT-VI1-zoom.jpg', NULL),
  ('BF-JU1', 'Florentino judas 3 colores', 'BF', 'proximo', 610, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Florentino']::text[], 0.2163, 10, 23, 0, 541.86, '/rediseno/modelos/BF-JU1.jpg', '/rediseno/modelos/BF-JU1-zoom.jpg', NULL),
  ('BF-EL1', 'Florentino elefante 3 colores', 'BF', 'proximo', 620, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Florentino']::text[], 0.1863, 10, 23, 0, 475.86, '/rediseno/modelos/BF-EL1.jpg', '/rediseno/modelos/BF-EL1-zoom.jpg', NULL),
  ('BE-UN1', 'Unicornio esmaltado', 'BE', 'proximo', 630, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Esmaltado']::text[], 0.1963, 10, 22.9, 0, 497.66, '/rediseno/modelos/BE-UN1.jpg', '/rediseno/modelos/BE-UN1-zoom.jpg', NULL),
  ('BP-M1', 'Moño bisel corazón con perla 4 mm', 'BP', 'disponible', 640, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón','Perla']::text[], 0.2185, 8, 30.23, 1.74, 555.9, '/rediseno/modelos/BP-M1.jpg', '/rediseno/modelos/BP-M1-zoom.jpg', NULL),
  ('BP-P1', 'Plato perla 3 mm', 'BP', 'disponible', 650, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Perla']::text[], 0.1528, 8, 24.44, 0.5, 399.93, '/rediseno/modelos/BP-P1.jpg', '/rediseno/modelos/BP-P1-zoom.jpg', NULL),
  ('BT-TY1', 'Tú y yo piedra blanco/rosa', 'BT', 'disponible', 660, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Con piedra']::text[], 0.1504, 8, 24.45, 0.66, 395.08, '/rediseno/modelos/BT-TY1.jpg', '/rediseno/modelos/BT-TY1-zoom.jpg', NULL),
  ('BT-DE1', 'Delfines corazón', 'BT', 'disponible', 670, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón']::text[], 0.235, 8, 37.63, 0.62, 604.1, '/rediseno/modelos/BT-DE1.jpg', '/rediseno/modelos/BT-DE1-zoom.jpg', NULL),
  ('BM-CR1', 'Mini cruz con piedra', 'BM', 'disponible', 680, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Con piedra','Mini']::text[], 0.1925, 8, 42.5, 6, 532.8, '/rediseno/modelos/BM-CR1.jpg', '/rediseno/modelos/BM-CR1-zoom.jpg', NULL),
  ('BC-ES1', 'Espejo liso corazón 4 mm', 'BC', 'disponible', 690, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón']::text[], 0.1542, 8, 23.18, 0, 399.43, '/rediseno/modelos/BC-ES1.jpg', '/rediseno/modelos/BC-ES1-zoom.jpg', NULL),
  ('BC-ES3', 'Espejo liso corazón 6 mm', 'BC', 'disponible', 700, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón']::text[], 0.2255, 8, 23.18, 0, 553.44, '/rediseno/modelos/BC-ES3.jpg', '/rediseno/modelos/BC-ES3-zoom.jpg', NULL),
  ('BC-DI1', 'Espejo diamantado corazón 4 mm', 'BC', 'disponible', 710, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón','Diamantado']::text[], 0.1483, 8, 19.51, 0, 379.35, '/rediseno/modelos/BC-DI1.jpg', '/rediseno/modelos/BC-DI1-zoom.jpg', NULL),
  ('BM-HE1', 'Mini herradura', 'BM', 'disponible', 720, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Mini']::text[], 0.1628, 8, 53.84, 8, 495.33, '/rediseno/modelos/BM-HE1.jpg', '/rediseno/modelos/BM-HE1-zoom.jpg', NULL),
  ('BD-TO1', 'Tortuga 3D', 'BD', 'disponible', 730, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.3053, 7, 13.5, 1.07, 702.48, '/rediseno/modelos/BD-TO1.jpg', '/rediseno/modelos/BD-TO1-zoom.jpg', NULL),
  ('BN-TO1', 'Tortuga chica N con piedra', 'BN', 'disponible', 740, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Con piedra']::text[], 0.2049, 7, 12.5, 1.07, 485.63, '/rediseno/modelos/BN-TO1.jpg', '/rediseno/modelos/BN-TO1-zoom.jpg', NULL),
  ('BD-MA1', 'Mariposa 3D chica con zirconia', 'BD', 'disponible', 750, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.259, 7, 14.5, 1.53, 606.32, '/rediseno/modelos/BD-MA1.jpg', '/rediseno/modelos/BD-MA1-zoom.jpg', NULL),
  ('BD-FL1', 'Flor margarita 3D', 'BD', 'disponible', 760, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.271, 7, 13.5, 1.07, 629.08, '/rediseno/modelos/BD-FL1.jpg', '/rediseno/modelos/BD-FL1-zoom.jpg', NULL),
  ('BD-FL3', 'Flor de loto 3D', 'BD', 'disponible', 770, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.2369, 7, 13.5, 1.07, 556.11, '/rediseno/modelos/BD-FL3.jpg', '/rediseno/modelos/BD-FL3-zoom.jpg', NULL),
  ('BD-FL5', 'Flor 3D', 'BD', 'disponible', 780, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.285, 7, 13.5, 1.07, 659.04, '/rediseno/modelos/BD-FL5.jpg', '/rediseno/modelos/BD-FL5-zoom.jpg', NULL),
  ('BD-CO1', 'Corazón chico 3D', 'BD', 'disponible', 790, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón','3D']::text[], 0.221, 7, 13.5, 1.07, 522.08, '/rediseno/modelos/BD-CO1.jpg', '/rediseno/modelos/BD-CO1-zoom.jpg', NULL),
  ('BD-CO3', 'Corazón greca 3D', 'BD', 'disponible', 800, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón','3D']::text[], 0.273, 7, 13.5, 1.07, 633.36, '/rediseno/modelos/BD-CO3.jpg', '/rediseno/modelos/BD-CO3-zoom.jpg', NULL),
  ('BC-PI1', 'Corazón 10 piedras', 'BC', 'disponible', 810, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón','Con piedra']::text[], 0.3159, 7, 17, 2.9, 735.83, '/rediseno/modelos/BC-PI1.jpg', '/rediseno/modelos/BC-PI1-zoom.jpg', NULL),
  ('BD-LI1', 'Libélula 3D', 'BD', 'disponible', 820, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.2525, 7, 13.5, 1.07, 589.49, '/rediseno/modelos/BD-LI1.jpg', '/rediseno/modelos/BD-LI1-zoom.jpg', NULL),
  ('BD-NI1', 'Niña 3D', 'BD', 'disponible', 830, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.321, 7, 13.5, 1.07, 736.08, '/rediseno/modelos/BD-NI1.jpg', '/rediseno/modelos/BD-NI1-zoom.jpg', NULL),
  ('BD-NI2', 'Niño 3D', 'BD', 'disponible', 840, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.303, 7, 13.5, 1.07, 697.56, '/rediseno/modelos/BD-NI2.jpg', '/rediseno/modelos/BD-NI2-zoom.jpg', NULL),
  ('BD-OS1', 'Oso chico 3D', 'BD', 'disponible', 850, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.255, 7, 13.5, 1.07, 594.84, '/rediseno/modelos/BD-OS1.jpg', '/rediseno/modelos/BD-OS1-zoom.jpg', NULL),
  ('BD-CR1', 'Cruz 3D', 'BD', 'disponible', 860, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.2429, 7, 13.5, 1.07, 568.95, '/rediseno/modelos/BD-CR1.jpg', '/rediseno/modelos/BD-CR1-zoom.jpg', NULL),
  ('BD-CU1', 'Cuadrado greca 3D', 'BD', 'disponible', 870, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.3386, 7, 13.5, 1.07, 773.74, '/rediseno/modelos/BD-CU1.jpg', '/rediseno/modelos/BD-CU1-zoom.jpg', NULL),
  ('BD-EL1', 'Elefante chico 3D', 'BD', 'disponible', 880, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.219, 7, 13.5, 1.07, 517.8, '/rediseno/modelos/BD-EL1.jpg', '/rediseno/modelos/BD-EL1-zoom.jpg', NULL),
  ('BD-ES1', 'Estrella chica 3D', 'BD', 'disponible', 890, NULL, NULL, false, NULL, NULL, NULL, ARRAY['3D']::text[], 0.2243, 7, 13.5, 1.07, 529.14, '/rediseno/modelos/BD-ES1.jpg', '/rediseno/modelos/BD-ES1-zoom.jpg', NULL),
  ('BN-EL1', 'Elefante chico N con piedra', 'BN', 'disponible', 900, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Con piedra']::text[], 0.272, 7, 12.5, 1.07, 629.22, '/rediseno/modelos/BN-EL1.jpg', '/rediseno/modelos/BN-EL1-zoom.jpg', NULL),
  ('BT-ES2', 'Español 4 con piedra', 'BT', 'disponible', 910, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Con piedra']::text[], 0.408, 7, 13.5, 1.07, 922.26, '/rediseno/modelos/BT-ES2.jpg', '/rediseno/modelos/BT-ES2-zoom.jpg', NULL),
  ('BE-PO1', 'Esmaltado pollito', 'BE', 'disponible', 920, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Esmaltado']::text[], 0.2531, 10, 28.3, 0, 633.42, '/rediseno/modelos/BE-PO1.jpg', '/rediseno/modelos/BE-PO1-zoom.jpg', NULL),
  ('BE-OT1', 'Esmaltado ojo turco', 'BE', 'disponible', 930, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Esmaltado']::text[], 0.1847, 10, 27.95, 0, 482.24, '/rediseno/modelos/BE-OT1.jpg', '/rediseno/modelos/BE-OT1-zoom.jpg', NULL),
  ('BM-ES1', 'Mini estrella con piedra', 'BM', 'disponible', 940, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Con piedra','Mini']::text[], 0.279, 10, 30.43, 0, 694.66, '/rediseno/modelos/BM-ES1.jpg', '/rediseno/modelos/BM-ES1-zoom.jpg', NULL),
  ('BM-CO1', 'Mini corazón con piedra', 'BM', 'disponible', 950, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón','Con piedra','Mini']::text[], 0.2417, 10, 30.24, 0, 612.22, '/rediseno/modelos/BM-CO1.jpg', '/rediseno/modelos/BM-CO1-zoom.jpg', NULL),
  ('BM-TR1', 'Mini trébol con piedra', 'BM', 'disponible', 960, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Con piedra','Mini']::text[], 0.211, 10, 30.08, 0, 544.36, '/rediseno/modelos/BM-TR1.jpg', '/rediseno/modelos/BM-TR1-zoom.jpg', NULL),
  ('BR-TR1', 'Bisel trébol', 'BRT', 'disponible', 970, NULL, NULL, false, NULL, NULL, NULL, '{}'::text[], 0.3199, 10, 29.64, 1.6, 786.26, '/rediseno/modelos/BR-TR1.jpg', '/rediseno/modelos/BR-TR1-zoom.jpg', NULL),
  ('BT-HU1', 'Huellita de perro', 'BT', 'disponible', 980, NULL, NULL, false, NULL, NULL, NULL, '{}'::text[], 0.1441, 10, 21.74, 0, 380.5, '/rediseno/modelos/BT-HU1.jpg', '/rediseno/modelos/BT-HU1-zoom.jpg', NULL),
  ('BT-LI1', 'Línea', 'BT', 'disponible', 990, NULL, NULL, false, NULL, NULL, NULL, '{}'::text[], 0.154, 10, 21.79, 0, 402.38, '/rediseno/modelos/BT-LI1.jpg', '/rediseno/modelos/BT-LI1-zoom.jpg', NULL),
  ('BAB-D1', 'Barril diamantado', 'BAB', 'disponible', 1000, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Diamantado']::text[], 0.4667, 10, 26.4, 0, 1099.54, '/rediseno/modelos/BAB-D1.jpg', '/rediseno/modelos/BAB-D1-zoom.jpg', NULL),
  ('BR-DOB1', 'Doble bisel mariposa', 'BRDO', 'disponible', 1010, NULL, NULL, false, NULL, NULL, NULL, '{}'::text[], 0.2457, 10, 36.26, 0, 633.06, '/rediseno/modelos/BR-DOB1.jpg', '/rediseno/modelos/BR-DOB1-zoom.jpg', NULL),
  ('BR-DO1', 'Bisel dona', 'BRDO', 'disponible', 1020, NULL, NULL, false, NULL, NULL, NULL, '{}'::text[], 0.322, 10, 28.65, 1.2, 788.1, '/rediseno/modelos/BR-DO1.jpg', '/rediseno/modelos/BR-DO1-zoom.jpg', NULL),
  ('BP-TY1', 'Bisel alto perla tú y yo', 'BP', 'disponible', 1030, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Perla']::text[], 0.231, 10, 31.19, 1.2, 592.98, '/rediseno/modelos/BP-TY1.jpg', '/rediseno/modelos/BP-TY1-zoom.jpg', NULL),
  ('BE-TU1', 'Tulipán esmaltado', 'BE', 'disponible', 1040, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Esmaltado']::text[], 0.1683, 10, 27.86, 0, 445.98, '/rediseno/modelos/BE-TU1.jpg', '/rediseno/modelos/BE-TU1-zoom.jpg', NULL),
  ('BR-DOB2', 'Corazón doble bisel', 'BRDO', 'disponible', 1050, NULL, NULL, false, NULL, NULL, NULL, ARRAY['Corazón']::text[], 0.1987, 10, 29.02, 0.3, 515.78, '/rediseno/modelos/BR-DOB2.jpg', '/rediseno/modelos/BR-DOB2-zoom.jpg', NULL)
;

-- 5.1 Categoría interna "Broquel" (ya existe en producción; se crea si faltara)
INSERT INTO public.internal_categories (name, description, is_active)
SELECT 'Broquel', 'Broqueles por modelo: precio por pieza con la calculadora Broquel', true
WHERE NOT EXISTS (
  SELECT 1 FROM public.internal_categories WHERE lower(trim(name)) IN ('broquel', 'broqueles')
);

DROP TABLE IF EXISTS _broquel_cat;
CREATE TEMP TABLE _broquel_cat AS
SELECT id
FROM public.internal_categories
WHERE lower(trim(name)) IN ('broquel', 'broqueles')
ORDER BY created_at NULLS LAST, id
LIMIT 1;

-- 5.2 Subcategorías: crear las que faltan (se empata por special_code)
INSERT INTO public.internal_subcategories (internal_category_id, name, special_code, is_active, display_order)
SELECT c.id, s.name, s.code, true, s.sort_order
FROM _broquel_seed s
CROSS JOIN _broquel_cat c
WHERE NOT EXISTS (
  SELECT 1
  FROM public.internal_subcategories sub
  WHERE sub.internal_category_id = c.id
    AND upper(trim(sub.special_code)) = s.code
);

-- Los nombres existentes no se tocan, salvo que estén vacíos
UPDATE public.internal_subcategories sub
SET name = s.name, updated_at = now()
FROM _broquel_seed s, _broquel_cat c
WHERE sub.internal_category_id = c.id
  AND upper(trim(sub.special_code)) = s.code
  AND coalesce(trim(sub.name), '') = '';

-- Modelo → subcategoría (si hubiera claves repetidas, se toma la más antigua)
DROP TABLE IF EXISTS _broquel_map;
CREATE TEMP TABLE _broquel_map AS
SELECT DISTINCT ON (s.code) s.code, sub.id AS subcategory_id
FROM _broquel_seed s
JOIN _broquel_cat c ON true
JOIN public.internal_subcategories sub
  ON sub.internal_category_id = c.id
 AND upper(trim(sub.special_code)) = s.code
ORDER BY s.code, sub.created_at NULLS LAST, sub.id;

-- 5.3 Costos por modelo: solo columnas de costo (kilataje 10K)
INSERT INTO public.subcategory_broquel_pricing
  (subcategory_id, gold_grams, carats, merma, labor_cost, stone_cost)
SELECT m.subcategory_id, s.gold_grams, 10, s.merma, s.labor_cost, s.stone_cost
FROM _broquel_seed s
JOIN _broquel_map m ON m.code = s.code
WHERE s.gold_grams IS NOT NULL
ON CONFLICT (subcategory_id) DO UPDATE
SET gold_grams = EXCLUDED.gold_grams,
    carats = EXCLUDED.carats,
    merma = EXCLUDED.merma,
    labor_cost = EXCLUDED.labor_cost,
    stone_cost = EXCLUDED.stone_cost,
    updated_at = now();

-- 5.4 Datos del catálogo. Si el modelo ya existe no se sobrescribe nada,
-- salvo las fotos que sigan vacías (así una nueva corrida completa las fotos).
INSERT INTO public.broquel_catalog
  (subcategory_id, code, name_es, family_key, status, measure_label, measure_mm, measure_approx,
   viewer_shape, face_width, face_height, tags, sort_order, sia_price,
   photo_path, photo_full_path, face_photo_path)
SELECT m.subcategory_id, s.code, s.name, s.family_key, s.status, s.measure_label, s.measure_mm, s.measure_approx,
       s.viewer_shape, s.face_width, s.face_height, s.tags, s.sort_order, s.sia_price,
       s.photo_path, s.photo_full_path, s.face_photo_path
FROM _broquel_seed s
JOIN _broquel_map m ON m.code = s.code
ON CONFLICT (subcategory_id) DO UPDATE
SET photo_path = COALESCE(broquel_catalog.photo_path, EXCLUDED.photo_path),
    photo_full_path = COALESCE(broquel_catalog.photo_full_path, EXCLUDED.photo_full_path),
    face_photo_path = COALESCE(broquel_catalog.face_photo_path, EXCLUDED.face_photo_path),
    face_width = COALESCE(broquel_catalog.face_width, EXCLUDED.face_width),
    face_height = COALESCE(broquel_catalog.face_height, EXCLUDED.face_height);

-- Limpiar las tablas de apoyo
DROP TABLE IF EXISTS _broquel_map;
DROP TABLE IF EXISTS _broquel_cat;
DROP TABLE IF EXISTS _broquel_seed;
END
$seed$;


-- Verificación sugerida (solo lectura):
--   SELECT status, count(*) FROM public.broquel_catalog GROUP BY status;
--   -- esperado: disponible 100, proximo 3, oculto 2
