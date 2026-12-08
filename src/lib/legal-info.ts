// Datos de la empresa para las páginas legales (SOLO servidor).
// Toma razón social, RFC y domicilio fiscal de store_settings (columnas de la
// migración 062, que se capturan en Configuración del panel) y, si faltan o la
// migración no se ha corrido, usa SITE_LEGAL de site-contact.ts.
import { createAdminClient } from "@/lib/supabase/admin";
import { supabase as anonClient } from "@/lib/supabase/client";
import { SITE_LEGAL } from "@/lib/site-contact";

if (typeof window !== "undefined") {
  throw new Error("legal-info solo puede usarse en el servidor");
}

export interface LegalCompany {
  companyName: string;
  address: string;
  rfc: string | null;
}

const clean = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

export async function getLegalCompany(): Promise<LegalCompany> {
  const fallback: LegalCompany = { companyName: SITE_LEGAL.companyName, address: SITE_LEGAL.address, rfc: null };
  try {
    const client = createAdminClient() ?? anonClient;
    // select("*"): funciona antes y después de la 062 (sin columnas nuevas solo no las trae)
    const { data, error } = await client.from("store_settings").select("*").limit(1).maybeSingle();
    if (error || !data) return fallback;
    const row = data as Record<string, unknown>;
    return {
      companyName: clean(row.legal_name) ?? fallback.companyName,
      address: clean(row.legal_address) ?? fallback.address,
      rfc: clean(row.legal_rfc),
    };
  } catch {
    return fallback;
  }
}
