"use client";

import { useState, useEffect, use } from "react";
import { useRouter } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { ArrowLeft, Save, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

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
    const subcategoryToDelete = subcategories.find(sub => sub.id === subcategoryId);
    if (!confirm(t("deleteSubcategoryConfirm") || "¿Estás seguro de eliminar esta subcategoría?")) {
      return;
    }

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
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-[#D4AF37]" />
      </div>
    );
  }

  return (
    <div className="w-full">
      {/* Header */}
      <div className="mb-8">
        <Button
          variant="ghost"
          onClick={() => router.back()}
          className="mb-4 -ml-2"
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          {t("back")}
        </Button>
        <h1 className="text-3xl font-bold text-foreground">{t("editCategory")}</h1>
        <p className="mt-2 text-muted-foreground">
          {t("editCategorySubtitle")}
        </p>
      </div>

      <form onSubmit={handleSubmit}>
        <Card>
          <CardHeader>
            <CardTitle>{t("basicInfo")}</CardTitle>
            <CardDescription>
              {t("basicInfoDescription")}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">
                {t("categoryName")} <span className="text-red-500">*</span>
              </Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder={t("namePlaceholder")}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">{t("description")}</Label>
              <Textarea
                id="description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder={t("descriptionPlaceholder")}
                rows={4}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="color">{t("color")}</Label>
              <div className="flex items-center gap-4">
                <Input
                  id="color"
                  type="color"
                  value={formData.color || "#D4AF37"}
                  onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                  className="w-20 h-10"
                />
                <Input
                  type="text"
                  value={formData.color}
                  onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                  placeholder="#D4AF37"
                  pattern="^#[0-9A-Fa-f]{6}$"
                  className="flex-1"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {t("colorDescription")}
              </p>
            </div>

            <div className="flex items-center space-x-2">
              <Checkbox
                id="is_active"
                checked={formData.is_active}
                onCheckedChange={(checked) =>
                  setFormData({ ...formData, is_active: checked === true })
                }
              />
              <Label htmlFor="is_active" className="cursor-pointer">
                {t("isActive")}
              </Label>
            </div>
          </CardContent>
        </Card>

        {/* Subcategorías */}
        <Card className="mt-6">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>{t("subcategories") || "Subcategorías"}</CardTitle>
                <CardDescription>
                  {t("subcategoriesDescription") || "Gestiona las subcategorías de esta categoría interna"}
                </CardDescription>
              </div>
              <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
                <DialogTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isLoadingSubcategories}
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    {t("addSubcategory") || "Agregar Subcategoría"}
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-[425px]">
                  <DialogHeader>
                    <DialogTitle>{t("addSubcategory") || "Agregar Subcategoría"}</DialogTitle>
                    <DialogDescription>
                      {t("addSubcategoryDescription") || "Ingresa el nombre y código especial de la nueva subcategoría"}
                    </DialogDescription>
                  </DialogHeader>
                  <div className="grid gap-4 py-4">
                    <div className="grid gap-2">
                      <Label htmlFor="new-subcategory-code">
                        {t("specialCode") || "Código Especial"} <span className="text-muted-foreground text-xs">({t("optional") || "opcional"})</span>
                      </Label>
                      <Input
                        id="new-subcategory-code"
                        value={newSubcategoryData.special_code}
                        onChange={(e) => setNewSubcategoryData({ ...newSubcategoryData, special_code: e.target.value })}
                        placeholder={t("specialCodePlaceholder") || "Ej: ABC123"}
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="new-subcategory-name">
                        {t("subcategoryName") || "Nombre"} <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        id="new-subcategory-name"
                        value={newSubcategoryData.name}
                        onChange={(e) => setNewSubcategoryData({ ...newSubcategoryData, name: e.target.value })}
                        placeholder={t("subcategoryNamePlaceholder") || "Nombre de la subcategoría"}
                        required
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setIsAddDialogOpen(false);
                        setNewSubcategoryData({ name: "", special_code: "" });
                      }}
                    >
                      {t("cancel") || "Cancelar"}
                    </Button>
                    <Button
                      type="button"
                      onClick={handleAddSubcategory}
                      disabled={!newSubcategoryData.name.trim()}
                    >
                      {t("add") || "Agregar"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          </CardHeader>
          <CardContent>
            {isLoadingSubcategories ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-[#D4AF37]" />
              </div>
            ) : subcategories.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                {t("noSubcategories") || "No hay subcategorías. Haz clic en 'Agregar Subcategoría' para crear una."}
              </p>
            ) : (
              <div className="space-y-3">
                {subcategories.map((subcategory, index) => (
                  <div
                    key={subcategory.id}
                    className="flex items-center gap-3 p-3 border rounded-lg bg-card"
                  >
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => handleMoveSubcategory(subcategory.id, "up")}
                        disabled={index === 0}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => handleMoveSubcategory(subcategory.id, "down")}
                        disabled={index === subcategories.length - 1}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className="flex-1 grid grid-cols-1 md:grid-cols-4 gap-3">
                      <Input
                        value={subcategory.special_code || ""}
                        onChange={(e) => handleUpdateSubcategory(subcategory.id, "special_code", e.target.value)}
                        placeholder={t("specialCode") || "Código Especial"}
                        className="h-9"
                      />
                      <Input
                        value={subcategory.name}
                        onChange={(e) => handleUpdateSubcategory(subcategory.id, "name", e.target.value)}
                        placeholder={t("subcategoryName") || "Nombre"}
                        className="h-9"
                      />
                      <div className="flex items-center gap-2">
                        {subcategory.color && (
                          <div
                            className="w-6 h-6 rounded border border-border"
                            style={{ backgroundColor: subcategory.color }}
                          />
                        )}
                        <Input
                          type="color"
                          value={subcategory.color || "#D4AF37"}
                          onChange={(e) => handleUpdateSubcategory(subcategory.id, "color", e.target.value)}
                          className="w-16 h-9"
                        />
                        <Input
                          type="text"
                          value={subcategory.color || ""}
                          onChange={(e) => handleUpdateSubcategory(subcategory.id, "color", e.target.value)}
                          placeholder="#D4AF37"
                          className="flex-1 h-9"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={subcategory.is_active}
                          onCheckedChange={(checked) =>
                            handleUpdateSubcategory(subcategory.id, "is_active", checked === true)
                          }
                        />
                        <Label className="text-sm">{t("isActive")}</Label>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-50"
                      onClick={() => handleDeleteSubcategory(subcategory.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Actions */}
        <div className="flex justify-end gap-4 mt-6">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.back()}
            disabled={isSaving}
          >
            {t("cancel")}
          </Button>
          <Button
            type="submit"
            className="bg-[#D4AF37] hover:bg-[#B8941E] text-[#1a1a1a]"
            disabled={isSaving}
          >
            {isSaving ? (
              <>
                <Save className="mr-2 h-4 w-4 animate-spin" />
                {t("saving")}
              </>
            ) : (
              <>
                <Save className="mr-2 h-4 w-4" />
                {t("saveCategory")}
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

