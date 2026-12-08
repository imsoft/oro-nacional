import { getTranslations } from "next-intl/server";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { InfoCta, InfoHeader } from "@/components/info/info-parts";
import { toSiteLocale } from "@/lib/seo";
import { faqCategories, faqValues } from "./faq-data";
import { getCachedSiteContact } from "@/lib/site-contact-cache";

type Params = Promise<{ locale: string }>;

/**
 * Preguntas frecuentes con el lenguaje del rediseño 2026. Las respuestas
 * van en <details>: siempre están en el HTML (coinciden con el FAQPage del
 * layout) y el acordeón funciona sin JavaScript.
 */
const FAQPage = async ({ params }: { params: Params }) => {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "faq" });
  const tFooter = await getTranslations({ locale, namespace: "site.footer" });
  const contact = await getCachedSiteContact();
  const values = faqValues(contact.hours[locale] || tFooter("hours"), contact);

  return (
    <>
      <Navbar />
      <main className="on-site on-info">
        <InfoHeader locale={locale} current="faq" eyebrow={t("eyebrow")} title={t("title")} lead={t("subtitle")} />

        <nav className="wrap in-sec in-jump" aria-label={t("jump")}>
          <ul>
            {faqCategories.map((category) => (
              <li key={category.id}>
                <a href={`#${category.id}`}>
                  {t(category.titleKey)}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {faqCategories.map((category) => (
          <section
            key={category.id}
            className="wrap in-sec"
            id={category.id}
            aria-labelledby={`${category.id}-t`}
          >
            <div className="in-box">
              <h2 id={`${category.id}-t`} className="h2 in-cat">
                {t(category.titleKey)}
              </h2>
              <div className="in-faq">
                {category.questions.map((key) => (
                  <details key={key}>
                    <summary>
                      <h3 className="in-q">{t(`questions.${key}.q`)}</h3>
                    </summary>
                    <p className="in-faq-a">{t(`questions.${key}.a`, values)}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>
        ))}

        <InfoCta
          title={t("cta.title")}
          text={t("cta.text")}
          whatsappLabel={t("cta.whatsapp")}
          contactLabel={t("cta.contact")}
        />
      </main>
      <Footer />
    </>
  );
};

export default FAQPage;
