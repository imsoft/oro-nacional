import { getTranslations } from "next-intl/server";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { JsonLd, getBreadcrumbSchema } from "@/components/seo/json-ld";
import { ICONS, InfoCta, InfoHeader, InfoIcon, InfoSection } from "@/components/info/info-parts";
import { localizedUrl, toSiteLocale } from "@/lib/seo";

type Params = Promise<{ locale: string }>;

/** Cuidados de los broqueles de oro 10K con el lenguaje del rediseño 2026. */
const CarePage = async ({ params }: { params: Params }) => {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "care" });
  const tFaq = await getTranslations({ locale, namespace: "faq" });

  const steps = t.raw("clean.steps") as { title: string; text: string }[];
  const avoid = t.raw("habits.avoid") as string[];
  const doItems = t.raw("habits.do") as string[];
  const special = [
    { icon: ICONS.gem, title: t("special.stonesTitle"), text: t("special.stonesText") },
    { icon: ICONS.store, title: t("special.shopTitle"), text: t("special.shopText") },
    { icon: ICONS.box, title: t("special.storageTitle"), text: t("special.storageText") },
  ];

  const breadcrumb = getBreadcrumbSchema([
    { name: tFaq("home"), url: localizedUrl("", locale) },
    { name: t("breadcrumb"), url: localizedUrl("/care", locale) },
  ]);

  return (
    <>
      <JsonLd data={breadcrumb} />
      <Navbar />
      <main className="on-site on-info">
        <InfoHeader locale={locale} current="care" eyebrow={t("eyebrow")} title={t("title")} lead={t("subtitle")} />

        <InfoSection id="limpieza" eyebrow={t("clean.eyebrow")} title={t("clean.title")} intro={t("clean.intro")}>
          <ol className="in-steps">
            {steps.map((step) => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </InfoSection>

        <InfoSection id="habitos" eyebrow={t("habits.eyebrow")} title={t("habits.title")}>
          <div className="in-two">
            <div className="in-panel warn">
              <h3>{t("habits.avoidTitle")}</h3>
              <ul className="in-list">
                {avoid.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="in-panel good">
              <h3>{t("habits.doTitle")}</h3>
              <ul className="in-list">
                {doItems.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </InfoSection>

        <InfoSection id="consejos" eyebrow={t("special.eyebrow")} title={t("special.title")}>
          <div className="in-cards">
            {special.map((card) => (
              <article key={card.title} className="in-card">
                <InfoIcon>{card.icon}</InfoIcon>
                <h3>{card.title}</h3>
                <p>{card.text}</p>
              </article>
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

export default CarePage;
