import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { AvisameForm } from "@/components/broquel-catalog/avisame-form";
import type { BlogPostCard as BlogPostCardData } from "@/types/blog";
import { BlogPostCard } from "./post-card";
import { OrderedSections } from "@/components/site-editor/ordered-sections";
import { EditableImage, EditableLink } from "@/components/site-editor/site-media";
import { defaultSections, toSlots, type SectionSlot } from "@/lib/site-content/sections";

const DEFAULT_SLOTS = toSlots(defaultSections("blog"), false);

/**
 * Blog del rediseño 2026 (Blog.dc.html): portada, artículo destacado (el más
 * reciente), cuadrícula con el resto y bloque «Avísame». Los artículos son los
 * publicados desde /admin/blog; los del diseño eran solo de muestra.
 */
export async function BlogView({
  locale,
  posts,
  sections = DEFAULT_SLOTS,
}: {
  locale: string;
  posts: BlogPostCardData[];
  /** Orden de secciones (getSectionSlots("blog")) */
  sections?: SectionSlot[];
}) {
  const t = await getTranslations({ locale, namespace: "blogPage" });
  const [featured, ...rest] = posts;

  // Secciones en el orden de Contenido → «Páginas y orden» (ver OrderedSections)
  const blocks: Record<string, ReactNode> = {
    // ---------- Portada ----------
    hero: (
      <section className="bl-hero">
        <EditableImage slot="blog.hero" className="bl-hero-img" src="/rediseno/inicio/hero-modelo.jpg" alt="" />
        <div className="bl-hero-fade" aria-hidden="true" />
        <div className="wrap bl-hero-in">
          <div className="bl-hero-txt">
            <div className="eyebrow">{t("eyebrow")}</div>
            <h1>{t("title")}</h1>
            <p>{t("lead")}</p>
          </div>
        </div>
      </section>
    ),
    // ---------- Artículos ----------
    posts: (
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
            <EditableLink slot="blog.emptyCta" className="btn btn-gold" href="/catalog">
              {t("emptyCta")}
            </EditableLink>
          </div>
        )}
      </div>
    ),
    // ---------- Entérate de los próximos modelos ----------
    newsletter: (
      <section className="wrap bl-nl">
        <AvisameForm idPrefix="avb" variant="home" />
      </section>
    ),
  };

  return (
    <main className="on-site on-blog">
      <OrderedSections slots={sections} blocks={blocks} />
    </main>
  );
}
