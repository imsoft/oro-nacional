-- ============================================================================
-- 074 · Envíos con Envia.com
-- ============================================================================
-- Cotización en vivo en el checkout, guías, recolección y rastreo por webhook.
-- Requiere la 064 (shipping_method, tracking_number y shipping_carrier en
-- orders) y conviene la 066 (admin_private_settings; si no existe se crea aquí
-- con la misma forma).
--
-- Sin esta migración el sitio funciona igual que antes: envío con la tarifa
-- fija de store_settings y guía capturada a mano.
--
-- Nada de esto es legible por anon: shipping_settings y envia_webhook_events
-- solo las usa el servidor (service role). El modo de cobro lo resuelve el
-- servidor al pintar el checkout.
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT.
-- ============================================================================

-- ============================================
-- 1. Configuración de envíos (una sola fila)
-- ============================================
CREATE TABLE IF NOT EXISTS public.shipping_settings (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  -- fijo = tarifas de store_settings (comportamiento anterior); envia = cotización en vivo
  mode TEXT NOT NULL DEFAULT 'fijo',
  carriers TEXT[] NOT NULL DEFAULT ARRAY['estafeta', 'fedex', 'dhl', 'paquetexpress'],
  -- Servicios con entrega o recolección en sucursal (_od / _do)
  allow_branch BOOLEAN NOT NULL DEFAULT false,
  margin_fixed NUMERIC(10, 2) NOT NULL DEFAULT 0,
  margin_percent NUMERIC(6, 2) NOT NULL DEFAULT 0,
  -- Seguro de Envia (envia_insurance) por el valor del pedido
  insure BOOLEAN NOT NULL DEFAULT false,
  -- {name, phone, street, number, district, city, state, postalCode}
  origin JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- {weightKg, lengthCm, widthCm, heightCm, perPieceKg}
  package JSONB NOT NULL DEFAULT '{"weightKg": 0.3, "lengthCm": 15, "widthCm": 10, "heightCm": 5, "perPieceKg": 0.01}'::jsonb,
  pickup_from TEXT NOT NULL DEFAULT '09:00',
  pickup_to TEXT NOT NULL DEFAULT '18:00',
  -- Webhook registrado desde el panel (el secreto NO va aquí)
  webhook_url TEXT,
  webhook_registered_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shipping_settings_mode_check') THEN
    ALTER TABLE public.shipping_settings
      ADD CONSTRAINT shipping_settings_mode_check CHECK (mode IN ('fijo', 'envia'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shipping_settings_margin_check') THEN
    ALTER TABLE public.shipping_settings
      ADD CONSTRAINT shipping_settings_margin_check
      CHECK (margin_fixed >= 0 AND margin_fixed <= 5000 AND margin_percent >= 0 AND margin_percent <= 200);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shipping_settings_pickup_check') THEN
    ALTER TABLE public.shipping_settings
      ADD CONSTRAINT shipping_settings_pickup_check
      CHECK (pickup_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND pickup_to ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
  END IF;
END $$;

-- Fila inicial en modo fijo. El origen se prellena con el teléfono de la tienda;
-- la dirección se captura en el panel (calle, número y colonia por separado).
INSERT INTO public.shipping_settings (id, origin)
VALUES (true, '{"name": "Oro Nacional", "phone": "3316083664", "city": "Guadalajara", "state": "JA"}'::jsonb)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.shipping_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shipping_settings FROM anon, authenticated;

-- ============================================
-- 2. Secreto del webhook (solo servidor)
-- ============================================
CREATE TABLE IF NOT EXISTS public.admin_private_settings (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  pricing_password_hash TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID
);
INSERT INTO public.admin_private_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.admin_private_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_private_settings FROM anon, authenticated;

-- Secreto de firma del webhook de Envia (auth_token de GET /webhooks).
-- ENVIA_WEBHOOK_SECRET en Vercel tiene prioridad.
ALTER TABLE public.admin_private_settings
  ADD COLUMN IF NOT EXISTS envia_webhook_secret TEXT;

-- ============================================
-- 3. Pedidos: datos de Envia y rastreo
-- ============================================
-- tracking_number, shipping_carrier y shipping_method son de la 064; se
-- agregan aquí también por si acaso (no cambian si ya existen).
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS tracking_number TEXT,
  ADD COLUMN IF NOT EXISTS shipping_carrier TEXT,
  -- Cotización del checkout
  ADD COLUMN IF NOT EXISTS envia_carrier TEXT,
  ADD COLUMN IF NOT EXISTS envia_service TEXT,
  ADD COLUMN IF NOT EXISTS envia_quoted_cost NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS shipping_charged NUMERIC(10, 2),
  -- Guía
  ADD COLUMN IF NOT EXISTS envia_shipment_id TEXT,
  ADD COLUMN IF NOT EXISTS envia_label_url TEXT,
  ADD COLUMN IF NOT EXISTS envia_track_url TEXT,
  ADD COLUMN IF NOT EXISTS envia_label_cost NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS envia_label_created_at TIMESTAMPTZ,
  -- {weightKg, lengthCm, widthCm, heightCm}
  ADD COLUMN IF NOT EXISTS envia_package JSONB,
  -- Recolección
  ADD COLUMN IF NOT EXISTS pickup_confirmation TEXT,
  ADD COLUMN IF NOT EXISTS pickup_date DATE,
  -- Rastreo
  ADD COLUMN IF NOT EXISTS tracking_status TEXT,
  ADD COLUMN IF NOT EXISTS tracking_events JSONB,
  ADD COLUMN IF NOT EXISTS tracking_updated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_orders_tracking_number ON public.orders (tracking_number)
  WHERE tracking_number IS NOT NULL;

-- ============================================
-- 4. Webhooks recibidos (deduplicar por X-Webhook-Id)
-- ============================================
CREATE TABLE IF NOT EXISTS public.envia_webhook_events (
  id TEXT PRIMARY KEY,
  event TEXT,
  tracking_number TEXT,
  status TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_envia_webhook_events_received ON public.envia_webhook_events (received_at);

ALTER TABLE public.envia_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.envia_webhook_events FROM anon, authenticated;
