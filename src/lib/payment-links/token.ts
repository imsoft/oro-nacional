// Token secreto de los enlaces a meses (/pago/[id]?t=...) — SOLO servidor.
// Usa la misma columna orders.access_token que los pedidos de broqueles
// (migración 062): 24 bytes aleatorios en base64url y comparación en tiempo
// constante. Los enlaces viejos no tienen token: siguen funcionando, pero sin
// mostrar datos completos del cliente ni dejar cambiar el correo.
import { randomBytes, timingSafeEqual } from 'crypto';

export function newAccessToken(): string {
  return randomBytes(24).toString('base64url');
}

/** Compara el token sin filtrar tiempos. Falso si falta alguno. */
export function accessTokenMatches(stored: string | null | undefined, given: string | null | undefined): boolean {
  if (!stored || !given) return false;
  const a = Buffer.from(stored);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Acceso a un enlace a meses:
 * - 'token': el pedido tiene token y el que llegó coincide.
 * - 'legacy': pedido viejo sin token guardado (acceso limitado).
 * - null: el pedido tiene token y no llegó o no coincide.
 */
export function linkAccess(stored: string | null | undefined, given: string | null | undefined): 'token' | 'legacy' | null {
  if (!stored) return 'legacy';
  return accessTokenMatches(stored, given) ? 'token' : null;
}

/** Correo enmascarado: j***@g***.com */
export function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!user || !domain) return '***';
  const dot = domain.lastIndexOf('.');
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : '';
  return `${user[0]}***@${host[0] ?? ''}***${tld}`;
}

/** Teléfono enmascarado: solo los últimos 4 dígitos. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 4 ? `*** *** ${digits.slice(-4)}` : '***';
}
