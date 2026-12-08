-- ============================================================================
-- 073 · Mensajes de contacto: solo el servidor los crea
-- ============================================================================
-- ORDEN IMPORTANTE: correr esta migración DESPUÉS de publicar en producción el
-- código que manda el formulario de contacto a /api/email/contact (rama
-- rediseno, «fix(seguridad): contacto por API con límite»). El código anterior
-- (main) inserta en contact_messages desde el navegador con la llave pública
-- (anon); si esta migración se corre antes, el formulario de contacto de
-- producción deja de guardar mensajes hasta que se publique el código nuevo.
--
-- Por qué: con la política de INSERT pública de la 072, cualquiera con la
-- llave anon podía crear mensajes sin límite y después pedir a
-- /api/email/contact los correos (aviso al equipo y confirmación al
-- «cliente», a cualquier dirección), es decir, mandar correo desde el dominio
-- de la tienda. Ahora la ruta /api/email/contact valida, limita por IP y por
-- correo, verifica la sesión en el servidor e inserta con service role, que
-- ignora RLS.
--
-- Se quita la política de INSERT pública. Siguen igual: el admin
-- (contact_messages_admin_all, de la 072) y que cada cliente lea sus propios
-- mensajes.
--
-- Se puede correr más de una vez. Sin BEGIN/COMMIT.
-- ============================================================================

DROP POLICY IF EXISTS "Anyone can insert contact messages" ON public.contact_messages;

-- Por si quedó alguna otra política solo de INSERT con otro nombre
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'contact_messages'
      AND cmd = 'INSERT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.contact_messages', pol.policyname);
  END LOOP;
END $$;

-- RLS sigue activa (072); se repite por si la 072 no se corrió completa
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

-- Comprobación (debe devolver 0 filas):
--   select policyname from pg_policies
--   where schemaname = 'public' and tablename = 'contact_messages' and cmd = 'INSERT';
