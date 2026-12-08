"use client";

// Categorías internas (Gramo, Broquel...), con el lenguaje del panel.
import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Plus, Pencil, Trash2, Search } from "lucide-react";
import { toast } from "sonner";
import { PanelLoading, Pill } from "@/components/admin/panel/ui";
import { ConfirmDialog, EmptyState, PanelHead } from "@/components/admin/panel/kit";
import {
  getAllInternalCategories,
  deleteInternalCategory,
  type InternalCategory,
} from "@/lib/supabase/internal-categories";
import { Link } from "@/i18n/routing";

export default function InternalCategoriesAdmin() {
  const t = useTranslations("admin.internalCategories");
  const [searchTerm, setSearchTerm] = useState("");
  const [categories, setCategories] = useState<InternalCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<InternalCategory | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadCategories = async () => {
      setIsLoading(true);
      try {
        const data = await getAllInternalCategories();
        setCategories(data);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Error desconocido al cargar las categorías internas";
        toast.error("Error al cargar categorías internas", {
          description: errorMessage,
        });
        setError(t("loadError") || "Error al cargar las categorías");
      } finally {
        setIsLoading(false);
      }
    };

    loadCategories();
    // Solo al montar: `t` se usa únicamente en el mensaje de error
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDeleteClick = (category: InternalCategory) => {
    setCategoryToDelete(category);
    setDeleteDialogOpen(true);
    setError(null);
  };

  const handleDeleteConfirm = async () => {
    if (!categoryToDelete) return;

    setIsDeleting(true);
    setError(null);
    try {
      await deleteInternalCategory(categoryToDelete.id);
      setCategories((prev) => prev.filter((c) => c.id !== categoryToDelete.id));
      toast.success("Categoría interna eliminada exitosamente", {
        description: `La categoría "${categoryToDelete.name}" ha sido eliminada`,
      });
      setDeleteDialogOpen(false);
      setCategoryToDelete(null);
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : "Error desconocido al eliminar la categoría";
      toast.error("Error al eliminar categoría interna", {
        description: errorMessage,
      });
      setError(errorMessage);
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredCategories = categories.filter((category) => {
    const search = searchTerm.toLowerCase();
    return (
      category.name.toLowerCase().includes(search) ||
      (category.description && category.description.toLowerCase().includes(search))
    );
  });

  if (isLoading) {
    return <PanelLoading text="Cargando categorías internas…" />;
  }

  return (
    <div className="c-productos pn-stack">
      <PanelHead
        title={t("title")}
        sub={t("subtitle")}
        actions={
          <Link href="/admin/categorias-internas/nuevo" className="btn btn-pri">
            <Plus size={16} aria-hidden="true" />
            {t("newCategory")}
          </Link>
        }
      />

      <div className="pn-bar">
        <span className="pn-inicon" style={{ flex: "1 1 260px", maxWidth: 420 }}>
          <Search size={16} aria-hidden="true" />
          <input
            className="in"
            type="search"
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </span>
        <span className="pn-muted" style={{ fontSize: 12.5 }}>
          {t("totalCategories")}: <strong style={{ color: "#1B1515" }}>{categories.length}</strong>
        </span>
      </div>

      <div className="card pn-tablewrap">
        {filteredCategories.length === 0 ? (
          <EmptyState title={searchTerm ? t("noCategoriesFound") : t("noCategories")} />
        ) : (
          <table className="pn-table pn-cards">
            <thead>
              <tr>
                <th>{t("nameColumn")}</th>
                <th>{t("descriptionColumn")}</th>
                <th>{t("colorColumn")}</th>
                <th>{t("statusColumn")}</th>
                <th className="num">{t("actionsColumn")}</th>
              </tr>
            </thead>
            <tbody>
              {filteredCategories.map((category) => (
                <tr key={category.id}>
                  <td className="pn-cardtitle pn-strong">{category.name}</td>
                  <td data-label={t("descriptionColumn")} className="pn-muted">
                    <span className="pn-trunc" style={{ maxWidth: 420 }}>
                      {category.description || t("noDescription")}
                    </span>
                  </td>
                  <td data-label={t("colorColumn")}>
                    {category.color ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <span className="pn-dot" style={{ backgroundColor: category.color }} aria-hidden="true" />
                        <span className="pn-code pn-muted">{category.color}</span>
                      </span>
                    ) : (
                      <span className="pn-muted">{t("noColor")}</span>
                    )}
                  </td>
                  <td data-label={t("statusColumn")}>
                    <Pill tone={category.is_active ? "ok" : "mute"}>
                      {category.is_active ? t("active") : t("inactive")}
                    </Pill>
                  </td>
                  <td className="pn-cardactions">
                    <div className="pn-actions end">
                      <Link
                        href={`/admin/categorias-internas/${category.id}/editar`}
                        className="btn btn-line btn-sm"
                        aria-label={`${t("editCategory")}: ${category.name}`}
                      >
                        <Pencil size={14} aria-hidden="true" />
                        Editar
                      </Link>
                      <button
                        type="button"
                        className="btn btn-red btn-icon"
                        onClick={() => handleDeleteClick(category)}
                        aria-label={`${t("deleteCategory")}: ${category.name}`}
                        title={t("deleteCategory")}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Confirmación para eliminar */}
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
          {t("deleteConfirm")} <strong>{categoryToDelete?.name}</strong>?
        </p>
        {error && (
          <div className="pn-alert bad" role="alert" style={{ marginBottom: 8 }}>
            {error}
          </div>
        )}
        <div className="pn-alert">{t("deleteWarning")}</div>
      </ConfirmDialog>
    </div>
  );
}
