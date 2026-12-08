"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Plus, Pencil, Trash2, Search, GripVertical, Save } from "lucide-react";
import { PanelLoading } from "@/components/admin/panel/ui";
import { ConfirmDialog, EmptyState, PanelHead, Spinner, StatTile } from "@/components/admin/panel/kit";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  getAllProductCategories,
  deleteProductCategory,
  updateCategoriesOrder,
} from "@/lib/supabase/products-multilingual";
import { Link } from "@/i18n/routing";
import { toast } from "sonner";

interface ProductCategoryListItem {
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
  image_url?: string;
  display_order: number | null;
  is_featured?: boolean;
  created_at: string;
  updated_at: string;
}

function SortableCategoryRow({
  category,
  onEditClick,
  onDeleteClick,
  isDragDisabled,
}: {
  category: ProductCategoryListItem;
  onEditClick: () => void;
  onDeleteClick: () => void;
  isDragDisabled: boolean;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: category.id, disabled: isDragDisabled });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    position: isDragging ? ("relative" as const) : undefined,
    zIndex: isDragging ? 10 : undefined,
  };

  return (
    <tr ref={setNodeRef} style={style} className={isDragging ? "pn-dragging" : undefined}>
      <td className="pn-cardactions pn-handlecell">
        {!isDragDisabled && (
          <span
            {...attributes}
            {...listeners}
            className="pn-handle"
            title="Arrastrar para reordenar"
            aria-label={`Mover ${category.name.es}`}
          >
            <GripVertical className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
      </td>
      <td className="pn-cardtitle">
        <span>
          <span className="pn-strong">{category.name.es}</span>
          <span className="pn-cellsub">{category.name.en}</span>
        </span>
      </td>
      <td data-label="Slug">
        <span>
          <span className="pn-code">{category.slug.es}</span>
          <span className="pn-cellsub pn-code">{category.slug.en}</span>
        </span>
      </td>
      <td data-label="Descripción">
        <span className="pn-muted pn-trunc" style={{ maxWidth: 420 }}>
          {category.description?.es || "Sin descripción"}
        </span>
      </td>
      <td className="pn-cardactions">
        <span className="pn-actions end">
          <Link
            href={`/admin/productos/categorias/${category.id}/editar`}
            className="btn btn-line btn-icon"
            aria-label={`Editar ${category.name.es}`}
            onClick={onEditClick}
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </Link>
          <button
            type="button"
            className="btn btn-red btn-icon"
            aria-label={`Eliminar ${category.name.es}`}
            onClick={onDeleteClick}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </span>
      </td>
    </tr>
  );
}

export default function ProductCategoriesAdmin() {
  const t = useTranslations("admin.productCategories");
  const [searchTerm, setSearchTerm] = useState("");
  const [categories, setCategories] = useState<ProductCategoryListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<ProductCategoryListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [hasUnsavedOrder, setHasUnsavedOrder] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  useEffect(() => {
    const loadCategories = async () => {
      setIsLoading(true);
      try {
        const data = await getAllProductCategories();
        setCategories(data);
      } catch (error) {
        console.error("Error loading categories:", error);
        toast.error("Error al cargar categorías", {
          description: "No se pudieron cargar las categorías de productos. Por favor recarga la página."
        });
      } finally {
        setIsLoading(false);
      }
    };

    loadCategories();
  }, []);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    setCategories((prev) => {
      const oldIndex = prev.findIndex((c) => c.id === active.id);
      const newIndex = prev.findIndex((c) => c.id === over.id);
      return arrayMove(prev, oldIndex, newIndex);
    });
    setHasUnsavedOrder(true);
  };

  const handleSaveOrder = async () => {
    setIsSavingOrder(true);
    try {
      const orders = categories.map((c, index) => ({
        id: c.id,
        display_order: index,
      }));
      await updateCategoriesOrder(orders);
      setHasUnsavedOrder(false);
      toast.success("Orden guardado", {
        description: "El orden de las categorías se guardó correctamente."
      });
    } catch (err) {
      console.error("Error saving order:", err);
      toast.error("Error al guardar el orden", {
        description: "No se pudo guardar el nuevo orden. Intenta de nuevo."
      });
    } finally {
      setIsSavingOrder(false);
    }
  };

  const handleDeleteClick = (category: ProductCategoryListItem) => {
    setCategoryToDelete(category);
    setDeleteDialogOpen(true);
    setError(null);
  };

  const handleDeleteConfirm = async () => {
    if (!categoryToDelete) return;

    setIsDeleting(true);
    setError(null);
    try {
      await deleteProductCategory(categoryToDelete.id);
      setCategories((prev) => prev.filter((c) => c.id !== categoryToDelete.id));
      setDeleteDialogOpen(false);
      setCategoryToDelete(null);
      toast.success("Categoría eliminada exitosamente", {
        description: `La categoría "${categoryToDelete.name.es}" ha sido eliminada correctamente.`
      });
    } catch (err: unknown) {
      console.error("Error deleting category:", err);
      const errorMessage = err instanceof Error ? err.message : String(err);
      const displayError = errorMessage.includes("products")
        ? t("deleteErrorWithProducts")
        : t("deleteError");
      setError(displayError);

      if (errorMessage.includes("products")) {
        toast.error("No se puede eliminar la categoría", {
          description: "Esta categoría tiene productos asociados. Primero debes eliminar o reasignar los productos."
        });
      } else {
        toast.error("Error al eliminar categoría", {
          description: err instanceof Error ? err.message : "Ocurrió un error inesperado al eliminar la categoría."
        });
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const isSearching = searchTerm.trim().length > 0;

  const filteredCategories = isSearching
    ? categories.filter((category) => {
        const search = searchTerm.toLowerCase();
        return (
          category.name.es.toLowerCase().includes(search) ||
          category.name.en.toLowerCase().includes(search) ||
          category.slug.es.toLowerCase().includes(search) ||
          category.slug.en.toLowerCase().includes(search)
        );
      })
    : categories;

  if (isLoading) {
    return <PanelLoading text="Cargando categorías…" />;
  }

  return (
    <div className="c-productos pn-stack">
      <PanelHead
        title={t("title")}
        sub={t("subtitle")}
        actions={
          <>
            {hasUnsavedOrder && !isSearching && (
              <button type="button" className="btn btn-gold" onClick={handleSaveOrder} disabled={isSavingOrder}>
                {isSavingOrder ? <Spinner /> : <Save className="h-4 w-4" aria-hidden="true" />}
                {isSavingOrder ? "Guardando..." : "Guardar orden"}
              </button>
            )}
            <Link href="/admin/productos/categorias/nuevo" className="btn btn-pri">
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("newCategory")}
            </Link>
          </>
        }
      />

      <div className="pn-bar">
        <label className="pn-inicon" style={{ flex: "1 1 280px", maxWidth: 420 }}>
          <Search className="h-4 w-4" aria-hidden="true" />
          <input
            className="in"
            type="search"
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </label>
        <StatTile label={t("totalCategories")} value={categories.length} />
      </div>
      {!isSearching && categories.length > 1 && (
        <p className="pn-note">
          Arrastra las filas para cambiar el orden en que se muestran las categorías a los clientes.
        </p>
      )}
      {isSearching && (
        <p className="pn-alert">
          El reordenamiento está desactivado mientras buscas. Borra la búsqueda para poder arrastrar.
        </p>
      )}

      {/* DndContext fuera de <table>: su región para lectores de pantalla es un <div> */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <div className="card pn-tablewrap">
          <table className="pn-table pn-cards">
            <thead>
              <tr>
                <th scope="col" style={{ width: 44 }}>
                  <span className="sr-only">Orden</span>
                </th>
                <th scope="col">{t("nameColumn")}</th>
                <th scope="col">{t("slugColumn")}</th>
                <th scope="col">{t("descriptionColumn")}</th>
                <th scope="col" className="num">{t("actionsColumn")}</th>
              </tr>
            </thead>
            <SortableContext
              items={categories.map((c) => c.id)}
              strategy={verticalListSortingStrategy}
            >
              <tbody>
                {filteredCategories.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="pn-wide">
                      <EmptyState title={searchTerm ? t("noCategoriesFound") : t("noCategories")} />
                    </td>
                  </tr>
                ) : (
                  filteredCategories.map((category) => (
                    <SortableCategoryRow
                      key={category.id}
                      category={category}
                      isDragDisabled={isSearching}
                      onEditClick={() => {}}
                      onDeleteClick={() => handleDeleteClick(category)}
                    />
                  ))
                )}
              </tbody>
            </SortableContext>
          </table>
        </div>
      </DndContext>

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
          <div className="pn-alert bad" role="alert" style={{ marginBottom: 8 }}>
            {error}
          </div>
        )}
        <div className="pn-alert">{t("deleteWarning")}</div>
      </ConfirmDialog>
    </div>
  );
}
