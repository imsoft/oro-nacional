"use client";

import { useState, useEffect } from "react";
import { useRouter } from "@/i18n/routing";
import { ArrowLeft } from "lucide-react";
import { PanelHead } from "@/components/admin/panel/kit";
import { BlogImageDrop, BlogImageShown, BlogPostEditor } from "@/components/admin/blog-post-editor";
import { Link } from "@/i18n/routing";
import { createBlogPost, getBlogCategories } from "@/lib/supabase/blog";
import { useAuthStore } from "@/stores/auth-store";
import type { BlogCategory } from "@/types/blog";
import { toast } from "sonner";

export default function NewPostPage() {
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
  const [featuredImage, setFeaturedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  // Data state
  const [categories, setCategories] = useState<BlogCategory[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Cargar categorías
  useEffect(() => {
    const loadCategories = async () => {
      try {
        const data = await getBlogCategories();
        setCategories(data);
      } catch (error) {
        console.error("Error loading categories:", error);
        toast.error("Error al cargar categorías", {
          description: "No se pudieron cargar las categorías del blog. Por favor recarga la página."
        });
      }
    };

    loadCategories();
  }, []);

  // Manejar cambio de imagen
  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setFeaturedImage(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  // Eliminar imagen
  const handleRemoveImage = () => {
    setFeaturedImage(null);
    setImagePreview(null);
  };

  // Enviar formulario
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!user) {
      toast.error("Sesión requerida", {
        description: "Debes iniciar sesión para crear un post del blog."
      });
      return;
    }

    if (!title.trim()) {
      toast.error("Título requerido", {
        description: "Debes proporcionar un título para el post."
      });
      return;
    }

    if (!content.trim()) {
      toast.error("Contenido requerido", {
        description: "Debes proporcionar contenido para el post."
      });
      return;
    }

    setIsLoading(true);

    try {
      const postData = {
        title: title.trim(),
        excerpt: excerpt.trim() || undefined,
        content: content.trim(),
        featured_image: featuredImage || undefined,
        category_id: categoryId || undefined,
        status,
        tags: tags
          .split(",")
          .map((t) => t.trim())
          .filter((t) => t.length > 0),
        available_languages: availableLanguages,
      };

      const result = await createBlogPost(postData, user.id);

      if (result) {
        toast.success("Post creado exitosamente", {
          description: `El post "${title}" ha sido creado correctamente.`
        });
        router.push("/admin/blog");
      } else {
        toast.error("Error al crear el post", {
          description: "No se pudo crear el post. Por favor intenta de nuevo."
        });
      }
    } catch (error) {
      console.error("Error creating post:", error);
      if (error instanceof Error) {
        toast.error("Error al crear el post", {
          description: error.message || "Ocurrió un error inesperado al crear el post."
        });
      } else {
        toast.error("Error al crear el post", {
          description: "Ocurrió un error inesperado al crear el post."
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="c-contenido pn-stack">
      <PanelHead
        back={
          <Link href="/admin/blog">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Volver al blog
          </Link>
        }
        title="Nuevo artículo"
        sub="Crea una nueva publicación para tu blog"
      />

      <BlogPostEditor
        onSubmit={handleSubmit}
        onCancel={() => router.push("/admin/blog")}
        busy={isLoading}
        submitLabel="Crear post"
        busyLabel="Creando..."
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
        previewImage={imagePreview}
        imageSlot={
          !imagePreview ? (
            <BlogImageDrop onChange={handleImageChange} />
          ) : (
            <BlogImageShown src={imagePreview} onRemove={handleRemoveImage} removeLabel="Quitar imagen" />
          )
        }
      />
    </div>
  );
}
