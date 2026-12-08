"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowLeft, Save } from "lucide-react";
import { Spinner, PanelHead } from "@/components/admin/panel/kit";
import {
  MultilingualInput,
  MultilingualForm,
  MultilingualCard,
  useMultilingualForm
} from "@/components/admin/multilingual-form";
import { createBlogCategory } from "@/lib/supabase/blog-multilingual";

interface CategoryFormData {
  name: { es: string; en: string };
  description: { es: string; en: string };
}

export default function NewBlogCategoryPage() {
  const router = useRouter();
  const t = useTranslations("admin.blogCategories");
  const [isLoading, setIsLoading] = useState(false);

  const defaultData: CategoryFormData = {
    name: { es: "", en: "" },
    description: { es: "", en: "" },
  };

  const {
    formData,
    updateField,
    validateForm,
  } = useMultilingualForm<CategoryFormData>(defaultData);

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
        description: formData.description.es || formData.description.en
          ? formData.description
          : undefined,
      };

      await createBlogCategory(categoryData);
      toast.success("Categoría creada", {
        description: `La categoría "${formData.name.es}" se creó exitosamente.`,
      });
      router.push("/admin/blog/categorias");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Error desconocido al crear la categoría";
      toast.error("Error al crear categoría", {
        description: errorMessage,
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="c-contenido pn-stack" style={{ maxWidth: 820 }}>
      <PanelHead
        back={
          <button type="button" onClick={() => router.back()}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t("back")}
          </button>
        }
        title={t("newCategory")}
        sub={t("newCategorySubtitle")}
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
