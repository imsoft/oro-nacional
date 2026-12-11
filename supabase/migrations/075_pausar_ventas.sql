-- ============================================
-- 075: Pausar ventas en línea
-- ============================================
-- Interruptor en Configuración › «Ventas en línea». Activo: el sitio muestra
-- «Sin existencia», los botones de compra se apagan y /api/pedidos y
-- /api/checkout rechazan pedidos nuevos. Los administradores sí pueden comprar
-- (para probar). Los enlaces de pago que el admin crea a mano siguen
-- funcionando.
--
-- store_settings ya se lee en público, así que no hace falta otra política.
-- Se puede correr más de una vez.

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS sales_paused BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.store_settings.sales_paused IS
  'true = ventas en línea en pausa: el sitio muestra «Sin existencia» y solo los administradores pueden hacer pedidos';
