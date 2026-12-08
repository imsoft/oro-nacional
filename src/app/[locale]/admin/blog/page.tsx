"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Plus, Pencil, Trash2, Search, Eye } from "lucide-react";
import { PanelLoading, Pill } from "@/components/admin/panel/ui";
import { ConfirmDialog, EmptyState, PanelHead, StatTile } from "@/components/admin/panel/kit";
import { Link } from "@/i18n/routing";
import { getAllBlogPosts, deleteBlogPost } from "@/lib/supabase/blog";
import type { BlogPostListItem } from "@/types/blog";
import { toast } from "sonner";

export default function BlogAdmin() {
  const t = useTranslations('admin.blog');
  const [searchTerm, setSearchTerm] = useState("");
  const [posts, setPosts] = useState<BlogPostListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [postToDelete, setPostToDelete] = useState<BlogPostListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Pide los posts. Todos los setState van en callbacks de la promesa (nunca síncronos),
  // así el efecto de montaje puede llamarla; isLoading ya inicia en true.
  const fetchPosts = () =>
    getAllBlogPosts()
      .then((data) => {
        setPosts(data);
      })
      .catch((error) => {
        console.error("Error loading posts:", error);
        toast.error("Error al cargar posts", {
          description: "No se pudieron cargar los posts del blog. Por favor recarga la página."
        });
      })
      .finally(() => {
        setIsLoading(false);
      });

  const loadPosts = async () => {
    setIsLoading(true);
    await fetchPosts();
  };

  // Cargar posts al montar el componente (isLoading ya inicia en true)
  useEffect(() => {
    fetchPosts();
  }, []);

  // Abrir modal de confirmación
  const handleDeleteClick = (post: BlogPostListItem) => {
    setPostToDelete(post);
    setDeleteDialogOpen(true);
  };

  // Confirmar eliminación
  const handleDeleteConfirm = async () => {
    if (!postToDelete) return;

    setIsDeleting(true);
    try {
      const success = await deleteBlogPost(postToDelete.id);

      if (success) {
        // Recargar la lista de posts
        await loadPosts();
        setDeleteDialogOpen(false);
        setPostToDelete(null);
        toast.success("Post eliminado exitosamente", {
          description: `El post "${postToDelete.title}" ha sido eliminado correctamente.`
        });
      } else {
        toast.error("Error al eliminar el post", {
          description: "No se pudo eliminar el post. Por favor intenta de nuevo."
        });
      }
    } catch (error) {
      console.error("Error deleting post:", error);
      if (error instanceof Error) {
        toast.error("Error al eliminar el post", {
          description: error.message || "Ocurrió un error inesperado al eliminar el post."
        });
      } else {
        toast.error("Error al eliminar el post", {
          description: "Ocurrió un error inesperado al eliminar el post."
        });
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredPosts = posts.filter((post) =>
    post.title.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const published = posts.filter((p) => p.status === "published").length;

  return (
    <div className="c-contenido pn-stack">
      <PanelHead
        title={t('title')}
        sub={t('subtitle')}
        actions={
          <Link href="/admin/blog/nuevo" className="btn btn-pri">
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t('newPost')}
          </Link>
        }
      />

      <div className="pn-stats">
        <StatTile label={t('totalPosts')} value={posts.length} />
        <StatTile label={t('published')} value={published} tone="ok" />
        <StatTile label={t('drafts')} value={posts.filter((p) => p.status === "draft").length} tone="warn" />
        <StatTile label={t('totalViews')} value={posts.reduce((sum, p) => sum + p.views, 0)} tone="gold" />
      </div>

      <div className="pn-bar">
        <label className="pn-inicon" style={{ flex: "1 1 260px", maxWidth: 420 }}>
          <Search size={16} aria-hidden="true" />
          <input
            className="in"
            type="search"
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchPlaceholder')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </label>
        {!isLoading && (
          <span className="pn-muted" style={{ fontSize: 12.5 }}>
            {filteredPosts.length} {filteredPosts.length === 1 ? "artículo" : "artículos"}
          </span>
        )}
      </div>

      {isLoading ? (
        <PanelLoading text="Cargando artículos…" />
      ) : filteredPosts.length === 0 ? (
        <div className="card">
          <EmptyState
            title={searchTerm ? t('noPostsFound') : t('noPosts')}
            action={
              !searchTerm && (
                <Link href="/admin/blog/nuevo" className="btn btn-line btn-sm">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {t('newPost')}
                </Link>
              )
            }
          />
        </div>
      ) : (
        <div className="card pn-tablewrap">
          <table className="pn-table pn-cards">
            <thead>
              <tr>
                <th scope="col">{t('titleColumn')}</th>
                <th scope="col">{t('categoryColumn')}</th>
                <th scope="col">{t('authorColumn')}</th>
                <th scope="col">{t('dateColumn')}</th>
                <th scope="col">{t('statusColumn')}</th>
                <th scope="col" className="num">{t('viewsColumn')}</th>
                <th scope="col" className="num">{t('actionsColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredPosts.map((post) => (
                <tr key={post.id}>
                  <td className="pn-cardtitle">
                    <span className="pn-post">
                      {post.featured_image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={post.featured_image} alt="" className="pn-thumb" />
                      ) : (
                        <span className="pn-thumb" aria-hidden="true" />
                      )}
                      <span className="pn-strong pn-post-t">{post.title}</span>
                    </span>
                  </td>
                  <td data-label={t('categoryColumn')}>{post.category_name || t('noCategory')}</td>
                  <td data-label={t('authorColumn')}>{post.author_name || t('anonymous')}</td>
                  <td data-label={t('dateColumn')} style={{ whiteSpace: "nowrap" }}>
                    {new Date(post.published_at || post.created_at).toLocaleDateString("es-MX")}
                  </td>
                  <td data-label={t('statusColumn')}>
                    <Pill tone={post.status === "published" ? "ok" : "warn"}>
                      {post.status === "published" ? t('published') : t('draft')}
                    </Pill>
                  </td>
                  <td data-label={t('viewsColumn')} className="num">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      {post.views}
                    </span>
                  </td>
                  <td className="pn-cardactions">
                    <span className="pn-actions end">
                      <Link
                        href={`/admin/blog/${post.id}/editar`}
                        className="btn btn-line btn-sm"
                        aria-label={`${t('editPost')}: ${post.title}`}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        Editar
                      </Link>
                      <button
                        type="button"
                        className="btn btn-red btn-sm btn-icon"
                        aria-label={`${t('deletePost')}: ${post.title}`}
                        onClick={() => handleDeleteClick(post)}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Confirmación de eliminación */}
      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title={t('deletePost')}
        confirmLabel={t('deletePost')}
        cancelLabel={t('cancel')}
        busy={isDeleting}
        busyLabel={t('deleting')}
        onConfirm={handleDeleteConfirm}
      >
        <p>
          {t('deleteConfirm')} <strong>{postToDelete?.title}</strong>?
        </p>
        <p className="pn-alert bad" style={{ margin: "0 0 10px" }}>{t('deleteWarning')}</p>
        {postToDelete && (
          <dl className="pn-kv">
            <dt>{t('categoryLabel')}</dt>
            <dd>{postToDelete.category_name || t('noCategory')}</dd>
            <dt>{t('statusLabel')}</dt>
            <dd>{postToDelete.status === "published" ? t('published') : t('draft')}</dd>
            <dt>{t('viewsLabel')}</dt>
            <dd>{postToDelete.views}</dd>
          </dl>
        )}
      </ConfirmDialog>
    </div>
  );
}
