-- ============================================
-- 066: Lo que faltaba del panel según el diseño (rediseño 2026)
-- ============================================
-- - Configuración › Datos de la empresa: Instagram, Facebook, TikTok y
--   horario (es y en). Con esta migración, teléfono, correo, dirección de la
--   tienda, redes y horario de Configuración se usan en el pie del sitio,
--   Contacto, los datos estructurados y los correos; lo que quede vacío usa
--   los valores de src/lib/site-contact.ts (y el horario, el texto de la
--   página).
-- - Configuración › «Pago en efectivo en mostrador»: porcentaje de descuento
--   que se aplica en la tienda (no en la página). Vacío = por definir.
-- - Precios: contraseña propia para desbloquear los parámetros (distinta a la
--   de entrada al panel). Se guarda solo el hash, en una tabla que no lee
--   nadie más que el servidor (service role).
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT: el SQL Editor de Supabase
-- reparte las instrucciones entre conexiones distintas.

-- ============================================
-- 1. store_settings: redes, horario y descuento en efectivo
-- ============================================
ALTER TABLE public.store_settings
  -- Enlace o usuario (@usuario); vacío = el de site-contact.ts
  ADD COLUMN IF NOT EXISTS instagram_url TEXT,
  ADD COLUMN IF NOT EXISTS facebook_url TEXT,
  ADD COLUMN IF NOT EXISTS tiktok_url TEXT,
  -- Horario en una línea; « · » separa los renglones en Contacto
  ADD COLUMN IF NOT EXISTS opening_hours TEXT,
  ADD COLUMN IF NOT EXISTS opening_hours_en TEXT,
  -- Descuento por pago en efectivo en mostrador (por ciento); NULL = por definir
  ADD COLUMN IF NOT EXISTS cash_discount_percent NUMERIC(5, 2);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_settings_cash_discount_percent_check') THEN
    ALTER TABLE public.store_settings
      ADD CONSTRAINT store_settings_cash_discount_percent_check
      CHECK (cash_discount_percent IS NULL OR (cash_discount_percent >= 0 AND cash_discount_percent <= 50));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_settings_social_length_check') THEN
    ALTER TABLE public.store_settings
      ADD CONSTRAINT store_settings_social_length_check
      CHECK (
        coalesce(char_length(instagram_url), 0) <= 300
        AND coalesce(char_length(facebook_url), 0) <= 300
        AND coalesce(char_length(tiktok_url), 0) <= 300
        AND coalesce(char_length(opening_hours), 0) <= 300
        AND coalesce(char_length(opening_hours_en), 0) <= 300
      );
  END IF;
END $$;

-- La dirección capturada antes era un resumen («Magno centro joyero, San Juan
-- de Dios interior #4041»). Desde ahora sale en el sitio: se pasa a la
-- dirección completa que ya mostraba Contacto, solo si sigue con ese texto.
UPDATE public.store_settings
SET address = 'Magno Centro Joyero San Juan de Dios, interior #4041, Dionisio Rodríguez 14, P.º Hospicio 22, San Juan de Dios, 44360 Guadalajara, Jal.'
WHERE lower(regexp_replace(coalesce(address, ''), '[\s,]+', ' ', 'g'))
  = lower('Magno centro joyero San Juan de Dios interior #4041');

-- ============================================
-- 2. Contraseña de Precios (solo servidor)
-- ============================================
-- Una sola fila. Sin políticas: con RLS activo, anon y authenticated no leen
-- ni escriben; el servidor usa el service role (que se salta RLS).
CREATE TABLE IF NOT EXISTS public.admin_private_settings (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  -- scrypt$<sal base64>$<hash base64>; NULL = la contraseña inicial del servidor
  pricing_password_hash TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID
);

INSERT INTO public.admin_private_settings (id) VALUES (true)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.admin_private_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_private_settings FROM anon, authenticated;
