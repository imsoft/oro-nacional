import { getTranslations } from "next-intl/server";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { ContactView } from "@/components/contact/contact-view";
import { CONTACT_FAQ_COUNT } from "@/components/contact/faq";
import { getSectionSlots } from "@/lib/site-content/server";
import { JsonLd, getFAQSchema, getLocalBusinessSchema } from "@/components/seo/json-ld";
import { getCachedSiteContact } from "@/lib/site-contact-cache";

/** Contacto del rediseño 2026 (Contacto.dc.html). */
const ContactPage = async ({ params }: { params: Promise<{ locale: string }> }) => {
  const { locale } = await params;
  const schemaLocale = locale === "en" ? "en" : "es";
  const t = await getTranslations({ locale: schemaLocale, namespace: "contactPage.faq" });
  const sections = await getSectionSlots("contact");
  const contact = await getCachedSiteContact();
  const faqs = Array.from({ length: CONTACT_FAQ_COUNT }, (_, i) => ({
    question: t(`q${i + 1}`),
    answer: t(`a${i + 1}`),
  }));

  return (
    <>
      <JsonLd data={getLocalBusinessSchema(schemaLocale, contact)} />
      <JsonLd data={getFAQSchema(faqs)} />
      <Navbar />
      <ContactView sections={sections} />
      <Footer />
    </>
  );
};

export default ContactPage;
