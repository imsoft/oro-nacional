// Datos de contacto vigentes con caché, para el layout y las páginas. SOLO servidor.
// Se invalida con SITE_CONTACT_TAG al guardar Configuración
// (/api/admin/revalidate con target «contact»).
import { unstable_cache } from "next/cache";
import { getSiteContact } from "./site-contact-server";

export const SITE_CONTACT_TAG = "site-contact";

export const getCachedSiteContact = unstable_cache(getSiteContact, ["site-contact-v1"], {
  tags: [SITE_CONTACT_TAG],
  revalidate: 600,
});
