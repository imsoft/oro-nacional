"use client";

// Alta de una categoría interna, con el lenguaje del panel.
import { useState } from "react";
import { useRouter } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { ArrowLeft, Save } from "lucide-react";
import { toast } from "sonner";
import { createInternalCategory } from "@/lib/supabase/internal-categories";
import { Field, PanelCard, PanelHead, Spinner } from "@/components/admin/panel/kit";

export default function NewInternalCategoryPage() {
  const router = useRouter();
  const t = useTranslations("admin.internalCategories");
  const [isLoading, setIsLoading] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    color: "",
    is_active: true,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validar campos requeridos
    if (!formData.name.trim()) {
      toast.error("Nombre requerido", {
        description: "Por favor ingresa un nombre para la categoría interna",
      });
      return;
    }

    setIsLoading(true);

    try {
      await createInternalCategory({
        name: formData.name.trim(),
        description: formData.description.trim() || undefined,
        color: formData.color.trim() || undefined,
        is_active: formData.is_active,
      });

      toast.success("Categoría interna creada exitosamente", {
        description: `La categoría "${formData.name}" ha sido creada`,
      });

      router.push("/admin/categorias-internas");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Error desconocido al crear la categoría";
      toast.error("Error al crear categoría interna", {
        description: errorMessage,
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="c-productos pn-stack">
      <PanelHead
        back={
          <button type="button" onClick={() => router.back()}>
            <ArrowLeft size={14} aria-hidden="true" />
            {t("back")}
          </button>
        }
        title={t("newCategory")}
        sub={t("newCategorySubtitle")}
      />

      <form onSubmit={handleSubmit} className="pn-stack" style={{ maxWidth: 760 }}>
        <PanelCard title={t("basicInfo")} sub={t("basicInfoDescription")}>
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

        {/* Acciones */}
        <div className="pn-formfoot">
          <button type="button" className="btn btn-line" onClick={() => router.back()} disabled={isLoading}>
            {t("cancel")}
          </button>
          <button type="submit" className="btn btn-pri" disabled={isLoading}>
            {isLoading ? (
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
    </div>
  );
}
