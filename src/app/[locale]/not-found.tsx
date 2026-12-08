import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/routing";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";

/** Página 404 con el lenguaje del rediseño 2026 (estilos en on-info.css). */
export default async function NotFound() {
  const t = await getTranslations("notFound");
  const tFooter = await getTranslations("site.footer");

  const links = [
    { href: "/catalog", label: tFooter("catalog") },
    { href: "/about", label: tFooter("about") },
    { href: "/shipping", label: tFooter("shipping") },
    { href: "/faq", label: tFooter("faq") },
    { href: "/contact", label: tFooter("contact") },
  ];

  return (
    <>
      <Navbar />
      <main className="on-site on-info">
        <div className="wrap in-head nf">
          <div className="nf-code" aria-hidden="true">
            <span className="gt">404</span>
          </div>
          <div className="eyebrow">{t("eyebrow")}</div>
          <h1>{t("title")}</h1>
          <p className="in-lead">{t("description")}</p>
          <div className="in-btns nf-btns">
            <Link href="/" className="btn btn-gold">
              {t("goHome")}
            </Link>
            <Link href="/catalog" className="btn btn-ghost">
              {t("viewCatalog")}
            </Link>
          </div>
          <nav className="nf-links" aria-labelledby="nf-links-t">
            <h2 id="nf-links-t">{t("helpTitle")}</h2>
            <ul>
              {links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href}>{link.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </main>
      <Footer />
    </>
  );
}
