import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendEmailConfirmation } from '@/lib/email/resend';
import { getClientIp, rateLimit, retryAfterHeaders } from '@/lib/security/rate-limit';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_EMAIL_LENGTH = 254;

// Límite de envíos por IP y por correo (compartido entre instancias si
// Upstash está configurado; si no, en memoria de la instancia).
const LIMIT_IP = { limit: 5, windowSec: 10 * 60 };
const LIMIT_EMAIL = { limit: 3, windowSec: 10 * 60 };

// La respuesta es idéntica exista o no la cuenta (no revelar qué correos están registrados)
const genericSuccess = () => NextResponse.json({ success: true });

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);

    const rawEmail = body && typeof body.email === 'string' ? body.email : '';
    const email = rawEmail.trim().toLowerCase();
    const locale: 'es' | 'en' = body?.locale === 'en' ? 'en' : 'es';
    // El `name` enviado por el cliente se ignora a propósito: el saludo usa
    // el nombre guardado en el perfil, para que nadie pueda inyectar texto
    // en un correo enviado desde nuestro dominio.

    if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(email)) {
      return NextResponse.json({ success: false, error: 'Invalid email' }, { status: 400 });
    }

    const limited = await rateLimit([
      { key: `resend-verification:ip:${getClientIp(request.headers)}`, ...LIMIT_IP },
      { key: `resend-verification:email:${email}`, ...LIMIT_EMAIL },
    ]);
    if (!limited.ok) {
      return NextResponse.json(
        { success: false, error: 'Too many requests', code: 'rate_limited' },
        { status: 429, headers: retryAfterHeaders(limited) }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !anonKey) {
      console.error('resend-verification: Supabase environment variables are missing');
      return genericSuccess();
    }

    // Reenvío estándar de Supabase (correo de Supabase, sin diseño propio).
    // Supabase solo lo envía a cuentas existentes sin confirmar.
    const resendWithSupabase = async () => {
      const anonClient = createClient(supabaseUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { error } = await anonClient.auth.resend({ type: 'signup', email });
      if (error) {
        console.error('resend-verification: Supabase resend failed:', error.message);
      }
    };

    // Sin service role key: usar el reenvío estándar de Supabase
    if (!serviceRoleKey) {
      await resendWithSupabase();
      return genericSuccess();
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Solo se envía a cuentas que existen y aún no están confirmadas
    const { data: profile, error: profileError } = await adminClient
      .from('profiles')
      .select('id, full_name')
      .eq('email', email)
      .maybeSingle();

    if (profileError) {
      console.error('resend-verification: profile lookup failed:', profileError.message);
      return genericSuccess();
    }

    if (!profile) {
      return genericSuccess();
    }

    const { data: userData, error: userError } = await adminClient.auth.admin.getUserById(profile.id);

    if (userError || !userData?.user || userData.user.email_confirmed_at) {
      return genericSuccess();
    }

    // Enlace de acceso para la cuenta sin confirmar. Se usa `magiclink` y no
    // `signup` porque `signup` exige mandar una contraseña: no hay que tocar la
    // contraseña de una cuenta ajena por pedir un correo. Al abrirlo, Supabase
    // marca el correo como confirmado e inicia la sesión, igual que el enlace
    // de registro. El enlace solo llega al buzón de la cuenta.
    const { data, error } = await adminClient.auth.admin.generateLink({
      type: 'magiclink',
      email,
    });

    if (error || !data?.properties?.action_link) {
      if (error) {
        console.error('resend-verification: generateLink failed:', error.message);
      }
      await resendWithSupabase();
      return genericSuccess();
    }

    const storedName = typeof profile.full_name === 'string' ? profile.full_name.trim() : '';
    const customerName = storedName || email.split('@')[0];

    const result = await sendEmailConfirmation(
      customerName,
      email,
      data.properties.action_link,
      locale
    );

    if (!result.success) {
      console.error('resend-verification: email send failed:', result.error);
    }

    return genericSuccess();
  } catch (error) {
    console.error('Error in resend-verification:', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
