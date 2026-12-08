-- ============================================
-- 062: Pago del catálogo de broqueles (rediseño 2026, etapa 2)
-- ============================================
-- - Datos bancarios (transferencia) y datos legales de la tienda en
--   store_settings. Los edita el admin (pantalla de configuración, etapa 4).
--   store_settings se lee en público desde la 016 y así se queda: la CLABE se
--   muestra en el pago de todas formas y los datos legales en la página Legal.
-- - Pedidos: nuevos métodos de pago (Transferencia y Link de pago), tipo de
--   pedido, descuento por pares, paquete personalizado, token de acceso a la
--   confirmación y al PDF del pedido, y plazo pedido por el cliente.
-- - Líneas del pedido: tipo de línea (modelo, paquete, descuento,
--   financiamiento), clave del modelo y pares del paquete.
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT: el SQL Editor de Supabase
-- reparte las instrucciones entre conexiones distintas.

-- ============================================
-- 1. store_settings: datos bancarios y legales
-- ============================================
ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS bank_name TEXT,
  ADD COLUMN IF NOT EXISTS bank_account_holder TEXT,
  ADD COLUMN IF NOT EXISTS bank_clabe TEXT,
  ADD COLUMN IF NOT EXISTS bank_account_number TEXT,
  ADD COLUMN IF NOT EXISTS legal_name TEXT,
  ADD COLUMN IF NOT EXISTS legal_rfc TEXT,
  ADD COLUMN IF NOT EXISTS legal_address TEXT;

COMMENT ON COLUMN public.store_settings.bank_name IS 'Banco para pagos por transferencia';
COMMENT ON COLUMN public.store_settings.bank_account_holder IS 'Beneficiario de la cuenta para transferencias';
COMMENT ON COLUMN public.store_settings.bank_clabe IS 'CLABE interbancaria (18 dígitos)';
COMMENT ON COLUMN public.store_settings.bank_account_number IS 'Número de cuenta (opcional)';
COMMENT ON COLUMN public.store_settings.legal_name IS 'Razón social';
COMMENT ON COLUMN public.store_settings.legal_rfc IS 'RFC';
COMMENT ON COLUMN public.store_settings.legal_address IS 'Domicilio fiscal';

-- ============================================
-- 2. orders: métodos de pago y datos del pedido de broqueles
-- ============================================
-- La 045 dejó solo 'Tarjeta'. El checkout nuevo agrega transferencia y la
-- solicitud de link de pago (meses con intereses o un solo pago).
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IN ('Tarjeta', 'Transferencia', 'Link de pago'));

ALTER TABLE public.orders
  -- 'productos' = tienda anterior y enlaces del admin; 'broquel' = catálogo nuevo
  ADD COLUMN IF NOT EXISTS order_kind TEXT NOT NULL DEFAULT 'productos',
  -- Descuento por pares aplicado al pedido personalizado (%) y su monto en MXN
  ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  -- Tamaño del paquete personalizado elegido (0 = pedido libre)
  ADD COLUMN IF NOT EXISTS custom_pack INTEGER NOT NULL DEFAULT 0,
  -- Pares del pedido (personalizado + paquetes)
  ADD COLUMN IF NOT EXISTS total_pairs INTEGER,
  -- Token secreto para ver la confirmación y descargar el PDF sin sesión
  ADD COLUMN IF NOT EXISTS access_token TEXT,
  -- Envío "por confirmar" (costo de envío vacío en la configuración): no se cobra
  ADD COLUMN IF NOT EXISTS shipping_pending BOOLEAN NOT NULL DEFAULT false,
  -- Idioma del cliente al comprar (correos)
  ADD COLUMN IF NOT EXISTS locale TEXT NOT NULL DEFAULT 'es';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_order_kind_check') THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_order_kind_check CHECK (order_kind IN ('productos', 'broquel'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_locale_check') THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_locale_check CHECK (locale IN ('es', 'en'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_orders_order_kind ON public.orders(order_kind);

COMMENT ON COLUMN public.orders.order_kind IS 'productos (tienda anterior / enlaces del admin) o broquel (catálogo 2026)';
COMMENT ON COLUMN public.orders.discount_percent IS 'Descuento por pares aplicado al pedido personalizado (%)';
COMMENT ON COLUMN public.orders.discount_amount IS 'Monto del descuento por pares (MXN)';
COMMENT ON COLUMN public.orders.custom_pack IS 'Paquete personalizado elegido (0 = pedido libre)';
COMMENT ON COLUMN public.orders.total_pairs IS 'Pares del pedido (personalizado + paquetes listos)';
COMMENT ON COLUMN public.orders.access_token IS 'Token secreto de la confirmación y del PDF del pedido (no se muestra en el admin)';
COMMENT ON COLUMN public.orders.shipping_pending IS 'Envío por confirmar: shipping_cost = 0 no cobrado; el admin acuerda el costo con el cliente';
COMMENT ON COLUMN public.orders.locale IS 'Idioma del cliente al hacer el pedido';

-- ============================================
-- 3. order_items: tipo de línea
-- ============================================
ALTER TABLE public.order_items
  -- producto (tienda anterior), modelo, paquete, descuento, financiamiento
  ADD COLUMN IF NOT EXISTS line_kind TEXT NOT NULL DEFAULT 'producto',
  ADD COLUMN IF NOT EXISTS model_code TEXT,
  -- Pares de cada paquete listo (quantity = número de paquetes)
  ADD COLUMN IF NOT EXISTS package_pairs INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_items_line_kind_check') THEN
    ALTER TABLE public.order_items
      ADD CONSTRAINT order_items_line_kind_check
      CHECK (line_kind IN ('producto', 'modelo', 'paquete', 'descuento', 'financiamiento'));
  END IF;
END $$;

COMMENT ON COLUMN public.order_items.line_kind IS 'producto, modelo (pares de un modelo), paquete (paquete listo), descuento (negativo) o financiamiento';
COMMENT ON COLUMN public.order_items.model_code IS 'Clave del modelo de broquel (BB-4, BR-2...)';
COMMENT ON COLUMN public.order_items.package_pairs IS 'Pares de cada paquete listo';
