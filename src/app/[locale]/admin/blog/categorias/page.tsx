"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Search } from "lucide-react";
import { PanelLoading } from "@/components/admin/panel/ui";
import { ConfirmDialog, EmptyState, PanelHead } from "@/components/admin/panel/kit";
import {
  getAllBlogCategories,
  deleteBlogCategory,
} from "@/lib/supabase/blog-multilingual";
import { Link } from "@/i18n/routing";

interface BlogCategoryListItem {
  id: string;
  name: {
    es: string;
    en: string;
  };
  slug: {
    es: string;
    en: string;
  };
  description?: {
    es: string;
    en: string;
  };
  created_at: string;
  updated_at: string;
}

export default function BlogCategoriesAdmin() {
  const t = useTranslations("admin.blogCategories");
  const [searchTerm, setSearchTerm] = useState("");
  const [categories, setCategories] = useState<BlogCategoryListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<BlogCategoryListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadCategories = async () => {
      setIsLoading(true);
      try {
        const data = await getAllBlogCategories();
        setCategories(data);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Error desconocido al cargar las categorías";
        toast.error("Error al cargar categorías", {
          description: errorMessage,
        });
      } finally {
        setIsLoading(false);
      }
    };

    loadCategories();
  }, []);

  const handleDeleteClick = (category: BlogCategoryListItem) => {
    setCategoryToDelete(category);
    setDeleteDialogOpen(true);
    setError(null);
  };

  const handleDeleteConfirm = async () => {
    if (!categoryToDelete) return;

    setIsDeleting(true);
    setError(null);
    try {
      await deleteBlogCategory(categoryToDelete.id);
      setCategories((prev) => prev.filter((c) => c.id !== categoryToDelete.id));
      toast.success("Categoría eliminada", {
        description: `La categoría "${categoryToDelete.name.es}" se eliminó exitosamente.`,
      });
      setDeleteDialogOpen(false);
      setCategoryToDelete(null);
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const isPostsError = errorMessage.includes("blog posts");
      setError(isPostsError
        ? t("deleteErrorWithPosts")
        : t("deleteError"));
      toast.error("Error al eliminar", {
        description: isPostsError
          ? "No se puede eliminar la categoría porque tiene posts asociados."
          : errorMessage,
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredCategories = categories.filter((category) => {
    const search = searchTerm.toLowerCase();
    return (
      category.name.es.toLowerCase().includes(search) ||
      category.name.en.toLowerCase().includes(search) ||
      category.slug.es.toLowerCase().includes(search) ||
      category.slug.en.toLowerCase().includes(search)
    );
  });

  if (isLoading) {
    return <PanelLoading text="Cargando categorías…" />;
  }

  return (
    <div className="c-contenido pn-stack">
      <PanelHead
        title={t("title")}
        sub={t("subtitle")}
        actions={
          <Link href="/admin/blog/categorias/nuevo" className="btn btn-pri">
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("newCategory")}
          </Link>
        }
      />

      <div className="pn-bar">
        <label className="pn-inicon" style={{ flex: "1 1 260px", maxWidth: 420 }}>
          <Search size={16} aria-hidden="true" />
          <input
            className="in"
            type="search"
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </label>
        <span className="pn-muted" style={{ fontSize: 12.5 }}>
          {t("totalCategories")}: <strong>{categories.length}</strong>
        </span>
      </div>

      {filteredCategories.length === 0 ? (
        <div className="card">
          <EmptyState title={searchTerm ? t("noCategoriesFound") : t("noCategories")} />
        </div>
      ) : (
        <div className="card pn-tablewrap">
          <table className="pn-table pn-cards">
            <thead>
              <tr>
                <th scope="col">{t("nameColumn")}</th>
                <th scope="col">{t("slugColumn")}</th>
                <th scope="col">{t("descriptionColumn")}</th>
                <th scope="col" className="num">{t("actionsColumn")}</th>
              </tr>
            </thead>
            <tbody>
              {filteredCategories.map((category) => (
                <tr key={category.id}>
                  <td className="pn-cardtitle">
                    <span>
                      <span className="pn-strong">{category.name.es}</span>
                      <span className="pn-cellsub" lang="en">{category.name.en}</span>
                    </span>
                  </td>
                  <td data-label={t("slugColumn")}>
                    <span>
                      <span className="pn-code">{category.slug.es}</span>
                      <span className="pn-cellsub pn-code" lang="en">{category.slug.en}</span>
                    </span>
                  </td>
                  <td data-label={t("descriptionColumn")} className="pn-muted">
                    <span className="pn-trunc" style={{ maxWidth: 380 }}>
                      {category.description?.es || t("noDescription")}
                    </span>
                  </td>
                  <td className="pn-cardactions">
                    <span className="pn-actions end">
                      <Link
                        href={`/admin/blog/categorias/${category.id}/editar`}
                        className="btn btn-line btn-sm"
                        aria-label={`${t("editCategory")}: ${category.name.es}`}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        Editar
                      </Link>
                      <button
                        type="button"
                        className="btn btn-red btn-sm btn-icon"
                        aria-label={`${t("deleteCategory")}: ${category.name.es}`}
                        onClick={() => handleDeleteClick(category)}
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
        title={t("deleteCategory")}
        confirmLabel={t("deleteCategory")}
        cancelLabel={t("cancel")}
        busy={isDeleting}
        busyLabel={t("deleting")}
        onConfirm={handleDeleteConfirm}
      >
        <p>
          {t("deleteConfirm")}{" "}
          <strong>
            {categoryToDelete?.name.es} / {categoryToDelete?.name.en}
          </strong>
          ?
        </p>
        {error && (
          <p className="pn-alert bad" role="alert" style={{ margin: "0 0 8px" }}>
            {error}
          </p>
        )}
        <p className="pn-alert" style={{ margin: 0 }}>{t("deleteWarning")}</p>
      </ConfirmDialog>
    </div>
  );
}
