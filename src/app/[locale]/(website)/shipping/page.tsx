import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { JsonLd, getBreadcrumbSchema } from "@/components/seo/json-ld";
import { ICONS, InfoCta, InfoHeader, InfoIcon, InfoSection } from "@/components/info/info-parts";
import { buildPageMetadata, localizedUrl, toSiteLocale } from "@/lib/seo";
import { getCachedSiteContact } from "@/lib/site-contact-cache";

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "shipping.meta" });
  return buildPageMetadata({ path: "/shipping", locale, title: t("title"), description: t("description") });
}

/**
 * Envíos con el lenguaje del rediseño 2026 (no viene en el diseño). No muestra
 * montos: el costo de envío se calcula al finalizar el pedido y el cliente aún
 * no define la tarifa (ver docs/REDISENO.md, «Pendiente del cliente»).
 */
const ShippingPage = async ({ params }: { params: Params }) => {
  const locale = toSiteLocale((await params).locale);
  const contact = await getCachedSiteContact();
  const t = await getTranslations({ locale, namespace: "shipping" });
  const tFaq = await getTranslations({ locale, namespace: "faq" });
  const tFooter = await getTranslations({ locale, namespace: "site.footer" });

  const steps = t.raw("steps.items") as { title: string; text: string }[];
  const packaging = t.raw("packaging.items") as string[];
  const faqItems = t.raw("faq.items") as { q: string; a: string }[];

  const cards = [
    { icon: ICONS.map, title: t("how.coverageTitle"), text: t("how.coverageText") },
    { icon: ICONS.tag, title: t("how.costTitle"), text: t("how.costText") },
    { icon: ICONS.shield, title: t("how.insuredTitle"), text: t("how.insuredText") },
    { icon: ICONS.truck, title: t("how.trackingTitle"), text: t("how.trackingText") },
  ];

  const breadcrumb = getBreadcrumbSchema([
    { name: tFaq("home"), url: localizedUrl("", locale) },
    { name: t("breadcrumb"), url: localizedUrl("/shipping", locale) },
  ]);

  return (
    <>
      <JsonLd data={breadcrumb} />
      <Navbar />
      <main className="on-site on-info">
        <InfoHeader locale={locale} current="shipping" eyebrow={t("eyebrow")} title={t("title")} lead={t("subtitle")} />

        <InfoSection id="como-enviamos" eyebrow={t("how.eyebrow")} title={t("how.title")}>
          <div className="in-cards">
            {cards.map((card) => (
              <article key={card.title} className="in-card">
                <InfoIcon>{card.icon}</InfoIcon>
                <h3>{card.title}</h3>
                <p>{card.text}</p>
              </article>
            ))}
          </div>
        </InfoSection>

        <InfoSection id="paso-a-paso" eyebrow={t("steps.eyebrow")} title={t("steps.title")}>
          <ol className="in-steps">
            {steps.map((step) => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </InfoSection>

        <InfoSection id="empaque" eyebrow={t("packaging.eyebrow")} title={t("packaging.title")}>
          <ul className="in-list">
            {packaging.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </InfoSection>

        <InfoSection id="tienda" eyebrow={t("store.eyebrow")} title={t("store.title")} intro={t("store.text")}>
          <div className="in-store">
            <div className="in-store-it">
              <InfoIcon>{ICONS.map}</InfoIcon>
              <div>
                <span className="eyebrow">{t("store.address")}</span>
                <span className="in-v">{contact.fullAddress}</span>
                <a className="in-a" href={contact.mapsUrl} target="_blank" rel="noopener noreferrer">
                  {t("store.maps")}
                </a>
              </div>
            </div>
            <div className="in-store-it">
              <InfoIcon>{ICONS.clock}</InfoIcon>
              <div>
                <span className="eyebrow">{t("store.hours")}</span>
                {tFooter("hours")
                  .split(" · ")
                  .map((line) => (
                    <span key={line} className="in-v">
                      {line}
                    </span>
                  ))}
              </div>
            </div>
          </div>
        </InfoSection>

        <InfoSection id="preguntas" eyebrow={t("faq.eyebrow")} title={t("faq.title")}>
          <div className="in-faq">
            {faqItems.map((item) => (
              <details key={item.q}>
                <summary>
                  <h3 className="in-q">{item.q}</h3>
                </summary>
                <p className="in-faq-a">{item.a}</p>
              </details>
            ))}
          </div>
        </InfoSection>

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

export default ShippingPage;
