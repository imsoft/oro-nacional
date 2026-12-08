/**
 * Datos de contacto y redes sociales de Oro Nacional.
 *
 * Fuente única para los valores por defecto: se usan como respaldo cuando la
 * configuración de la tienda (store_settings) aún no se ha cargado o no está
 * disponible, y en metadatos / JSON-LD que no leen la base de datos.
 */
export const SITE_CONTACT = {
  phone: "3316083664",
  phoneDisplay: "33 1608 3664",
  phoneE164: "+523316083664",
  phoneIntlDisplay: "+52 33 1608 3664",
  phoneHref: "tel:+523316083664",
  email: "hola@oronacional.com",
  emailHref: "mailto:hola@oronacional.com",
  streetAddress: "Magno Centro Joyero, San Juan de Dios, interior #4041",
  city: "Guadalajara",
  state: "Jalisco",
  countryCode: "MX",
  /** Dirección completa con calles y código postal (Nosotros y Contacto). */
  fullAddress:
    "Magno Centro Joyero San Juan de Dios, interior #4041, Dionisio Rodríguez 14, P.º Hospicio 22, San Juan de Dios, 44360 Guadalajara, Jal.",
  mapsUrl: "https://maps.app.goo.gl/GBnsUNi5fe9QNEDj8",
  website: "www.oronacional.com",
  facebookUrl: "https://www.facebook.com/profile.php?id=61579417826319",
  instagramUrl: "https://www.instagram.com/nacionaloro/",
  instagramHandle: "@nacionaloro",
  tiktokUrl: "https://www.tiktok.com/@oro.nacional0",
  tiktokHandle: "@oro.nacional0",
} as const;

/**
 * Horario de la tienda tal como se muestra en la página de contacto
 * (contact.hoursWeekdays / hoursSaturday / hoursSunday). Domingo: cerrado.
 */
export const SITE_OPENING_HOURS = [
  {
    days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
    opens: "10:00",
    closes: "19:00",
  },
  { days: ["Saturday"], opens: "10:00", closes: "15:00" },
] as const;

/**
 * Datos de la empresa para los textos legales (privacidad y términos).
 * Domicilio: por ahora el de la tienda; si el domicilio fiscal es otro,
 * cámbialo aquí.
 */
export const SITE_LEGAL = {
  companyName: "Oro Nacional S.A. de C.V.",
  address: `${SITE_CONTACT.streetAddress}, ${SITE_CONTACT.city}, ${SITE_CONTACT.state}, México`,
} as const;
