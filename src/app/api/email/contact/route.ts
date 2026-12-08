import { NextRequest, NextResponse } from 'next/server';
import {
  sendContactFormNotificationEmail,
  sendContactConfirmationEmail,
} from '@/lib/email/resend';
import { createAdminClient } from '@/lib/supabase/admin';
import { validateContactBody, greetingName } from '@/lib/contact/submission';
import { getClientIp, rateLimit, retryAfterHeaders } from '@/lib/security/rate-limit';
import { verifyTurnstile } from '@/lib/security/turnstile';
import type { ContactMessage } from '@/types/contact';

// Formulario «Escríbenos» de Contacto. El navegador manda el formulario
// completo; aquí se valida, se aplica el límite por IP y por correo, se
// guarda con service role (desde la migración 073 el público ya no puede
// insertar en contact_messages) y se envían los correos.

const MAX_BODY = 12_000;
const LIMIT_IP_SHORT = { limit: 5, windowSec: 10 * 60 };
const LIMIT_IP_DAY = { limit: 20, windowSec: 24 * 60 * 60 };
const LIMIT_EMAIL = { limit: 3, windowSec: 60 * 60 };

const fail = (status: number, code: string, extra: Record<string, unknown> = {}, headers?: HeadersInit) =>
  NextResponse.json({ success: false, code, ...extra }, { status, headers });

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request.headers);
    const byIp = await rateLimit([
      { key: `contact:ip:${ip}`, ...LIMIT_IP_SHORT },
      { key: `contact:ip-day:${ip}`, ...LIMIT_IP_DAY },
    ]);
    if (!byIp.ok) return fail(429, 'rate_limited', {}, retryAfterHeaders(byIp));

    const raw = await request.text();
    if (raw.length > MAX_BODY) return fail(400, 'invalid', { fields: ['message'] });
    let body: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('body');
      body = parsed as Record<string, unknown>;
    } catch {
      return fail(400, 'invalid');
    }

    const result = validateContactBody(body);
    if (!result.ok) {
      // Bot: se responde como si se hubiera enviado, sin guardar ni mandar nada
      if (result.bot) return NextResponse.json({ success: true });
      return fail(400, 'invalid', { fields: result.fields });
    }
    const input = result.value;

    const byEmail = await rateLimit([{ key: `contact:email:${input.email}`, ...LIMIT_EMAIL }]);
    if (!byEmail.ok) return fail(429, 'rate_limited', {}, retryAfterHeaders(byEmail));

    if (!(await verifyTurnstile(body.turnstileToken, ip))) return fail(403, 'captcha');

    const admin = createAdminClient();
    if (!admin) {
      console.error('[Contact] SUPABASE_SERVICE_ROLE_KEY no está configurada');
      return fail(503, 'unavailable');
    }

    // Sesión (opcional) verificada aquí: el mensaje queda ligado a la cuenta
    let userId: string | null = null;
    const auth = request.headers.get('authorization');
    if (auth?.startsWith('Bearer ')) {
      const { data } = await admin.auth.getUser(auth.slice(7));
      userId = data.user?.id ?? null;
    }

    const { data: inserted, error: insertError } = await admin
      .from('contact_messages')
      .insert({
        name: input.name,
        email: input.email,
        phone: input.phone,
        subject: input.subject,
        message: input.message,
        user_id: userId,
        status: 'pending',
        // Se notifica en esta misma petición
        notified_at: new Date().toISOString(),
      })
      .select('*')
      .single();

    if (insertError || !inserted) {
      console.error('[Contact] No se pudo guardar el mensaje:', insertError?.message);
      return fail(500, 'insert_failed');
    }
    const message = inserted as ContactMessage;

    // Los correos no deben impedir que el mensaje quede registrado
    const adminEmailResult = await sendContactFormNotificationEmail(message, input.locale);
    if (!adminEmailResult.success) {
      console.error('[Contact] Error al avisar al equipo:', adminEmailResult.error);
    }
    // Asunto fijo; el saludo omite nombres que parezcan enlaces o correos
    const customerEmailResult = await sendContactConfirmationEmail(
      greetingName(message.name),
      message.email,
      input.locale
    );
    if (!customerEmailResult.success) {
      console.error('[Contact] Error al confirmar al cliente:', customerEmailResult.error);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[Contact] Error inesperado:', error);
    return fail(500, 'server_error');
  }
}
