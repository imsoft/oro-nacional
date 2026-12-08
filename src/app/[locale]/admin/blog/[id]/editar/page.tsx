"use client";

import { useState, useEffect, use } from "react";
import { useRouter } from "@/i18n/routing";
import { toast } from "sonner";
import { ArrowLeft } from "lucide-react";
import { PanelLoading } from "@/components/admin/panel/ui";
import { EmptyState, PanelHead } from "@/components/admin/panel/kit";
import { BlogImageDrop, BlogImageShown, BlogPostEditor } from "@/components/admin/blog-post-editor";
import { Link } from "@/i18n/routing";
import {
  getBlogPostById,
  getBlogCategories,
  updateBlogPost,
} from "@/lib/supabase/blog";
import { useAuthStore } from "@/stores/auth-store";
import type { BlogCategory, BlogPostDetail } from "@/types/blog";

export default function EditPostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // En Next 16 `params` es una Promise
  const { id } = use(params);
  const router = useRouter();
  const user = useAuthStore((state) => state.user);

  // Form state
  const [title, setTitle] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [content, setContent] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [status, setStatus] = useState<"draft" | "published">("draft");
  const [tags, setTags] = useState<string>("");
  const [availableLanguages, setAvailableLanguages] = useState<string[]>(["es"]);
  const [currentFeaturedImage, setCurrentFeaturedImage] = useState<string | null>(null);
  const [newFeaturedImage, setNewFeaturedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  // El admin pidió quitar la imagen actual (se elimina al guardar)
  const [removeCurrentImage, setRemoveCurrentImage] = useState(false);

  // Data state
  const [categories, setCategories] = useState<BlogCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [post, setPost] = useState<BlogPostDetail | null>(null);

  // Cargar post y categorías
  useEffect(() => {
    const loadData = async () => {
      setIsLoading(true);
      try {
        const [postData, categoriesData] = await Promise.all([
          getBlogPostById(id),
          getBlogCategories(),
        ]);

        if (!postData) {
          toast.error("Post no encontrado", {
            description: "El post que intentas editar no existe o ha sido eliminado.",
          });
          router.push("/admin/blog");
          return;
        }

        // Llenar el formulario con los datos del post
        setPost(postData);
        setTitle(postData.title);
        setExcerpt(postData.excerpt || "");
        setContent(postData.content);
        setCategoryId(postData.category_id || "");
        setStatus(postData.status);
        setAvailableLanguages(postData.available_languages || ["es"]);
        setCurrentFeaturedImage(postData.featured_image || null);
        setTags(postData.tags?.map((tag) => tag.name).join(", ") || "");
        setCategories(categoriesData);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Error desconocido al cargar el post";
        toast.error("Error al cargar el post", {
          description: errorMessage,
        });
      } finally {
        setIsLoading(false);
      }
    };

    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Manejar cambio de imagen
  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setNewFeaturedImage(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  // Eliminar imagen nueva
  const handleRemoveNewImage = () => {
    setNewFeaturedImage(null);
    setImagePreview(null);
  };

  // Eliminar imagen actual
  const handleRemoveCurrentImage = () => {
    setCurrentFeaturedImage(null);
    setRemoveCurrentImage(true);
  };

  // Enviar formulario
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!user) {
      toast.error("No autorizado", {
        description: "Debes iniciar sesión para editar un post.",
      });
      return;
    }

    if (!title.trim()) {
      toast.error("Título requerido", {
        description: "El título del post es obligatorio.",
      });
      return;
    }

    if (!content.trim()) {
      toast.error("Contenido requerido", {
        description: "El contenido del post es obligatorio.",
      });
      return;
    }

    setIsSaving(true);

    try {
      const updates = {
        title: title.trim(),
        excerpt: excerpt.trim(), // "" permite limpiar el extracto
        content: content.trim(),
        featured_image: newFeaturedImage || undefined,
        category_id: categoryId || undefined,
        status,
        tags: tags
          .split(",")
          .map((t) => t.trim())
          .filter((t) => t.length > 0),
        available_languages: availableLanguages,
      };

      const result = await updateBlogPost(id, updates, {
        removeFeaturedImage: removeCurrentImage && !newFeaturedImage,
      });

      if (result) {
        toast.success("Post actualizado", {
          description: `El post "${title.trim()}" se actualizó exitosamente.`,
        });
        router.push("/admin/blog");
      } else {
        toast.error("Error al actualizar", {
          description: newFeaturedImage
            ? "No se pudo actualizar el post. Verifica que la imagen se pueda subir e intenta de nuevo."
            : "No se pudo actualizar el post. Por favor intenta de nuevo.",
        });
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Error desconocido al actualizar el post";
      toast.error("Error al actualizar el post", {
        description: errorMessage,
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Loading state
  if (isLoading) {
    return <PanelLoading text="Cargando artículo…" />;
  }

  if (!post) {
    return (
      <div className="c-contenido card">
        <EmptyState
          title="Post no encontrado"
          action={
            <Link href="/admin/blog" className="btn btn-line btn-sm">
              Volver al blog
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="c-contenido pn-stack">
      <PanelHead
        back={
          <Link href="/admin/blog">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Volver al blog
          </Link>
        }
        title="Editar artículo"
        sub="Modifica la información de tu publicación"
      />

      <BlogPostEditor
        onSubmit={handleSubmit}
        onCancel={() => router.push("/admin/blog")}
        busy={isSaving}
        submitLabel="Guardar cambios"
        busyLabel="Guardando..."
        title={title}
        setTitle={setTitle}
        excerpt={excerpt}
        setExcerpt={setExcerpt}
        content={content}
        setContent={setContent}
        categoryId={categoryId}
        setCategoryId={setCategoryId}
        categories={categories}
        tags={tags}
        setTags={setTags}
        status={status}
        setStatus={setStatus}
        availableLanguages={availableLanguages}
        setAvailableLanguages={setAvailableLanguages}
        previewImage={imagePreview || currentFeaturedImage}
        imageSlot={
          <>
            {/* Imagen actual */}
            {currentFeaturedImage && !imagePreview && (
              <>
                <BlogImageShown
                  src={currentFeaturedImage}
                  caption="Imagen actual"
                  onRemove={handleRemoveCurrentImage}
                  removeLabel="Quitar la imagen actual"
                />
                <p className="pn-hint" style={{ margin: 0 }}>
                  Puedes mantener esta imagen o quitarla para subir una nueva
                </p>
              </>
            )}

            {/* Nueva imagen o upload */}
            {!imagePreview && !currentFeaturedImage && <BlogImageDrop onChange={handleImageChange} />}

            {/* Preview de nueva imagen */}
            {imagePreview && (
              <BlogImageShown
                src={imagePreview}
                caption="Nueva imagen"
                onRemove={handleRemoveNewImage}
                removeLabel="Quitar la imagen nueva"
              />
            )}
          </>
        }
      />
    </div>
  );
}
