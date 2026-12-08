import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { BlogPostView } from "@/components/blog/blog-post-view";
import { BLOG_FALLBACK_IMAGE } from "@/components/blog/post-card";
import { JsonLd, getBlogArticleSchema, getBreadcrumbSchema } from "@/components/seo/json-ld";
import { getBlogPostBySlug, getPublishedPosts } from "@/lib/supabase/blog";
import { buildAlternates, localizedUrl, ogLocale, SITE_URL, toSiteLocale } from "@/lib/seo";
import type { BlogPostCard } from "@/types/blog";

// Se genera al pedirlo y se recarga cada minuto como máximo
export const revalidate = 60;

type Params = Promise<{ locale: string; slug: string }>;

/** Solo artículos publicados; la misma consulta sirve a metadatos y página. */
const getPublishedPost = cache(async (slug: string) => {
  const post = await getBlogPostBySlug(decodeURIComponent(slug));
  return post && post.status === "published" ? post : null;
});

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale = toSiteLocale(rawLocale);
  const isSpanish = locale === "es";
  const post = await getPublishedPost(slug);

  if (!post) {
    const t = await getTranslations({ locale, namespace: "blogPage" });
    return { title: t("notFoundTitle"), robots: { index: false, follow: true } };
  }

  const postPath = `/blog/${post.slug}`;
  return {
    title: `${post.title} | Blog Oro Nacional`,
    description: post.excerpt || post.title,
    keywords: [
      post.title,
      post.category?.name || (isSpanish ? "broqueles de oro" : "gold stud earrings"),
      "Oro Nacional",
      isSpanish ? "blog joyería" : "jewelry blog",
      "Guadalajara",
      ...(post.tags?.map((tag) => tag.name) || []),
    ].join(", "),
    openGraph: {
      title: post.title,
      description: post.excerpt || post.title,
      images: post.featured_image ? [{ url: post.featured_image, alt: post.title }] : [],
      type: "article",
      publishedTime: post.published_at || post.created_at,
      authors: post.author ? [post.author.full_name] : undefined,
      locale: ogLocale(locale),
      url: localizedUrl(postPath, locale),
      siteName: "Oro Nacional",
    },
    alternates: buildAlternates(postPath, locale),
  };
}

/** Artículo del blog con el diseño del rediseño 2026. */
const BlogPostPage = async ({ params }: { params: Params }) => {
  const { locale: rawLocale, slug } = await params;
  const locale = toSiteLocale(rawLocale);
  const post = await getPublishedPost(slug);
  if (!post) notFound();

  // Más artículos: los más recientes, primero los de la misma categoría
  let more: BlogPostCard[] = [];
  try {
    const all = (await getPublishedPosts(locale)).filter((p) => p.id !== post.id);
    const cat = post.category?.name;
    more = [...all.filter((p) => cat && p.category_name === cat), ...all.filter((p) => !cat || p.category_name !== cat)].slice(0, 3);
  } catch (error) {
    console.error("Error loading related posts:", error);
  }

  const url = localizedUrl(`/blog/${post.slug}`, locale);
  const tBlog = await getTranslations({ locale, namespace: "blogPage" });

  return (
    <>
      <JsonLd
        data={getBlogArticleSchema({
          title: post.title,
          description: post.excerpt || post.title,
          image: post.featured_image || `${SITE_URL}${BLOG_FALLBACK_IMAGE}`,
          author: post.author?.full_name || "Oro Nacional",
          datePublished: post.published_at || post.created_at,
          dateModified: post.updated_at,
          url,
        })}
      />
      <JsonLd
        data={getBreadcrumbSchema([
          { name: "Oro Nacional", url: localizedUrl("/", locale) },
          { name: tBlog("eyebrow"), url: localizedUrl("/blog", locale) },
          { name: post.title, url },
        ])}
      />
      <Navbar />
      <BlogPostView locale={locale} post={post} more={more} />
      <Footer />
    </>
  );
};

export default BlogPostPage;
