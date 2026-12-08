"use client";

// Edición de una categoría interna y sus subcategorías, con el lenguaje del panel.
import { useState, useEffect, use } from "react";
import { useRouter } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { ArrowLeft, Save } from "lucide-react";
import { toast } from "sonner";
import {
  getInternalCategoryById,
  updateInternalCategory,
  getInternalSubcategories,
  createInternalSubcategory,
  updateInternalSubcategory,
  deleteInternalSubcategory,
  type InternalSubcategory,
} from "@/lib/supabase/internal-categories";
import { Plus, Trash2, ArrowUp, ArrowDown } from "lucide-react";
import { PanelLoading } from "@/components/admin/panel/ui";
import {
  ConfirmDialog,
  EmptyState,
  Field,
  PanelCard,
  PanelDialog,
  PanelHead,
  Spinner,
} from "@/components/admin/panel/kit";

interface EditInternalCategoryPageProps {
  params: Promise<{ id: string }>;
}

export default function EditInternalCategoryPage({ params }: EditInternalCategoryPageProps) {
  const resolvedParams = use(params);
  const router = useRouter();
  const t = useTranslations("admin.internalCategories");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [subcategories, setSubcategories] = useState<InternalSubcategory[]>([]);
  const [isLoadingSubcategories, setIsLoadingSubcategories] = useState(false);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  // Subcategoría que se va a eliminar (confirmación en un diálogo del panel)
  const [pendingSubDelete, setPendingSubDelete] = useState<string | null>(null);
  const [newSubcategoryData, setNewSubcategoryData] = useState({
    name: "",
    special_code: "",
  });
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    color: "",
    is_active: true,
  });

  const categoryId = resolvedParams.id;

  // Validar que el ID sea un UUID válido
  const isValidUUID = (id: string): boolean => {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    return uuidRegex.test(id);
  };

  const loadSubcategories = async () => {
    if (!categoryId || !isValidUUID(categoryId)) {
      return;
    }

    setIsLoadingSubcategories(true);
    try {
      const subs = await getInternalSubcategories(categoryId);
      setSubcategories(subs);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Error desconocido al cargar las subcategorías";
      toast.error("Error al cargar subcategorías", {
        description: errorMessage,
      });
    } finally {
      setIsLoadingSubcategories(false);
    }
  };

  useEffect(() => {
    const loadCategory = async () => {
      if (!categoryId || !isValidUUID(categoryId)) {
        return;
      }

      setIsLoading(true);
      try {
        const category = await getInternalCategoryById(categoryId);
        if (!category) {
          toast.error("Categoría interna no encontrada", {
            description: "No se pudo encontrar la categoría solicitada",
          });
          router.push("/admin/categorias-internas");
          return;
        }

        setFormData({
          name: category.name,
          description: category.description || "",
          color: category.color || "",
          is_active: category.is_active,
        });
      } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : "Error desconocido al cargar la categoría";
        // Solo mostrar error si no es el error de "no encontrado"
        if ((error as { code?: string } | null)?.code !== "PGRST116") {
          toast.error("Error al cargar categoría interna", {
            description: errorMessage,
          });
        } else {
          toast.error("Categoría interna no encontrada", {
            description: "La categoría solicitada no existe en la base de datos",
          });
        }
        router.push("/admin/categorias-internas");
      } finally {
        setIsLoading(false);
      }
    };

    // Solo cargar si el ID es válido
    if (categoryId && isValidUUID(categoryId)) {
      loadCategory();
      // loadSubcategories también la usan los botones de la página; activa su indicador de
      // carga antes de pedir los datos, igual que en el montaje
      // eslint-disable-next-line react-hooks/set-state-in-effect
      loadSubcategories();
    } else if (categoryId) {
      // Si hay un ID pero no es válido, redirigir
      toast.error("Categoría interna no encontrada", {
        description: "El ID de categoría proporcionado no es válido",
      });
      router.push("/admin/categorias-internas");
    }
  }, [categoryId]);

  const handleAddSubcategory = async () => {
    if (!newSubcategoryData.name.trim()) {
      toast.error("Nombre requerido", {
        description: "Por favor ingresa un nombre para la subcategoría",
      });
      return;
    }

    try {
      const newSubcategory = await createInternalSubcategory({
        internal_category_id: categoryId,
        name: newSubcategoryData.name.trim(),
        special_code: newSubcategoryData.special_code.trim() || undefined,
        // max + 1 para no chocar con órdenes existentes después de eliminar subcategorías
        display_order: subcategories.reduce((max, sub) => Math.max(max, sub.display_order ?? 0), -1) + 1,
      });
      setSubcategories([...subcategories, newSubcategory]);
      toast.success("Subcategoría creada exitosamente", {
        description: `La subcategoría "${newSubcategoryData.name}" ha sido creada`,
      });
      // Limpiar el formulario y cerrar el diálogo
      setNewSubcategoryData({ name: "", special_code: "" });
      setIsAddDialogOpen(false);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Error desconocido al crear la subcategoría";
      toast.error("Error al crear subcategoría", {
        description: errorMessage,
      });
    }
  };

  const handleUpdateSubcategory = async (subcategoryId: string, field: string, value: string | boolean) => {
    try {
      // Si el campo es special_code y el valor es una cadena vacía, establecerlo como null
      const updateValue = field === "special_code" && value === "" ? null : value;
      const updated = await updateInternalSubcategory(subcategoryId, { [field]: updateValue });
      setSubcategories(subcategories.map(sub => sub.id === subcategoryId ? updated : sub));
      toast.success("Subcategoría actualizada exitosamente", {
        description: `El campo ha sido actualizado`,
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Error desconocido al actualizar la subcategoría";
      toast.error("Error al actualizar subcategoría", {
        description: errorMessage,
      });
    }
  };

  const handleDeleteSubcategory = async (subcategoryId: string) => {
    // La confirmación se pide antes, en el diálogo del panel
    const subcategoryToDelete = subcategories.find(sub => sub.id === subcategoryId);

    try {
      await deleteInternalSubcategory(subcategoryId);
      setSubcategories(subcategories.filter(sub => sub.id !== subcategoryId));
      toast.success("Subcategoría eliminada exitosamente", {
        description: subcategoryToDelete ? `La subcategoría "${subcategoryToDelete.name}" ha sido eliminada` : "La subcategoría ha sido eliminada",
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Error desconocido al eliminar la subcategoría";
      toast.error("Error al eliminar subcategoría", {
        description: errorMessage,
      });
    }
  };

  const handleMoveSubcategory = async (subcategoryId: string, direction: "up" | "down") => {
    const index = subcategories.findIndex(sub => sub.id === subcategoryId);
    if (index === -1) return;

    const newIndex = direction === "up" ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= subcategories.length) return;

    // Renumerar toda la lista por índice (evita movimientos sin efecto cuando hay órdenes repetidos o huecos)
    const reordered = [...subcategories];
    [reordered[index], reordered[newIndex]] = [reordered[newIndex], reordered[index]];

    try {
      for (let i = 0; i < reordered.length; i++) {
        if (reordered[i].display_order !== i) {
          await updateInternalSubcategory(reordered[i].id, { display_order: i });
        }
      }
      await loadSubcategories();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Error desconocido al reordenar la subcategoría";
      toast.error("Error al reordenar subcategoría", {
        description: errorMessage,
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validar campos requeridos
    if (!formData.name.trim()) {
      toast.error("Nombre requerido", {
        description: "Por favor ingresa un nombre para la categoría interna",
      });
      return;
    }

    setIsSaving(true);

    try {
      await updateInternalCategory(categoryId, {
        name: formData.name.trim(),
        // Enviar "" (no undefined) para poder limpiar descripción y color
        description: formData.description.trim(),
        color: formData.color.trim(),
        is_active: formData.is_active,
      });

      toast.success("Categoría interna actualizada exitosamente", {
        description: `La categoría "${formData.name}" ha sido actualizada`,
      });

      router.push("/admin/categorias-internas");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Error desconocido al actualizar la categoría";
      toast.error("Error al actualizar categoría interna", {
        description: errorMessage,
      });
    } finally {
      setIsSaving(false);
    }
  };


  if (isLoading) {
    return <PanelLoading text="Cargando categoría…" />;
  }

  return (
    <div className="c-productos pn-stack">
      <PanelHead
        back={
          <button type="button" onClick={() => router.back()}>
            <ArrowLeft size={14} aria-hidden="true" />
            {t("back")}
          </button>
        }
        title={t("editCategory")}
        sub={t("editCategorySubtitle")}
      />

      <form onSubmit={handleSubmit} className="pn-stack">
        <PanelCard title={t("basicInfo")} sub={t("basicInfoDescription")} style={{ maxWidth: 760 }}>
          <div className="pn-stack">
            <Field htmlFor="name" label={t("categoryName")} required>
              <input
                id="name"
                className="in"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder={t("namePlaceholder")}
                required
              />
            </Field>

            <Field htmlFor="description" label={t("description")}>
              <textarea
                id="description"
                className="in"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder={t("descriptionPlaceholder")}
                rows={4}
              />
            </Field>

            <Field htmlFor="color" label={t("color")} hint={t("colorDescription")}>
              <div className="pn-colorpick">
                <input
                  id="color"
                  type="color"
                  value={formData.color || "#D4AF37"}
                  onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                />
                <input
                  type="text"
                  className="in pn-code"
                  aria-label={`${t("color")} (hex)`}
                  value={formData.color}
                  onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                  placeholder="#D4AF37"
                  pattern="^#[0-9A-Fa-f]{6}$"
                />
              </div>
            </Field>

            <label className="pn-check" htmlFor="is_active">
              <input
                id="is_active"
                type="checkbox"
                checked={formData.is_active}
                onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
              />
              {t("isActive")}
            </label>
          </div>
        </PanelCard>

        {/* Subcategorías */}
        <PanelCard
          title={t("subcategories") || "Subcategorías"}
          sub={t("subcategoriesDescription") || "Gestiona las subcategorías de esta categoría interna"}
          actions={
            <button
              type="button"
              className="btn btn-line btn-sm"
              disabled={isLoadingSubcategories}
              onClick={() => setIsAddDialogOpen(true)}
            >
              <Plus size={14} aria-hidden="true" />
              {t("addSubcategory") || "Agregar Subcategoría"}
            </button>
          }
        >
          {isLoadingSubcategories ? (
            <div className="pn-empty" role="status" aria-label={t("subcategories") || "Subcategorías"}>
              <Spinner size={18} />
            </div>
          ) : subcategories.length === 0 ? (
            <EmptyState
              title={t("noSubcategories") || "No hay subcategorías. Haz clic en 'Agregar Subcategoría' para crear una."}
            />
          ) : (
            <div>
              {subcategories.map((subcategory, index) => (
                <div key={subcategory.id} className="pn-subrow">
                  <div className="pn-submove">
                    <button
                      type="button"
                      className="btn btn-line btn-icon"
                      onClick={() => handleMoveSubcategory(subcategory.id, "up")}
                      disabled={index === 0}
                      aria-label={`Subir ${subcategory.name}`}
                    >
                      <ArrowUp size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-line btn-icon"
                      onClick={() => handleMoveSubcategory(subcategory.id, "down")}
                      disabled={index === subcategories.length - 1}
                      aria-label={`Bajar ${subcategory.name}`}
                    >
                      <ArrowDown size={14} aria-hidden="true" />
                    </button>
                  </div>
                  <input
                    className="in pn-code"
                    value={subcategory.special_code || ""}
                    onChange={(e) => handleUpdateSubcategory(subcategory.id, "special_code", e.target.value)}
                    placeholder={t("specialCode") || "Código Especial"}
                    aria-label={`${t("specialCode") || "Código Especial"} · ${subcategory.name}`}
                  />
                  <input
                    className="in"
                    value={subcategory.name}
                    onChange={(e) => handleUpdateSubcategory(subcategory.id, "name", e.target.value)}
                    placeholder={t("subcategoryName") || "Nombre"}
                    aria-label={`${t("subcategoryName") || "Nombre"} · ${subcategory.name}`}
                  />
                  <div className="pn-colorpick">
                    <input
                      type="color"
                      value={subcategory.color || "#D4AF37"}
                      onChange={(e) => handleUpdateSubcategory(subcategory.id, "color", e.target.value)}
                      aria-label={`${t("color")} · ${subcategory.name}`}
                    />
                    <input
                      type="text"
                      className="in pn-code"
                      value={subcategory.color || ""}
                      onChange={(e) => handleUpdateSubcategory(subcategory.id, "color", e.target.value)}
                      placeholder="#D4AF37"
                      aria-label={`${t("color")} (hex) · ${subcategory.name}`}
                    />
                  </div>
                  <label className="pn-check" style={{ whiteSpace: "nowrap" }}>
                    <input
                      type="checkbox"
                      checked={subcategory.is_active}
                      onChange={(e) => handleUpdateSubcategory(subcategory.id, "is_active", e.target.checked)}
                    />
                    {t("active")}
                  </label>
                  <button
                    type="button"
                    className="btn btn-red btn-icon pn-subdel"
                    onClick={() => setPendingSubDelete(subcategory.id)}
                    aria-label={`Eliminar ${subcategory.name}`}
                    title="Eliminar"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </PanelCard>

        {/* Acciones */}
        <div className="pn-formfoot">
          <button type="button" className="btn btn-line" onClick={() => router.back()} disabled={isSaving}>
            {t("cancel")}
          </button>
          <button type="submit" className="btn btn-pri" disabled={isSaving}>
            {isSaving ? (
              <>
                <Spinner />
                {t("saving")}
              </>
            ) : (
              <>
                <Save size={16} aria-hidden="true" />
                {t("saveCategory")}
              </>
            )}
          </button>
        </div>
      </form>

      {/* Nueva subcategoría */}
      <PanelDialog
        open={isAddDialogOpen}
        onOpenChange={setIsAddDialogOpen}
        title={t("addSubcategory") || "Agregar Subcategoría"}
        description={t("addSubcategoryDescription") || "Ingresa el nombre y código especial de la nueva subcategoría"}
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="btn btn-line"
              onClick={() => {
                setIsAddDialogOpen(false);
                setNewSubcategoryData({ name: "", special_code: "" });
              }}
            >
              {t("cancel") || "Cancelar"}
            </button>
            <button
              type="button"
              className="btn btn-pri"
              onClick={handleAddSubcategory}
              disabled={!newSubcategoryData.name.trim()}
            >
              {t("add") || "Agregar"}
            </button>
          </>
        }
      >
        <div className="pn-stack">
          <Field
            htmlFor="new-subcategory-code"
            label={
              <>
                {t("specialCode") || "Código Especial"}{" "}
                <span className="pn-muted" style={{ fontWeight: 500 }}>
                  ({t("optional") || "opcional"})
                </span>
              </>
            }
          >
            <input
              id="new-subcategory-code"
              className="in"
              value={newSubcategoryData.special_code}
              onChange={(e) => setNewSubcategoryData({ ...newSubcategoryData, special_code: e.target.value })}
              placeholder={t("specialCodePlaceholder") || "Ej: ABC123"}
            />
          </Field>
          <Field htmlFor="new-subcategory-name" label={t("subcategoryName") || "Nombre"} required>
            <input
              id="new-subcategory-name"
              className="in"
              value={newSubcategoryData.name}
              onChange={(e) => setNewSubcategoryData({ ...newSubcategoryData, name: e.target.value })}
              placeholder={t("subcategoryNamePlaceholder") || "Nombre de la subcategoría"}
              required
            />
          </Field>
        </div>
      </PanelDialog>

      {/* Confirmación para eliminar una subcategoría (antes window.confirm) */}
      <ConfirmDialog
        open={pendingSubDelete !== null}
        onOpenChange={(open) => !open && setPendingSubDelete(null)}
        title="Eliminar subcategoría"
        confirmLabel="Eliminar"
        cancelLabel={t("cancel")}
        onConfirm={() => {
          const id = pendingSubDelete;
          setPendingSubDelete(null);
          if (id) handleDeleteSubcategory(id);
        }}
      >
        <p>{t("deleteSubcategoryConfirm") || "¿Estás seguro de eliminar esta subcategoría?"}</p>
      </ConfirmDialog>
    </div>
  );
}
