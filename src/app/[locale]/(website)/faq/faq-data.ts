import { SITE_CONTACT } from "@/lib/site-contact";
import type { SiteContactInfo } from "@/lib/site-contact-settings";

// Categorías y preguntas del FAQ (claves de traducción bajo el namespace `faq`).
// Se comparte entre la página (contenido visible) y el layout (schema FAQPage)
// para que el JSON-LD siempre coincida con lo que ve el usuario.
export const faqCategories = [
  {
    id: "broqueles",
    titleKey: "categories.products",
    questions: ["products.gold", "products.maker", "products.size", "products.upcoming"],
  },
  {
    id: "compra-y-pago",
    titleKey: "categories.purchase",
    questions: [
      "purchase.discount",
      "purchase.packages",
      "purchase.minimum",
      "purchase.payment",
      "purchase.installments",
      "purchase.secure",
    ],
  },
  {
    id: "envios",
    titleKey: "categories.shipping",
    questions: ["shipping.coverage", "shipping.cost", "shipping.tracking", "shipping.store"],
  },
  {
    id: "problemas",
    titleKey: "categories.changes",
    questions: ["changes.damaged", "changes.change"],
  },
  {
    id: "oro-nacional",
    titleKey: "categories.about",
    questions: ["about.location", "about.contact", "about.wholesale"],
  },
] as const;

/**
 * Valores que se insertan en las respuestas. El contacto sale siempre de
 * Configuración (con src/lib/site-contact.ts de respaldo); el horario, de
 * Configuración o del texto del pie (site.footer.hours).
 */
export function faqValues(hours: string, contact: Pick<SiteContactInfo, "fullAddress" | "phoneDisplay" | "email"> = SITE_CONTACT) {
  return {
    address: contact.fullAddress,
    phone: contact.phoneDisplay,
    email: contact.email,
    hours,
  };
}
