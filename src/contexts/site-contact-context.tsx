"use client";

// Datos de contacto vigentes para los componentes del navegador (pie,
// Contacto, botones de WhatsApp). El layout los lee en el servidor
// (getCachedSiteContact) y los pasa aquí; sin proveedor se usan los de
// site-contact.ts.
import { createContext, useContext, type ReactNode } from "react";
import { useLocale } from "next-intl";
import { DEFAULT_SITE_CONTACT, type SiteContactInfo } from "@/lib/site-contact-settings";

const SiteContactContext = createContext<SiteContactInfo>(DEFAULT_SITE_CONTACT);

export function SiteContactProvider({ value, children }: { value: SiteContactInfo; children: ReactNode }) {
  return <SiteContactContext.Provider value={value}>{children}</SiteContactContext.Provider>;
}

export function useSiteContact(): SiteContactInfo {
  return useContext(SiteContactContext);
}

/** Horario de Configuración en el idioma actual, o el texto de la página si está vacío. */
export function useSiteHours(fallback: string): string {
  const contact = useSiteContact();
  const locale = useLocale();
  return (locale === "en" ? contact.hours.en : contact.hours.es) ?? fallback;
}
