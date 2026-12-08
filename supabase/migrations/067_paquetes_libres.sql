-- ============================================
-- 067: Paquetes listos con cualquier número de pares (rediseño 2026)
-- ============================================
-- Hasta la 064 los paquetes solo podían ser de 15, 20, 30, 60 o 90 pares
-- (CHECK en broquel_packages.pairs). Desde Productos › «PDFs y paquetes» se
-- pueden crear y borrar paquetes de 2 a 500 pares.
--
-- - Quita el CHECK de tamaños fijos y lo cambia por un rango (2 a 500).
-- - El orden de los paquetes es por número de pares (sort_order = pairs).
-- - Índice para saber rápido si algún pedido trae un paquete (no se borra:
--   se quita de la tienda).
--
-- apply_broquel_order_stock (064) no cambia: une las líneas del pedido con
-- broquel_packages por bp.pairs = order_items.package_pairs, así que funciona
-- con cualquier tamaño. Un paquete con pedidos nunca se borra, para que sus
-- existencias se sigan descontando cuando se pague.
--
-- Requiere la 064. Se puede correr más de una vez. Sin BEGIN/COMMIT: el SQL
-- Editor de Supabase reparte las instrucciones entre conexiones distintas.

DO $$
DECLARE
  r RECORD;
BEGIN
  IF to_regclass('public.broquel_packages') IS NULL THEN
    RAISE NOTICE 'Falta la migración 064 (broquel_packages): córrela antes que esta.';
    RETURN;
  END IF;

  -- 1. Quitar cualquier CHECK que limite pairs a una lista de valores
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.broquel_packages'::regclass
      AND c.contype = 'c'
      AND c.conname NOT IN ('broquel_packages_contents_check', 'broquel_packages_pairs_range')
      AND pg_get_constraintdef(c.oid) ~* 'pairs'
      AND pg_get_constraintdef(c.oid) ~* '(any|\sin\s*\()'
  LOOP
    EXECUTE format('ALTER TABLE public.broquel_packages DROP CONSTRAINT %I', r.conname);
    RAISE NOTICE 'Se quitó la restricción %', r.conname;
  END LOOP;

  -- 2. Rango de pares permitido
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.broquel_packages'::regclass
      AND conname = 'broquel_packages_pairs_range'
  ) THEN
    ALTER TABLE public.broquel_packages
      ADD CONSTRAINT broquel_packages_pairs_range CHECK (pairs BETWEEN 2 AND 500);
  END IF;

  -- 3. Orden por número de pares
  UPDATE public.broquel_packages SET sort_order = pairs WHERE sort_order IS DISTINCT FROM pairs;
END $$;

-- 4. Pedidos que traen un paquete (para no borrar paquetes con pedidos)
CREATE INDEX IF NOT EXISTS order_items_package_pairs_idx
  ON public.order_items (package_pairs)
  WHERE package_pairs IS NOT NULL;

DO $$
BEGIN
  IF to_regclass('public.broquel_packages') IS NOT NULL THEN
    COMMENT ON TABLE public.broquel_packages IS
      'Paquetes listos de broqueles (2 a 500 pares): contenido, lista, descuento, caja, foto y si se venden';
    COMMENT ON COLUMN public.broquel_packages.base_price IS
      'Precio base del diseño (solo los 5 paquetes del diseño con su contenido y descuento); NULL = suma de sus modelos menos el descuento';
  END IF;
END $$;
