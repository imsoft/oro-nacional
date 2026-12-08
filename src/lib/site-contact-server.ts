// Datos de contacto vigentes — SOLO servidor (sin caché: correos y rutas de API).
// Configuración (store_settings, migración 066) encima de site-contact.ts.
// Para páginas usa getCachedSiteContact (site-contact-cache.ts).
import { createAdminClient } from "@/lib/supabase/admin";
import { supabase as anonClient } from "@/lib/supabase/client";
import { DEFAULT_SITE_CONTACT, resolveSiteContact, type SiteContactInfo } from "./site-contact-settings";

if (typeof window !== "undefined") {
  throw new Error("site-contact-server solo puede usarse en el servidor");
}

export async function getSiteContact(): Promise<SiteContactInfo> {
  try {
    const client = createAdminClient() ?? anonClient;
    if (!client) return DEFAULT_SITE_CONTACT;
    // select("*"): funciona antes y después de la 066
    const { data, error } = await client.from("store_settings").select("*").limit(1).maybeSingle();
    if (error || !data) return DEFAULT_SITE_CONTACT;
    return resolveSiteContact(data as Record<string, unknown>);
  } catch {
    return DEFAULT_SITE_CONTACT;
  }
}
