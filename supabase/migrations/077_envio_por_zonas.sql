-- ============================================================================
-- 077 · Envío con dos tarifas por zona
-- ============================================================================
-- Agrega el modo «zonas» a shipping_settings: una tarifa para los estados
-- cercanos a Guadalajara y otra para el resto del país, con seguro incluido.
-- La zona sale del código postal de entrega.
--
-- Requiere la 074. NO cambia lo que se cobra hoy: solo deja lista la opción.
-- Se activa en el panel, Configuración › «Envíos con Envia» › «Tarifa por zona».
--
-- Se puede correr más de una vez: no pisa montos ni estados ya guardados.
-- Sin BEGIN/COMMIT.
-- ============================================================================

-- {nearPrice, farPrice, nearStates: [códigos de 2 letras]}
ALTER TABLE public.shipping_settings
  ADD COLUMN IF NOT EXISTS zones JSONB NOT NULL
  DEFAULT '{"nearPrice": 600, "farPrice": 900, "nearStates": ["JA", "AG", "CL", "GT", "MI", "NA", "ZA"]}'::jsonb;

ALTER TABLE public.shipping_settings DROP CONSTRAINT IF EXISTS shipping_settings_mode_check;
ALTER TABLE public.shipping_settings
  ADD CONSTRAINT shipping_settings_mode_check CHECK (mode IN ('fijo', 'envia', 'zonas'));
