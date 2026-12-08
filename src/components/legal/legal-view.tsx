import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/routing";
import { getLegalCompany } from "@/lib/legal-info";
import { getCachedSiteContact } from "@/lib/site-contact-cache";

export type LegalFocus = "privacy" | "terms";

/**
 * Privacidad y términos de uso del rediseño 2026 (Legal.dc.html).
 *
 * Una sola vista para /privacy y /terms: las dos secciones van en la página
 * y la de la ruta actual aparece primero. Las pestañas son enlaces reales a
 * cada ruta (y a /privacy#cookies), con la actual marcada.
 */
export async function LegalView({ locale, focus }: { locale: string; focus: LegalFocus }) {
  const [t, legal, contact] = await Promise.all([
    getTranslations({ locale, namespace: "legalPage" }),
    // Razón social, domicilio fiscal y RFC de Configuración (store_settings);
    // si faltan, los de SITE_LEGAL en site-contact.ts
    getLegalCompany(),
    getCachedSiteContact(),
  ]);
  const companyLine = legal.rfc ? `${legal.companyName} · RFC ${legal.rfc}` : legal.companyName;

  const vars = {
    company: legal.companyName,
    address: legal.address,
    website: contact.website,
    email: contact.email,
  };
  const mail = (chunks: ReactNode) => (
    <a className="lg-a" href={contact.emailHref}>
      {chunks}
    </a>
  );
  const list = (key: string) => t.raw(key) as string[];
  const ul = (key: string) => (
    <ul>
      {list(key).map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
  const ol = (key: string) => (
    <ol>
      {list(key).map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ol>
  );

  const privacy = (
    <section key="privacy" className="wrap lg lg-sec" id="privacidad" aria-labelledby="privacidad-t">
      <div className="lg-box">
        <div className="eyebrow">{companyLine}</div>
        <h2 id="privacidad-t" className="h2">{t("privacy.title")}</h2>
        <h3>{t("privacy.s1Title")}</h3>
        <p>{t("privacy.s1Text", vars)}</p>
        <h3>{t("privacy.s2Title")}</h3>
        <p>{t("privacy.s2Intro")}</p>
        {ul("privacy.s2Items")}
        <p>{t("privacy.s2Note")}</p>
        <h3>{t("privacy.s3Title")}</h3>
        <h4>{t("privacy.s3PrimaryTitle")}</h4>
        {ol("privacy.s3PrimaryItems")}
        <h4>{t("privacy.s3SecondaryTitle")}</h4>
        {ol("privacy.s3SecondaryItems")}
        <p>{t.rich("privacy.s3OptOut", { ...vars, mail })}</p>
        <h3>{t("privacy.s4Title")}</h3>
        <p>{t("privacy.s4Intro")}</p>
        {ul("privacy.s4Items")}
        <p>{t("privacy.s4Note")}</p>
        <h3>{t("privacy.s5Title")}</h3>
        <p>{t("privacy.s5Intro")}</p>
        {ul("privacy.s5Rights")}
        <p>{t.rich("privacy.s5Request", { ...vars, mail })}</p>
        {ul("privacy.s5Requirements")}
        <p>{t("privacy.s5Deadline")}</p>
        <h3 id="cookies">{t("privacy.s6Title")}</h3>
        <p>{t("privacy.s6Text1")}</p>
        <p>{t("privacy.s6Text2")}</p>
        <h3>{t("privacy.s7Title")}</h3>
        <p>{t("privacy.s7Text")}</p>
        <h3>{t("privacy.s8Title")}</h3>
        <p>{t("privacy.s8Text1")}</p>
        <p>{t("privacy.s8Text2", vars)}</p>
        <h3>{t("privacy.s9Title")}</h3>
        <p>{t("privacy.s9Text1")}</p>
        <p>{t("privacy.s9Text2")}</p>
      </div>
    </section>
  );

  const terms = (
    <section key="terms" className="wrap lg lg-sec" id="terminos" aria-labelledby="terminos-t">
      <div className="lg-box">
        <div className="eyebrow">{companyLine}</div>
        <h2 id="terminos-t" className="h2">{t("terms.title")}</h2>
        <h3>{t("terms.s1Title")}</h3>
        <p>{t("terms.s1Text1", vars)}</p>
        <p>{t("terms.s1Text2")}</p>
        <h3>{t("terms.s2Title")}</h3>
        <p>{t("terms.s2Intro")}</p>
        {ul("terms.s2Items")}
        <p>{t("terms.s2Note")}</p>
        <h3>{t("terms.s3Title")}</h3>
        <p>{t("terms.s3Text")}</p>
        <h3>{t("terms.s4Title")}</h3>
        <p>{t("terms.s4Text1")}</p>
        <p>{t("terms.s4Text2")}</p>
        <h3>{t("terms.s5Title")}</h3>
        <p>{t("terms.s5Text")}</p>
        <h3>{t("terms.s6Title")}</h3>
        <p>{t("terms.s6Text")}</p>
      </div>
    </section>
  );

  const sections = focus === "terms" ? [terms, privacy] : [privacy, terms];

  return (
    <main className="on-site on-legal">
      <section className="wrap lg lg-head">
        <div className="eyebrow">{t("eyebrow")}</div>
        <h1>{t("title")}</h1>
        <p className="lg-lead">{t("lead")}</p>
        <nav className="lg-tabs" aria-label={t("tabsLabel")}>
          <Link
            className={focus === "privacy" ? "ltab on" : "ltab"}
            href="/privacy"
            aria-current={focus === "privacy" ? "page" : undefined}
          >
            {t("tabPrivacy")}
          </Link>
          <Link
            className={focus === "terms" ? "ltab on" : "ltab"}
            href="/terms"
            aria-current={focus === "terms" ? "page" : undefined}
          >
            {t("tabTerms")}
          </Link>
          <Link className="ltab" href="/privacy#cookies">
            {t("tabCookies")}
          </Link>
        </nav>
      </section>
      {sections}
    </main>
  );
}
