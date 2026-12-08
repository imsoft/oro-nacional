import { Link } from "@/i18n/routing";
import type { BlogPostCard as BlogPostCardData } from "@/types/blog";

/** Foto de respaldo para artículos sin imagen destacada (foto de modelo del diseño). */
export const BLOG_FALLBACK_IMAGE = "/rediseno/inicio/look-3.jpg";

/**
 * Tarjeta de artículo del blog (article.post de Blog.dc.html).
 * En el diseño toda la tarjeta abre el artículo: aquí el enlace es el título
 * y su ::after cubre la tarjeta completa, así hay un solo enlace por tarjeta.
 */
export function BlogPostCard({
  post,
  readLabel,
  featured = false,
}: {
  post: BlogPostCardData;
  readLabel: string;
  featured?: boolean;
}) {
  const href = `/blog/${post.slug}`;
  const img = post.featured_image || BLOG_FALLBACK_IMAGE;

  if (featured) {
    return (
      <article className="post post-feat">
        <div className="post-feat-ph">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img} alt="" fetchPriority="high" />
        </div>
        <div className="post-feat-bd">
          <h2>
            <Link className="post-lnk" href={href}>
              {post.title}
            </Link>
          </h2>
          {post.excerpt && <p>{post.excerpt}</p>}
          <span className="post-more" aria-hidden="true">
            {readLabel}
          </span>
        </div>
      </article>
    );
  }

  return (
    <article className="post post-card">
      <div className="post-ph">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img} alt="" loading="lazy" />
      </div>
      <div className="post-bd">
        <h3>
          <Link className="post-lnk" href={href}>
            {post.title}
          </Link>
        </h3>
        {post.excerpt && <p>{post.excerpt}</p>}
        <span className="post-more sm" aria-hidden="true">
          {readLabel}
        </span>
      </div>
    </article>
  );
}
