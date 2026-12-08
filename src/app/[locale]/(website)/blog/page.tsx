import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { BlogView } from "@/components/blog/blog-view";
import { getPublishedPosts } from "@/lib/supabase/blog";
import { toSiteLocale } from "@/lib/seo";
import { getSectionSlots } from "@/lib/site-content/server";
import type { BlogPostCard } from "@/types/blog";

// Artículos publicados desde /admin/blog: se recargan cada minuto como máximo
export const revalidate = 60;

/** Blog del rediseño 2026 (Blog.dc.html). Metadatos en layout.tsx. */
const BlogPage = async ({ params }: { params: Promise<{ locale: string }> }) => {
  const locale = toSiteLocale((await params).locale);

  let posts: BlogPostCard[] = [];
  try {
    posts = await getPublishedPosts(locale);
  } catch (error) {
    // Sin conexión a la base: se muestra el estado vacío del diseño
    console.error("Error loading blog posts:", error);
  }

  const sections = await getSectionSlots("blog");

  return (
    <>
      <Navbar />
      <BlogView locale={locale} posts={posts} sections={sections} />
      <Footer />
    </>
  );
};

export default BlogPage;
