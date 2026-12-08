"use client";

import { useState, useEffect, use } from "react";
import { useRouter } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowLeft, Save } from "lucide-react";
import { Spinner, PanelHead } from "@/components/admin/panel/kit";
import { PanelLoading } from "@/components/admin/panel/ui";
import {
  MultilingualInput,
  MultilingualForm,
  MultilingualCard,
  useMultilingualForm
} from "@/components/admin/multilingual-form";
import { getBlogCategoryById, updateBlogCategory } from "@/lib/supabase/blog-multilingual";

interface CategoryFormData {
  name: { es: string; en: string };
  description: { es: string; en: string };
}

interface EditCategoryPageProps {
  params: Promise<{ id: string }>;
}

export default function EditBlogCategoryPage({ params }: EditCategoryPageProps) {
  // En Next 16 `params` es una Promise
  const { id } = use(params);
  const router = useRouter();
  const t = useTranslations("admin.blogCategories");
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(true);

  const defaultData: CategoryFormData = {
    name: { es: "", en: "" },
    description: { es: "", en: "" },
  };

  const {
    formData,
    updateField,
    validateForm,
    setFormData,
  } = useMultilingualForm<CategoryFormData>(defaultData);

  useEffect(() => {
    const loadCategory = async () => {
      setIsLoadingData(true);
      try {
        const category = await getBlogCategoryById(id);
        if (category) {
          setFormData({
            name: category.name,
            description: category.description || { es: "", en: "" },
          });
        } else {
          toast.error("Categoría no encontrada", {
            description: "La categoría que intentas editar no existe o ha sido eliminada.",
          });
          router.push("/admin/blog/categorias");
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Error desconocido al cargar la categoría";
        toast.error("Error al cargar categoría", {
          description: errorMessage,
        });
        router.push("/admin/blog/categorias");
      } finally {
        setIsLoadingData(false);
      }
    };

    loadCategory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      // Validar campos requeridos
      const requiredFields: (keyof CategoryFormData)[] = ["name"];
      if (!validateForm(requiredFields)) {
        toast.error("Campos requeridos", {
          description: "Por favor completa todos los campos obligatorios en ambos idiomas.",
        });
        setIsLoading(false);
        return;
      }

      const categoryData = {
        name: formData.name,
        // Enviar siempre la descripción (vacía = limpiar)
        description: formData.description,
      };

      await updateBlogCategory(id, categoryData);
      toast.success("Categoría actualizada", {
        description: `La categoría "${formData.name.es}" se actualizó exitosamente.`,
      });
      router.push("/admin/blog/categorias");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Error desconocido al actualizar la categoría";
      toast.error("Error al actualizar categoría", {
        description: errorMessage,
      });
    } finally {
      setIsLoading(false);
    }
  };

  if (isLoadingData) {
    return <PanelLoading text="Cargando categoría…" />;
  }

  return (
    <div className="c-contenido pn-stack" style={{ maxWidth: 820 }}>
      <PanelHead
        back={
          <button type="button" onClick={() => router.back()}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t("back")}
          </button>
        }
        title={t("editCategory")}
        sub={t("editCategorySubtitle")}
      />

      <MultilingualForm onSubmit={handleSubmit}>
        <MultilingualCard title={t("basicInfo")}>
          <div className="pn-stack">
            <MultilingualInput
              label={t("categoryName")}
              value={formData.name}
              onChange={(value) => updateField("name", value)}
              placeholder={{
                es: "Ej: Cuidados",
                en: "Ex: Care"
              }}
              required
            />

            <MultilingualInput
              label={t("description")}
              value={formData.description}
              onChange={(value) => updateField("description", value)}
              placeholder={{
                es: "Descripción de la categoría...",
                en: "Category description..."
              }}
              type="textarea"
            />
          </div>
        </MultilingualCard>

        {/* Acciones */}
        <div className="pn-formfoot">
          <button
            type="button"
            className="btn btn-line"
            onClick={() => router.back()}
            disabled={isLoading}
          >
            {t("cancel")}
          </button>
          <button type="submit" className="btn btn-pri" disabled={isLoading}>
            {isLoading ? <Spinner /> : <Save className="h-4 w-4" aria-hidden="true" />}
            {isLoading ? t("saving") : t("saveCategory")}
          </button>
        </div>
      </MultilingualForm>
    </div>
  );
}
