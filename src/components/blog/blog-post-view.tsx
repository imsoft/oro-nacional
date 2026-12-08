import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/routing";
import { dateLocale } from "@/lib/seo";
import type { BlogPostCard as BlogPostCardData, BlogPostDetail } from "@/types/blog";
import { BlogPostCard } from "./post-card";
import { BlogPostBody, readingMinutes } from "./post-body";

/**
 * Artículo del blog. El diseño no trae página de detalle: se arma con la
 * tipografía de Blog.dc.html (portada, tarjetas) y de Legal.dc.html (texto
 * largo con h3/listas), más el recuadro dorado del bloque «Avísame».
 */
export async function BlogPostView({
  locale,
  post,
  more,
}: {
  locale: string;
  post: BlogPostDetail;
  more: BlogPostCardData[];
}) {
  const t = await getTranslations({ locale, namespace: "blogPage" });
  const date = post.published_at || post.created_at;
  const dateText = date
    ? new Date(date).toLocaleDateString(dateLocale(locale), {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "America/Mexico_City",
      })
    : null;

  return (
    <main className="on-site on-blog">
      <article>
        <header className="wrap bp-head">
          <Link className="bp-back" href="/blog">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5M11 6l-6 6 6 6" />
            </svg>
            {t("back")}
          </Link>
          <div className="eyebrow">{post.category?.name?.trim() || t("eyebrow")}</div>
          <h1>{post.title}</h1>
          {post.excerpt && <p className="bp-lead">{post.excerpt}</p>}
          <div className="bp-meta">
            {dateText && <time dateTime={date}>{dateText}</time>}
            <span>{t("minutes", { count: readingMinutes(post.content) })}</span>
            {post.author?.full_name && <span>{t("by", { name: post.author.full_name })}</span>}
          </div>
        </header>

        {post.featured_image && (
          <div className="wrap">
            <figure className="bp-fig">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={post.featured_image} alt={post.title} fetchPriority="high" />
            </figure>
          </div>
        )}

        <div className="wrap bp-main">
          <BlogPostBody content={post.content} title={post.title} />
          {post.tags.length > 0 && (
            <ul className="bp-tags" aria-label={t("tags")}>
              {post.tags.map((tag) => (
                <li key={tag.id} className="bp-tag">
                  {tag.name}
                </li>
              ))}
            </ul>
          )}
        </div>
      </article>

      {/* ---------- Llamado al catálogo (recuadro del bloque «Avísame») ---------- */}
      <section className="wrap bp-cta-w">
        <div className="bp-cta">
          <div className="bp-cta-txt">
            <h2>{t("ctaTitle")}</h2>
            <p>{t("ctaText")}</p>
          </div>
          <div className="bp-cta-act">
            <Link className="btn btn-gold" href="/catalog">
              {t("ctaCatalog")}
            </Link>
            <Link className="btn btn-ghost" href="/contact">
              {t("ctaContact")}
            </Link>
          </div>
        </div>
      </section>

      {/* ---------- Más artículos ---------- */}
      {more.length > 0 && (
        <section className="wrap bp-more" aria-labelledby="bp-more-t">
          <div className="eyebrow">{t("moreEyebrow")}</div>
          <h2 id="bp-more-t" className="h2">
            {t("moreTitle")}
          </h2>
          <div className="g3 bl-grid">
            {more.map((p) => (
              <BlogPostCard key={p.id} post={p} readLabel={t("read")} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
