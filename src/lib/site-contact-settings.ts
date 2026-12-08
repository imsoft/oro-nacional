// Datos de contacto vigentes: los de Configuración (store_settings) encima de
// los de site-contact.ts. Sin dependencias de servidor: lo usan el servidor
// (site-contact-server.ts), el contexto del navegador y el panel.
//
// Solo se toman de la base cuando la migración 066 ya se corrió (columna
// instagram_url presente): antes de eso el teléfono, el correo y la dirección
// de store_settings no salían en el sitio y podían estar desactualizados.
import { SITE_CONTACT } from "./site-contact";

/** Columna de store_settings que indica que la migración 066 ya se corrió. */
export const STORE_SETTINGS_066_MARKER = "instagram_url";

export interface SiteContactInfo {
  /** 10 dígitos nacionales (WhatsApp y tel:) */
  phone: string;
  phoneDisplay: string;
  phoneE164: string;
  phoneIntlDisplay: string;
  phoneHref: string;
  email: string;
  emailHref: string;
  streetAddress: string;
  city: string;
  state: string;
  countryCode: string;
  /** Dirección completa (pie, Contacto, Nosotros) */
  fullAddress: string;
  mapsUrl: string;
  website: string;
  facebookUrl: string;
  instagramUrl: string;
  instagramHandle: string;
  tiktokUrl: string;
  tiktokHandle: string;
  /** Horario de Configuración por idioma; null = el texto de la página (messages) */
  hours: { es: string | null; en: string | null };
}

/** Valores de site-contact.ts (respaldo). */
export const DEFAULT_SITE_CONTACT: SiteContactInfo = {
  phone: SITE_CONTACT.phone,
  phoneDisplay: SITE_CONTACT.phoneDisplay,
  phoneE164: SITE_CONTACT.phoneE164,
  phoneIntlDisplay: SITE_CONTACT.phoneIntlDisplay,
  phoneHref: SITE_CONTACT.phoneHref,
  email: SITE_CONTACT.email,
  emailHref: SITE_CONTACT.emailHref,
  streetAddress: SITE_CONTACT.streetAddress,
  city: SITE_CONTACT.city,
  state: SITE_CONTACT.state,
  countryCode: SITE_CONTACT.countryCode,
  fullAddress: SITE_CONTACT.fullAddress,
  mapsUrl: SITE_CONTACT.mapsUrl,
  website: SITE_CONTACT.website,
  facebookUrl: SITE_CONTACT.facebookUrl,
  instagramUrl: SITE_CONTACT.instagramUrl,
  instagramHandle: SITE_CONTACT.instagramHandle,
  tiktokUrl: SITE_CONTACT.tiktokUrl,
  tiktokHandle: SITE_CONTACT.tiktokHandle,
  hours: { es: null, en: null },
};

const clean = (value: unknown, max = 300): string | null =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Teléfono de México en sus formatos. Acepta «33 1608 3664», «+52 33 1608
 * 3664» o «5213316083664». null si no son 10 dígitos nacionales.
 */
export function parseMxPhone(raw: unknown) {
  if (typeof raw !== "string") return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 13 && digits.startsWith("521")) digits = digits.slice(3);
  else if (digits.length === 12 && digits.startsWith("52")) digits = digits.slice(2);
  if (digits.length !== 10) return null;
  const display = `${digits.slice(0, 2)} ${digits.slice(2, 6)} ${digits.slice(6)}`;
  return {
    phone: digits,
    phoneDisplay: display,
    phoneE164: `+52${digits}`,
    phoneIntlDisplay: `+52 ${display}`,
    phoneHref: `tel:+52${digits}`,
  };
}

type Network = "instagram" | "facebook" | "tiktok";

const NETWORK_HOSTS: Record<Network, RegExp> = {
  instagram: /(^|\.)instagram\.com$/i,
  facebook: /(^|\.)(facebook\.com|fb\.com)$/i,
  tiktok: /(^|\.)tiktok\.com$/i,
};

/**
 * Enlace de una red social a partir de lo que se captura en Configuración:
 * un enlace completo (de esa red) o el usuario («@nacionaloro»). null si no
 * es válido, para no publicar un enlace roto.
 */
export function socialUrl(network: Network, raw: unknown): string | null {
  const value = clean(raw);
  if (!value) return null;
  if (/^https?:\/\//i.test(value) || /^(www\.)?[a-z0-9-]+\.com\//i.test(value)) {
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
      if (url.protocol !== "https:" && url.protocol !== "http:") return null;
      if (!NETWORK_HOSTS[network].test(url.hostname)) return null;
      url.protocol = "https:";
      return url.toString();
    } catch {
      return null;
    }
  }
  const handle = value.replace(/^@/, "");
  if (!/^[A-Za-z0-9._-]{1,60}$/.test(handle)) return null;
  if (network === "instagram") return `https://www.instagram.com/${handle}/`;
  if (network === "tiktok") return `https://www.tiktok.com/@${handle}`;
  return `https://www.facebook.com/${handle}`;
}

/** «@usuario» a partir del enlace de Instagram o TikTok. */
export function socialHandle(url: string): string | null {
  try {
    const first = new URL(url).pathname.split("/").filter(Boolean)[0];
    return first ? `@${first.replace(/^@/, "")}` : null;
  } catch {
    return null;
  }
}

/**
 * Combina la fila de store_settings con los valores de respaldo. Cada dato
 * vacío o no válido se queda con el de site-contact.ts.
 */
export function resolveSiteContact(row: Record<string, unknown> | null | undefined): SiteContactInfo {
  if (!row || !(STORE_SETTINGS_066_MARKER in row)) return DEFAULT_SITE_CONTACT;
  const out: SiteContactInfo = { ...DEFAULT_SITE_CONTACT, hours: { es: null, en: null } };

  const phone = parseMxPhone(row.phone);
  if (phone) Object.assign(out, phone);

  const email = clean(row.contact_email, 200);
  if (email && EMAIL_RE.test(email)) {
    out.email = email;
    out.emailHref = `mailto:${email}`;
  }

  const address = clean(row.address);
  if (address && address !== SITE_CONTACT.fullAddress) {
    out.fullAddress = address;
    // La línea corta (datos estructurados) también es la capturada
    out.streetAddress = address;
  }

  const instagram = socialUrl("instagram", row.instagram_url);
  if (instagram) {
    out.instagramUrl = instagram;
    out.instagramHandle = socialHandle(instagram) ?? out.instagramHandle;
  }
  const facebook = socialUrl("facebook", row.facebook_url);
  if (facebook) out.facebookUrl = facebook;
  const tiktok = socialUrl("tiktok", row.tiktok_url);
  if (tiktok) {
    out.tiktokUrl = tiktok;
    out.tiktokHandle = socialHandle(tiktok) ?? out.tiktokHandle;
  }

  out.hours = { es: clean(row.opening_hours), en: clean(row.opening_hours_en) };
  return out;
}

/**
 * Dirección corta para el pie del sitio: si la capturada es la misma que la
 * de respaldo, «calle, ciudad, estado» como antes; si no, la capturada.
 */
export function footerAddress(contact: SiteContactInfo): string {
  return contact.fullAddress === SITE_CONTACT.fullAddress
    ? `${SITE_CONTACT.streetAddress}, ${SITE_CONTACT.city}, ${SITE_CONTACT.state}`
    : contact.fullAddress;
}
