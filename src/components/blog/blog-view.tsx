import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/routing";
import { AvisameForm } from "@/components/broquel-catalog/avisame-form";
import type { BlogPostCard as BlogPostCardData } from "@/types/blog";
import { BlogPostCard } from "./post-card";

/**
 * Blog del rediseño 2026 (Blog.dc.html): portada, artículo destacado (el más
 * reciente), cuadrícula con el resto y bloque «Avísame». Los artículos son los
 * publicados desde /admin/blog; los del diseño eran solo de muestra.
 */
export async function BlogView({ locale, posts }: { locale: string; posts: BlogPostCardData[] }) {
  const t = await getTranslations({ locale, namespace: "blogPage" });
  const [featured, ...rest] = posts;

  return (
    <main className="on-site on-blog">
      {/* ---------- Portada ---------- */}
      <section className="bl-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="bl-hero-img" src="/rediseno/inicio/hero-modelo.jpg" alt="" />
        <div className="bl-hero-fade" aria-hidden="true" />
        <div className="wrap bl-hero-in">
          <div className="bl-hero-txt">
            <div className="eyebrow">{t("eyebrow")}</div>
            <h1>{t("title")}</h1>
            <p>{t("lead")}</p>
          </div>
        </div>
      </section>

      {/* ---------- Artículos ---------- */}
      <div className="wrap bl-main">
        {featured ? (
          <>
            <BlogPostCard post={featured} readLabel={t("read")} featured />
            {rest.length > 0 && (
              <div className="g3 bl-grid">
                {rest.map((post) => (
                  <BlogPostCard key={post.id} post={post} readLabel={t("read")} />
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="bl-empty">
            <div className="eyebrow">{t("emptyEyebrow")}</div>
            <h2>{t("emptyTitle")}</h2>
            <p>{t("emptyText")}</p>
            <Link className="btn btn-gold" href="/catalog">
              {t("emptyCta")}
            </Link>
          </div>
        )}
      </div>

      {/* ---------- Entérate de los próximos modelos ---------- */}
      <section className="wrap bl-nl">
        <AvisameForm idPrefix="avb" variant="home" />
      </section>
    </main>
  );
}
