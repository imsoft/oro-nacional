-- ============================================
-- 064: Reglas de la tienda (rediseño 2026)
-- ============================================
-- - Escala de descuento por pares editable en el panel (Configuración).
-- - «Desactivar solo los modelos que se agoten» (Productos › Inventario):
--   al cobrarse un pedido se descuentan los pares de cada modelo y, con la
--   opción activa, el modelo que llega a 0 se oculta; vuelve a mostrarse
--   cuando el admin captura existencia.
-- - Envío estándar o exprés elegido por el cliente en el pago.
-- - Guía de envío capturada a mano (DHL mientras no se conecte en vivo).
-- - Cancelar pedidos con tarjeta sin pagar después de N días (Pedidos y
--   Configuración). Solo se cancelan; nunca se borran.
-- - Paquetes listos editables (Productos › PDFs y paquetes): contenido,
--   texto de lista, caja y «Quitar de la tienda» (tabla broquel_packages).
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT: el SQL Editor de Supabase
-- reparte las instrucciones entre conexiones distintas.

-- ============================================
-- 1. Validación de la escala de descuento
-- ============================================
-- Arreglo de 1 a 10 escalones {"minPairs": entero 1-1000, "percent": 0-90},
-- sin pares repetidos. NULL = la escala del diseño (la usa el código).
CREATE OR REPLACE FUNCTION public.valid_pair_discount_tiers(t JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT t IS NULL OR (
    jsonb_typeof(t) = 'array'
    AND jsonb_array_length(t) BETWEEN 1 AND 10
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(t) AS e(v)
      WHERE CASE
        WHEN jsonb_typeof(e.v) <> 'object'
          OR jsonb_typeof(e.v -> 'minPairs') IS DISTINCT FROM 'number'
          OR jsonb_typeof(e.v -> 'percent') IS DISTINCT FROM 'number' THEN true
        ELSE (e.v ->> 'minPairs')::NUMERIC <> trunc((e.v ->> 'minPairs')::NUMERIC)
          OR (e.v ->> 'minPairs')::NUMERIC < 1
          OR (e.v ->> 'minPairs')::NUMERIC > 1000
          OR (e.v ->> 'percent')::NUMERIC < 0
          OR (e.v ->> 'percent')::NUMERIC > 90
      END
    )
    AND (
      SELECT count(DISTINCT e.v ->> 'minPairs') FROM jsonb_array_elements(t) AS e(v)
    ) = jsonb_array_length(t)
  );
$$;

-- ============================================
-- 2. store_settings: reglas de la tienda
-- ============================================
ALTER TABLE public.store_settings
  -- Escala de descuento por pares, de menor a mayor
  ADD COLUMN IF NOT EXISTS pair_discount_tiers JSONB,
  -- Ocultar el modelo cuando un pedido pagado lo deja en 0 pares
  ADD COLUMN IF NOT EXISTS auto_hide_sold_out BOOLEAN NOT NULL DEFAULT false,
  -- Días para cancelar pedidos con tarjeta sin pagar (0 = nunca)
  ADD COLUMN IF NOT EXISTS pending_order_days INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_settings_pair_discount_tiers_check') THEN
    ALTER TABLE public.store_settings
      ADD CONSTRAINT store_settings_pair_discount_tiers_check
      CHECK (public.valid_pair_discount_tiers(pair_discount_tiers));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_settings_pending_order_days_check') THEN
    ALTER TABLE public.store_settings
      ADD CONSTRAINT store_settings_pending_order_days_check
      CHECK (pending_order_days IN (0, 3, 7, 15, 30));
  END IF;
END $$;

-- La escala actual del diseño como punto de partida (solo si está vacía)
UPDATE public.store_settings
SET pair_discount_tiers = '[
  {"minPairs": 10, "percent": 15},
  {"minPairs": 20, "percent": 22},
  {"minPairs": 30, "percent": 26},
  {"minPairs": 60, "percent": 32},
  {"minPairs": 90, "percent": 37}
]'::JSONB
WHERE pair_discount_tiers IS NULL;

COMMENT ON COLUMN public.store_settings.pair_discount_tiers IS 'Escala de descuento por pares [{minPairs, percent}] de menor a mayor; NULL = la del diseño';
COMMENT ON COLUMN public.store_settings.auto_hide_sold_out IS 'Ocultar el modelo cuando un pedido pagado lo deja sin existencia y mostrarlo al recibir existencia';
COMMENT ON COLUMN public.store_settings.pending_order_days IS 'Días para cancelar pedidos con tarjeta sin pagar (0 = nunca). Solo cancela, no borra';
COMMENT ON COLUMN public.store_settings.express_shipping_cost IS 'Costo del envío exprés (MXN). Vacío o 0 = no se ofrece';

-- ============================================
-- 3. orders: envío elegido, guía y existencia descontada
-- ============================================
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS shipping_method TEXT NOT NULL DEFAULT 'estandar',
  ADD COLUMN IF NOT EXISTS tracking_number TEXT,
  ADD COLUMN IF NOT EXISTS shipping_carrier TEXT DEFAULT 'DHL',
  -- Marca de que los pares del pedido ya se descontaron del inventario
  ADD COLUMN IF NOT EXISTS stock_applied_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_shipping_method_check') THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_shipping_method_check CHECK (shipping_method IN ('estandar', 'express'));
  END IF;
END $$;

COMMENT ON COLUMN public.orders.shipping_method IS 'Envío elegido por el cliente: estandar o express';
COMMENT ON COLUMN public.orders.tracking_number IS 'Guía de envío capturada por el admin al marcar Enviado';
COMMENT ON COLUMN public.orders.shipping_carrier IS 'Paquetería de la guía (DHL por omisión)';
COMMENT ON COLUMN public.orders.stock_applied_at IS 'Cuándo se descontaron los pares del pedido del inventario (una sola vez)';

-- ============================================
-- 4. broquel_catalog: modelos ocultos por agotarse
-- ============================================
ALTER TABLE public.broquel_catalog
  ADD COLUMN IF NOT EXISTS sold_out_hidden_at TIMESTAMPTZ;

COMMENT ON COLUMN public.broquel_catalog.sold_out_hidden_at IS 'Se ocultó solo al agotarse; vuelve a disponible cuando se captura existencia';

-- ============================================
-- 5. Descontar los pares de un pedido pagado
-- ============================================
-- Una sola vez por pedido (stock_applied_at), de forma atómica, aunque el
-- webhook de Stripe y la página de confirmación lleguen al mismo tiempo. La
-- existencia no baja de 0. Con auto_hide_sold_out, el modelo disponible que
-- tenía existencia y llega a 0 se oculta. Devuelve los modelos tocados.
-- Solo la llama el servidor con service role.
CREATE OR REPLACE FUNCTION public.apply_broquel_order_stock(p_order_id UUID)
RETURNS TABLE (r_code TEXT, r_stock INTEGER, r_hidden BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auto BOOLEAN;
BEGIN
  UPDATE public.orders o
  SET stock_applied_at = now()
  WHERE o.id = p_order_id
    AND o.order_kind = 'broquel'
    AND o.payment_status = 'Pagado'
    AND o.stock_applied_at IS NULL;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT COALESCE(s.auto_hide_sold_out, false) INTO v_auto
  FROM public.store_settings s
  LIMIT 1;
  v_auto := COALESCE(v_auto, false);

  RETURN QUERY
  WITH lineas AS (
    -- Modelos sueltos (incluye los del paquete personalizado)
    SELECT i.model_code AS mc, i.quantity::INTEGER AS n
    FROM public.order_items i
    WHERE i.order_id = p_order_id
      AND i.line_kind = 'modelo'
      AND i.model_code IS NOT NULL
      AND i.quantity > 0
    UNION ALL
    -- Paquetes listos: cada modelo de su contenido × paquetes comprados
    SELECT e.key AS mc, ((e.value #>> '{}')::INTEGER * i.quantity)::INTEGER AS n
    FROM public.order_items i
    JOIN public.broquel_packages bp ON bp.pairs = i.package_pairs
    CROSS JOIN LATERAL jsonb_each(bp.contents) e
    WHERE i.order_id = p_order_id
      AND i.line_kind = 'paquete'
      AND i.package_pairs IS NOT NULL
      AND i.quantity > 0
  ),
  pares AS (
    SELECT l.mc, SUM(l.n)::INTEGER AS n
    FROM lineas l
    GROUP BY l.mc
  ),
  cambios AS (
    UPDATE public.broquel_catalog c
    SET stock = GREATEST(c.stock - p.n, 0),
        status = CASE
          WHEN v_auto AND c.status = 'disponible' AND c.stock > 0 AND c.stock - p.n <= 0 THEN 'oculto'
          ELSE c.status
        END,
        sold_out_hidden_at = CASE
          WHEN v_auto AND c.status = 'disponible' AND c.stock > 0 AND c.stock - p.n <= 0 THEN now()
          ELSE c.sold_out_hidden_at
        END
    FROM pares p
    WHERE c.code = p.mc
    RETURNING c.code, c.stock, (c.status = 'oculto' AND c.sold_out_hidden_at = now()) AS hidden
  )
  SELECT cambios.code, cambios.stock, cambios.hidden FROM cambios;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_broquel_order_stock(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_broquel_order_stock(UUID) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_broquel_order_stock(UUID) TO service_role;

COMMENT ON FUNCTION public.apply_broquel_order_stock(UUID) IS 'Descuenta una sola vez los pares de un pedido de broqueles pagado y oculta los agotados si está activo';

-- ============================================
-- 6. Paquetes listos editables
-- ============================================
-- Contenido de un paquete: objeto {"CLAVE": pares}, claves de 1 a 20
-- caracteres (A-Z, 0-9, -), pares enteros de 1 a 99 y en total exactamente
-- los pares del paquete. La app valida además que las claves existan.
CREATE OR REPLACE FUNCTION public.valid_package_contents(p_pairs INTEGER, c JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  k TEXT;
  v JSONB;
  total INTEGER := 0;
BEGIN
  IF c IS NULL OR jsonb_typeof(c) <> 'object' THEN
    RETURN false;
  END IF;
  FOR k, v IN SELECT * FROM jsonb_each(c) LOOP
    IF k !~ '^[A-Z0-9-]{1,20}$' OR jsonb_typeof(v) <> 'number' THEN
      RETURN false;
    END IF;
    IF (v #>> '{}')::NUMERIC <> trunc((v #>> '{}')::NUMERIC)
       OR (v #>> '{}')::NUMERIC < 1 OR (v #>> '{}')::NUMERIC > 99 THEN
      RETURN false;
    END IF;
    total := total + (v #>> '{}')::INTEGER;
  END LOOP;
  RETURN total = p_pairs;
END;
$$;

CREATE TABLE IF NOT EXISTS public.broquel_packages (
  pairs INTEGER PRIMARY KEY CHECK (pairs IN (15, 20, 30, 60, 90)),
  list_label TEXT NOT NULL CHECK (char_length(list_label) BETWEEN 1 AND 40),
  discount NUMERIC(5,2) NOT NULL CHECK (discount >= 0 AND discount <= 90),
  -- Precio base del diseño (se reescala con la calculadora). NULL cuando el
  -- contenido ya no es el del diseño: el precio sale de sus modelos.
  base_price NUMERIC(10,2) CHECK (base_price IS NULL OR base_price > 0),
  contents JSONB NOT NULL,
  with_box BOOLEAN NOT NULL DEFAULT true,
  -- false = «Quitar de la tienda» (su descuento sigue en el paquete personalizado)
  active BOOLEAN NOT NULL DEFAULT true,
  photo_path TEXT,
  pdf_path TEXT,
  pdf_file_name TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT broquel_packages_contents_check CHECK (public.valid_package_contents(pairs, contents))
);

COMMENT ON TABLE public.broquel_packages IS 'Paquetes listos de broqueles: contenido, lista, descuento, caja y si se venden';

ALTER TABLE public.broquel_packages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Broquel packages are public" ON public.broquel_packages;
CREATE POLICY "Broquel packages are public"
  ON public.broquel_packages FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage broquel packages" ON public.broquel_packages;
CREATE POLICY "Admins can manage broquel packages"
  ON public.broquel_packages FOR ALL
  TO authenticated
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

GRANT SELECT ON public.broquel_packages TO anon, authenticated;

-- Paquetes del diseño (no pisa lo que ya editó el admin)
INSERT INTO public.broquel_packages
  (pairs, list_label, discount, base_price, contents, with_box, active, photo_path, pdf_path, pdf_file_name, sort_order)
VALUES
  (15, 'Lista 5', 15, 4618.94, '{"BB-2":1,"BB-4":1,"BB-5":1,"BR-1":1,"BR-2":1,"BR-CO1":1,"BR-CO2":1,"BR-CO3":1,"BR-CU4":1,"BRR-1":1,"BRR-2":1,"BRR-3":1,"BRR-4":1,"BL-1":1,"BT-CO1":1}'::jsonb, true, true, '/rediseno/paquetes/15.jpg', '/rediseno/pdf/paquete-15.pdf', 'Paquete_15_pares_Oro_Nacional.pdf', 1),
  (20, 'Lista 4', 22, 5774.14, '{"BB-2":1,"BB-4":1,"BR-F2":1,"BR-CO1":1,"BR-CO2":1,"BR-CO3":1,"BR-CO4":1,"BR-CU4":1,"BR-1":1,"BR-2":1,"BR-3":1,"BR-4":1,"BRR-1":1,"BRR-2":1,"BRR-3":1,"BRR-4":1,"BL-1":1,"BL-2":1,"BA-1":1,"BT-CO1":1}'::jsonb, true, true, '/rediseno/paquetes/20.jpg', '/rediseno/pdf/paquete-20.pdf', 'Paquete_20_pares_Oro_Nacional.pdf', 2),
  (30, 'Lista 3', 26, 7396.88, '{"BB-1":2,"BB-2":2,"BR-F2":1,"BR-CO1":2,"BR-CO2":1,"BR-CU4":1,"BR-D3":1,"BR-1":2,"BR-2":2,"BR-3":1,"BR-B2":1,"BR-B3":1,"BRR-1":2,"BRR-2":2,"BRR-3":2,"BRR-4":2,"BAB-1":1,"BH-1":1,"BL-1":1,"BA-1":1,"BT-CO1":1}'::jsonb, true, true, '/rediseno/paquetes/30.jpg', '/rediseno/pdf/paquete-30.pdf', 'Paquete_30_pares_Oro_Nacional.pdf', 3),
  (60, 'Lista 2', 32, 17401.07, '{"BB-1":2,"BB-2":1,"BB-3":1,"BB-4":1,"BB-5":2,"BB-6":1,"BB-7":1,"BR-F2":1,"BR-CO1":2,"BR-CO2":2,"BR-CO3":2,"BR-CO4":1,"BR-CU4":1,"BR-D3":1,"BR-D4":1,"BR-1":2,"BR-2":2,"BR-3":2,"BR-4":2,"BR-B2":1,"BR-B3":1,"BR-B4":1,"BRR-1":2,"BRR-2":2,"BRR-3":2,"BRR-4":2,"BAB-1":2,"BAB-2":1,"BAB-3":2,"BH-1":2,"BH-2":1,"BH-3":1,"BL-1":2,"BL-2":1,"BL-3":1,"BA-1":1,"BA-2":1,"BA-3":1,"BA-M1":1,"BF-VI2":1,"BF-CR1":1,"BT-GL1":1,"BT-CO1":1}'::jsonb, true, true, '/rediseno/paquetes/60.jpg', '/rediseno/pdf/paquete-60.pdf', 'Paquete_60_pares_Oro_Nacional.pdf', 4),
  (90, 'Lista 1', 37, 23012.71, '{"BB-1":3,"BB-2":3,"BB-4":2,"BB-5":2,"BB-6":1,"BB-7":1,"BR-F2":2,"BR-CO1":3,"BR-CO2":3,"BR-CO3":2,"BR-CO4":2,"BR-CU4":2,"BR-D3":2,"BR-D4":2,"BR-1":4,"BR-2":3,"BR-3":3,"BR-4":3,"BR-B2":2,"BR-B3":2,"BR-B4":2,"BRR-1":4,"BRR-2":4,"BRR-3":4,"BRR-4":3,"BAB-1":3,"BAB-2":1,"BAB-3":2,"BH-1":2,"BH-2":2,"BH-3":1,"BL-1":2,"BL-2":2,"BL-3":1,"BA-1":2,"BA-2":1,"BA-3":1,"BA-M1":1,"BF-VI2":1,"BF-CR1":1,"BT-GL1":1,"BT-CO1":2}'::jsonb, true, true, '/rediseno/paquetes/90.jpg', '/rediseno/pdf/paquete-90.pdf', 'Paquete_90_pares_Oro_Nacional.pdf', 5)
ON CONFLICT (pairs) DO NOTHING;
