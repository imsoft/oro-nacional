"use client";

import { useState, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2, Save, Eye, ArrowUp, ArrowDown } from "lucide-react";
import { Pill } from "@/components/admin/panel/ui";
import { Field, Spinner } from "@/components/admin/panel/kit";
import { ProductImagesManager } from "./product-images-manager";
import { ProductVideoField } from "./product-video-field";
import { loadProductVideo, normalizeProductVideo, saveProductVideo } from "@/lib/media/product-video";
import {
  MultilingualInput,
  MultilingualForm,
  MultilingualCard,
  LanguageToggle,
  MultilingualPreview,
  useMultilingualForm
} from "./multilingual-form";
import type {
  ProductFormData,
  MultilingualFormData,
  Locale
} from "@/types/multilingual";
import { createProduct, updateProduct, getCategoriesForAdmin } from "@/lib/supabase/products-multilingual";
import { getProductById, deleteProductImages } from "@/lib/supabase/products";
import {
  getAllInternalCategories,
  getProductInternalCategoriesAndSubcategories,
  updateProductInternalCategoriesAndSubcategories,
  getInternalSubcategories,
} from "@/lib/supabase/internal-categories";
import type { InternalCategory, InternalSubcategory } from "@/lib/supabase/internal-categories";
import { calculateDynamicProductPrice } from "@/lib/supabase/pricing";
import { Calculator } from "lucide-react";
import { getStoreSettings } from "@/lib/supabase/settings";
import { toast } from "sonner";

interface ProductFormProps {
  productId?: string;
  initialData?: Partial<ProductFormData>;
  onSuccess?: () => void;
  onCancel?: () => void;
}

export function ProductForm({ productId, onSuccess, onCancel }: ProductFormProps) {
  const t = useTranslations("admin");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [categories, setCategories] = useState<any[]>([]);
  const [internalCategories, setInternalCategories] = useState<InternalCategory[]>([]);
  const [internalSubcategories, setInternalSubcategories] = useState<Map<string, InternalSubcategory[]>>(new Map());
  const [previewLocale, setPreviewLocale] = useState<Locale>("es");
  const [isLoading, setIsLoading] = useState(false);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [calculatingPriceForIndex, setCalculatingPriceForIndex] = useState<number | null>(null);
  const [productBasePrice, setProductBasePrice] = useState<number | null>(null);
  const [productBasePriceUSD, setProductBasePriceUSD] = useState<number | null>(null);
  const [productBaseGrams, setProductBaseGrams] = useState<number | null>(null);
  const [exchangeRate, setExchangeRate] = useState<number>(18.00); // Tasa de cambio por defecto (18 MXN = 1 USD)
  const [subcategoryBasePrice, setSubcategoryBasePrice] = useState<number | null>(null);
  const [loadingBasePrice, setLoadingBasePrice] = useState(false);
  // Imagen nueva (aún sin subir) elegida como principal; null = la principal es una imagen existente
  const [primaryNewImage, setPrimaryNewImage] = useState<File | null>(null);
  // Video opcional (migración 069): se guarda aparte del producto
  const [videoUrl, setVideoUrl] = useState("");
  const [videoInitial, setVideoInitial] = useState<string | null>(null);
  const [videoAvailable, setVideoAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadProductVideo(productId).then((res) => {
      if (cancelled) return;
      setVideoAvailable(res.available);
      setVideoUrl(res.url);
      setVideoInitial(res.url || null);
    });
    return () => {
      cancelled = true;
    };
  }, [productId]);
  // Solo recalcular precios automáticamente cuando el admin cambia gramos/piezas o la (sub)categoría interna.
  // Al abrir un producto existente se conservan los precios guardados.
  const shouldRecalculatePricesRef = useRef(false);

  const defaultData: ProductFormData = {
    name: { es: "", en: "" },
    description: { es: "", en: "" },
    material: { es: "", en: "" },
    category_id: "",
    internal_category_id: undefined,
    internal_subcategory_id: undefined,
    price: 0,
    stock: 0, // Ya no se usa, pero se mantiene para compatibilidad
    weight: undefined,
    is_active: true,
    available_languages: ['es'],
    specifications: [],
    sizes: [],
    images: [],
    existing_images: []
  };

  const {
    formData,
    updateField,
    validateForm,
  } = useMultilingualForm<ProductFormData>(defaultData);

  // Cargar categorías y tasa de cambio
  useEffect(() => {
    const loadCategories = async () => {
      try {
        const cats = await getCategoriesForAdmin();
        setCategories(cats);
      } catch (error) {
        console.error("Error loading categories:", error);
        toast.error("Error al cargar categorías", {
          description: "No se pudieron cargar las categorías de productos. Por favor recarga la página."
        });
      }
    };
    loadCategories();

    // Cargar tasa de cambio
    const loadExchangeRate = async () => {
      try {
        const settings = await getStoreSettings();
        if (settings?.exchange_rate) {
          setExchangeRate(settings.exchange_rate);
        }
      } catch (error) {
        console.error("Error loading exchange rate:", error);
        toast.warning("Error al cargar tasa de cambio", {
          description: "Se usará una tasa de cambio predeterminada. Los precios en USD podrían no ser exactos."
        });
      }
    };
    loadExchangeRate();
  }, []);

  // Cargar categorías internas y sus subcategorías
  useEffect(() => {
    const loadInternalCategories = async () => {
      try {
        const cats = await getAllInternalCategories();
        const activeCats = cats.filter(cat => cat.is_active);
        setInternalCategories(activeCats);

        // Cargar subcategorías para cada categoría
        const subcategoriesMap = new Map<string, InternalSubcategory[]>();
        for (const cat of activeCats) {
          try {
            const subs = await getInternalSubcategories(cat.id);
            subcategoriesMap.set(cat.id, subs.filter(sub => sub.is_active));
          } catch (error) {
            console.error(`Error loading subcategories for category ${cat.id}:`, error);
            toast.warning("Error al cargar subcategorías", {
              description: `No se pudieron cargar las subcategorías de ${cat.name}. Algunas opciones podrían no estar disponibles.`
            });
            subcategoriesMap.set(cat.id, []);
          }
        }
        setInternalSubcategories(subcategoriesMap);
      } catch (error) {
        console.error("Error loading internal categories:", error);
        toast.error("Error al cargar categorías internas", {
          description: "No se pudieron cargar las categorías internas para cálculo de precios. Por favor recarga la página."
        });
      }
    };
    loadInternalCategories();
  }, []);

  // Cargar producto existente para edición
  useEffect(() => {
    const loadProduct = async () => {
      // Validar que productId exista y no sea una cadena vacía
      if (!productId || productId.trim() === "") return;

      setIsLoading(true);
      try {
        const product = await getProductById(productId);
        if (!product) {
          console.error("Product not found");
          toast.error("Producto no encontrado", {
            description: "No se pudo encontrar el producto solicitado. Verifica el ID e intenta de nuevo."
          });
          setIsLoading(false);
          return;
        }

        // Cargar los datos del producto en el formulario
        updateField("name", { es: product.name_es || "", en: product.name_en || "" });
        updateField("description", { es: product.description_es || "", en: product.description_en || "" });
        updateField("material", { es: product.material_es || "", en: product.material_en || "" });
        updateField("category_id", product.category_id || "");
        updateField("price", 0); // Ya no se usa, pero se mantiene para compatibilidad
        updateField("is_active", product.is_active);
        // Conservar los idiomas disponibles guardados (no reiniciar a ['es'])
        if (Array.isArray(product.available_languages) && product.available_languages.length > 0) {
          updateField("available_languages", product.available_languages);
        }

        // Cargar base_price, base_price_usd y base_grams del producto
        setProductBasePrice(product.base_price ?? null);
        setProductBasePriceUSD(product.base_price_usd ?? null);
        setProductBaseGrams(product.base_grams ?? null);

        // Cargar categoría y subcategoría interna del producto (solo la primera)
        try {
          const { categories: productCategories, subcategories: productSubcategories } =
            await getProductInternalCategoriesAndSubcategories(productId);
          const internalCategoryId = productCategories.length > 0 ? productCategories[0].id : undefined;
          const internalSubcategoryId = productSubcategories.length > 0 ? productSubcategories[0].id : undefined;
          updateField("internal_category_id", internalCategoryId);
          updateField("internal_subcategory_id", internalSubcategoryId);
        } catch (error) {
          console.error("Error loading product internal categories:", error);
          toast.warning("Error al cargar categorías internas del producto", {
            description: "No se pudieron cargar las categorías internas. Puedes seleccionarlas manualmente."
          });
          updateField("internal_category_id", undefined);
          updateField("internal_subcategory_id", undefined);
        }

        // Cargar imágenes existentes
        if (product.images && Array.isArray(product.images)) {
          const sortedImages = [...product.images].sort(
            (a: { display_order?: number }, b: { display_order?: number }) => (a.display_order ?? 0) - (b.display_order ?? 0)
          );
          updateField("existing_images", sortedImages.map((img: {
            id: string;
            image_url: string;
            alt_text_es?: string;
            alt_text_en?: string;
            display_order: number;
            is_primary: boolean;
          }) => ({
            id: img.id,
            image_url: img.image_url,
            alt_text: { es: img.alt_text_es || "", en: img.alt_text_en || "" },
            display_order: img.display_order,
            is_primary: img.is_primary
          })));
        }

        // Cargar especificaciones (filtrar las que estén vacías)
        if (product.specifications && Array.isArray(product.specifications)) {
          const specs = product.specifications
            .map((spec: {
              spec_key_es?: string;
              spec_key_en?: string;
              spec_value_es?: string;
              spec_value_en?: string;
              display_order: number;
            }) => ({
              spec_key: { es: spec.spec_key_es || "", en: spec.spec_key_en || "" },
              spec_value: { es: spec.spec_value_es || "", en: spec.spec_value_en || "" },
              display_order: spec.display_order
            }))
            .filter(spec =>
              // Solo incluir especificaciones que tengan al menos un valor no vacío
              spec.spec_key.es.trim() !== "" ||
              spec.spec_key.en.trim() !== "" ||
              spec.spec_value.es.trim() !== "" ||
              spec.spec_value.en.trim() !== ""
            );
          updateField("specifications", specs);
        }

        // Cargar tallas/variantes
        if (product.sizes && Array.isArray(product.sizes)) {
          const sortedSizes = [...product.sizes].sort((a: { display_order?: number }, b: { display_order?: number }) => {
            const orderA = a.display_order ?? 999;
            const orderB = b.display_order ?? 999;
            return orderA - orderB;
          });
          updateField("sizes", sortedSizes.map((size: {
            size: string;
            price?: number;
            price_usd?: number | null;
            stock: number;
            weight?: number;
            display_order?: number;
          }, index: number) => ({
            size: size.size,
            price: size.price || product.price || 0,
            price_usd: size.price_usd ?? null, // Cargar precio USD si existe
            stock: size.stock,
            weight: size.weight,
            display_order: size.display_order ?? index
          })));
        }

      } catch (error) {
        console.error("Error loading product:", error);
        toast.error("Error al cargar el producto", {
          description: "No se pudo cargar la información del producto. Por favor recarga la página e intenta de nuevo."
        });
      } finally {
        setIsLoading(false);
      }
    };

    loadProduct();
  }, [productId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Calcular el precio base de la subcategoría seleccionada
  useEffect(() => {
    const calculateBasePrice = async () => {
      // Solo calcular si hay categoría y subcategoría interna seleccionadas
      if (!formData.internal_category_id || !formData.internal_subcategory_id) {
        setSubcategoryBasePrice(null);
        return;
      }

      // Obtener el nombre de la categoría interna
      const selectedCategory = internalCategories.find(cat => cat.id === formData.internal_category_id);
      if (!selectedCategory) {
        setSubcategoryBasePrice(null);
        return;
      }

      setLoadingBasePrice(true);

      try {
        // Calcular el precio base de la subcategoría (usando 1 gramo o 1 pieza como base)
        const basePrice = await calculateDynamicProductPrice({
          goldGrams: 1,
          subcategoryId: formData.internal_subcategory_id,
          categoryName: selectedCategory.name!,
        });

        setSubcategoryBasePrice(basePrice);
      } catch (error) {
        console.error("Error calculating base price:", error);
        setSubcategoryBasePrice(null);
      } finally {
        setLoadingBasePrice(false);
      }
    };

    calculateBasePrice();
  }, [formData.internal_category_id, formData.internal_subcategory_id, internalCategories]);

  // Calcular automáticamente los precios cuando cambien los gramos usando la fórmula completa
  useEffect(() => {
    // No recalcular al cargar un producto: solo cuando el admin cambió gramos/piezas o la subcategoría
    if (!shouldRecalculatePricesRef.current) {
      return;
    }

    // Solo calcular si hay categoría y subcategoría interna seleccionadas
    if (!formData.internal_category_id || !formData.internal_subcategory_id) {
      return;
    }

    // Obtener el nombre de la categoría interna
    const selectedCategory = internalCategories.find(cat => cat.id === formData.internal_category_id);
    if (!selectedCategory) {
      return;
    }

    shouldRecalculatePricesRef.current = false;

    // Calcular precio para cada talla que tenga gramos definidos usando la fórmula completa
    const calculatePrices = async () => {
      const newSizes = await Promise.all(
        formData.sizes.map(async (size) => {
          // Si la talla tiene gramos definidos, calcular precio usando la fórmula completa
          if (size.weight && size.weight > 0) {
            try {
              const calculatedPrice = await calculateDynamicProductPrice({
                goldGrams: size.weight,
                subcategoryId: formData.internal_subcategory_id!,
                categoryName: selectedCategory.name!,
              });

              if (calculatedPrice !== null) {
                const roundedPrice = Math.round(calculatedPrice * 100) / 100;
                return {
                  ...size,
                  price: roundedPrice,
                  // Mantener el precio USD sincronizado con el nuevo precio MXN
                  price_usd: exchangeRate > 0 ? Math.round((roundedPrice / exchangeRate) * 100) / 100 : null,
                };
              }
            } catch (error) {
              console.error("Error calculating price for size:", error);
            }
          }
          return size;
        })
      );

      // Actualizar solo si hay cambios
      const hasChanges = newSizes.some((newSize, index) => {
        const oldSize = formData.sizes[index];
        return oldSize && newSize.price !== oldSize.price;
      });

      if (hasChanges) {
        updateField("sizes", newSizes);
      }
    };

    // Solo calcular si hay tallas con gramos definidos
    const hasSizesWithWeight = formData.sizes.some(size => size.weight && size.weight > 0);
    if (hasSizesWithWeight) {
      calculatePrices();
    }
  }, [formData.internal_category_id, formData.internal_subcategory_id, formData.sizes.map(s => `${s.weight || ''}`).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDeleteImage = async (imageId: string, index: number) => {
    if (!window.confirm(t('productForm.confirmDeleteImage') || '¿Estás seguro de que deseas eliminar esta imagen?')) {
      return;
    }

    try {
      // Eliminar de la base de datos y storage
      await deleteProductImages([imageId]);

      // Actualizar el estado local
      const deletedImage = formData.existing_images?.[index];
      let newImages = formData.existing_images?.filter((_, i) => i !== index);
      // Si se eliminó la imagen principal, promover la siguiente (igual que en la base de datos)
      if (deletedImage?.is_primary && newImages && newImages.length > 0 && !primaryNewImage) {
        newImages = newImages.map((img, i) => ({ ...img, is_primary: i === 0 }));
      }
      updateField("existing_images", newImages);

      toast.success("Imagen eliminada exitosamente", {
        description: "La imagen ha sido eliminada correctamente del producto."
      });
    } catch (error) {
      console.error('Error deleting image:', error);
      if (error instanceof Error) {
        toast.error("Error al eliminar la imagen", {
          description: error.message || "No se pudo eliminar la imagen. Por favor intenta de nuevo."
        });
      } else {
        toast.error("Error al eliminar la imagen", {
          description: "Ocurrió un error inesperado al eliminar la imagen."
        });
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const videoCheck = normalizeProductVideo(videoUrl);
    if (videoAvailable && !videoCheck.ok) {
      toast.error("Revisa el video", { description: videoCheck.error });
      return;
    }
    setIsLoading(true);

    try {
      // Validar campos requeridos
      const requiredFields: (keyof ProductFormData)[] = ["name", "description", "material"];
      if (!validateForm(requiredFields)) {
        toast.error("Campos requeridos faltantes", {
          description: "Por favor completa todos los campos requeridos (Nombre, Descripción y Material) en español."
        });
        setIsLoading(false);
        return;
      }

      // Validar que al menos haya una talla con stock
      if (!formData.sizes || formData.sizes.length === 0) {
        toast.error("Sin tallas disponibles", {
          description: "Debes agregar al menos una talla con stock disponible para el producto."
        });
        setIsLoading(false);
        return;
      }

      // Validar que las tallas tengan datos válidos
      const invalidSizes = formData.sizes.filter(size => !size.size || size.stock < 0 || !size.price || size.price <= 0);
      if (invalidSizes.length > 0) {
        toast.error("Tallas con datos inválidos", {
          description: "Todas las tallas deben tener un nombre, stock válido (0 o mayor) y precio mayor a 0."
        });
        setIsLoading(false);
        return;
      }

      // Validar categoría
      if (!formData.category_id) {
        toast.warning("Categoría no seleccionada", {
          description: "Se recomienda seleccionar una categoría para el producto."
        });
      }

      // Preparar category_id: si está vacío o es undefined, usar string vacío (se convertirá a null en el backend)
      const categoryId = formData.category_id && formData.category_id.trim() !== "" ? formData.category_id : "";

      const productData = {
        name: formData.name,
        description: formData.description,
        material: formData.material,
        category_id: categoryId, // Siempre incluir category_id, incluso si está vacío
        price: 0, // Ya no se usa, pero se mantiene para compatibilidad
        stock: 0, // Ya no se usa, pero se mantiene para compatibilidad
        is_active: formData.is_active,
        available_languages: formData.available_languages,
        specifications: formData.specifications.map(spec => ({
          spec_key: spec.spec_key,
          spec_value: spec.spec_value,
          display_order: spec.display_order
        })),
        sizes: formData.sizes.map((size, index) => ({
          size: size.size,
          stock: size.stock,
          price: size.price,
          price_usd: size.price_usd ?? (size.price > 0 && exchangeRate > 0 ? Math.round((size.price / exchangeRate) * 100) / 100 : null), // Si no hay precio USD, calcularlo
          weight: size.weight || undefined,
          display_order: size.display_order ?? index
        })),
        base_price_usd: productBasePriceUSD ?? (productBasePrice && exchangeRate > 0 ? Math.round((productBasePrice / exchangeRate) * 100) / 100 : null),
        images: formData.images
      };

      // Log para depuración
      console.log("📦 Product data to save:", {
        category_id: productData.category_id,
        category_id_type: typeof productData.category_id,
        category_id_length: productData.category_id?.length,
        formData_category_id: formData.category_id,
        categoryId_processed: categoryId,
      });

      // Validar que productId sea un UUID válido si existe
      let savedProductId: string;
      if (productId && productId.trim() !== "") {
        try {
          // Persistir también imágenes nuevas, orden e imagen principal
          const newImages = formData.images || [];
          const primaryNewImageIndex = primaryNewImage ? newImages.indexOf(primaryNewImage) : -1;
          await updateProduct(productId, productData, {
            existingImages: (formData.existing_images || []).map((img) => ({
              id: img.id,
              is_primary: primaryNewImageIndex >= 0 ? false : img.is_primary,
            })),
            newImages,
            primaryNewImageIndex: primaryNewImageIndex >= 0 ? primaryNewImageIndex : null,
          });
          // Las imágenes nuevas ya se subieron; evitar subirlas de nuevo en otro guardado
          updateField("images", []);
          setPrimaryNewImage(null);
          savedProductId = productId;
          toast.success("Producto actualizado exitosamente", {
            description: `El producto "${formData.name.es}" ha sido actualizado correctamente.`
          });
        } catch (updateError) {
          console.error("Error updating product:", updateError);
          if (updateError instanceof Error) {
            toast.error("Error al actualizar el producto", {
              description: updateError.message || "No se pudo actualizar el producto. Por favor verifica los datos e intenta de nuevo."
            });
          } else {
            toast.error("Error al actualizar el producto", {
              description: "Ocurrió un error inesperado al actualizar el producto."
            });
          }
          setIsLoading(false);
          return;
        }
      } else {
        try {
          const newImages = formData.images || [];
          const primaryNewImageIndex = primaryNewImage ? newImages.indexOf(primaryNewImage) : -1;
          const newProduct = await createProduct(productData, {
            primaryImageIndex: primaryNewImageIndex >= 0 ? primaryNewImageIndex : 0,
          });
          savedProductId = newProduct.id;
          toast.success("Producto creado exitosamente", {
            description: `El producto "${formData.name.es}" ha sido creado correctamente.`
          });
          if (newProduct.imageErrors && newProduct.imageErrors.length > 0) {
            toast.warning("Algunas imágenes no se pudieron subir", {
              description: `El producto se creó, pero ${newProduct.imageErrors.length} imagen(es) fallaron. Edita el producto para subirlas de nuevo.`
            });
          }
        } catch (createError) {
          console.error("Error creating product:", createError);
          if (createError instanceof Error) {
            toast.error("Error al crear el producto", {
              description: createError.message || "No se pudo crear el producto. Por favor verifica los datos e intenta de nuevo."
            });
          } else {
            toast.error("Error al crear el producto", {
              description: "Ocurrió un error inesperado al crear el producto."
            });
          }
          setIsLoading(false);
          return;
        }
      }

      // Video del producto (aparte, para no depender de la migración 069)
      if (videoAvailable && videoCheck.ok && (videoCheck.url ?? null) !== (videoInitial ?? null)) {
        const videoError = await saveProductVideo(savedProductId, videoCheck.url);
        if (videoError) toast.warning("El video no se guardó", { description: videoError });
        else setVideoInitial(videoCheck.url);
      }

      // Guardar categoría y subcategoría interna (solo una de cada una)
      try {
        const internalCategoryIds = formData.internal_category_id ? [formData.internal_category_id] : [];
        const internalSubcategoryIds = formData.internal_subcategory_id ? [formData.internal_subcategory_id] : [];
        await updateProductInternalCategoriesAndSubcategories(
          savedProductId,
          internalCategoryIds,
          internalSubcategoryIds
        );
      } catch (categoryError) {
        console.error("Error updating internal categories:", categoryError);
        toast.warning("Categorías internas no guardadas", {
          description: "El producto se guardó correctamente, pero hubo un error al asignar las categorías internas."
        });
      }

      onSuccess?.();
    } catch (error) {
      console.error("Error saving product:", error);
      if (error instanceof Error) {
        toast.error("Error al guardar el producto", {
          description: error.message || "Ocurrió un error inesperado. Por favor intenta de nuevo."
        });
      } else {
        toast.error("Error al guardar el producto", {
          description: "Ocurrió un error inesperado al guardar el producto."
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const addSpecification = () => {
    const newSpec = {
      spec_key: { es: "", en: "" },
      spec_value: { es: "", en: "" },
      display_order: formData.specifications.length
    };
    updateField("specifications", [...formData.specifications, newSpec]);
  };

  const removeSpecification = (index: number) => {
    updateField("specifications", formData.specifications.filter((_, i) => i !== index));
  };

  const updateSpecification = (index: number, field: "spec_key" | "spec_value", value: MultilingualFormData) => {
    const newSpecs = [...formData.specifications];
    newSpecs[index] = { ...newSpecs[index], [field]: value };
    updateField("specifications", newSpecs);
  };

  const addSize = () => {
    const maxOrder = formData.sizes.length > 0
      ? Math.max(...formData.sizes.map(s => s.display_order ?? 0))
      : -1;
    const newSize = {
      size: "",
      stock: 0,
      price: 0, // Precio inicial en 0, se debe especificar por talla
      weight: undefined, // Gramos iniciales en undefined
      display_order: maxOrder + 1
    };
    updateField("sizes", [...formData.sizes, newSize]);
  };

  const removeSize = (index: number) => {
    const newSizes = formData.sizes.filter((_, i) => i !== index);
    // Reordenar display_order después de eliminar
    const reorderedSizes = newSizes.map((size, i) => ({
      ...size,
      display_order: i
    }));
    updateField("sizes", reorderedSizes);
  };

  const updateSize = (index: number, field: "size" | "stock" | "price" | "price_usd" | "weight", value: string | number | null | undefined) => {
    const newSizes = [...formData.sizes];
    const updatedSize = { ...newSizes[index], [field]: value };

    // Cambiar gramos/piezas sí debe recalcular el precio con la fórmula
    if (field === "weight") {
      shouldRecalculatePricesRef.current = true;
    }
    
    // Si se actualiza el precio MXN, recalcular siempre el precio USD para que no quede desactualizado
    if (field === "price" && typeof value === "number" && value > 0) {
      // Conversión: precio_mxn / tasa_mxn (ej: 180 MXN / 18 = 10 USD)
      updatedSize.price_usd = exchangeRate > 0 ? Math.round((value / exchangeRate) * 100) / 100 : null;
    }
    
    newSizes[index] = updatedSize;
    updateField("sizes", newSizes);
  };

  const calculatePriceForSize = async (index: number) => {
    // Validar que haya categoría y subcategoría interna seleccionadas
    if (!formData.internal_category_id || !formData.internal_subcategory_id) {
      alert("Por favor selecciona una categoría interna y subcategoría interna primero.");
      return;
    }

    const size = formData.sizes[index];
    
    // Obtener el nombre de la categoría interna
    const selectedCategory = internalCategories.find(cat => cat.id === formData.internal_category_id);
    if (!selectedCategory) {
      alert("No se encontró la categoría interna seleccionada.");
      return;
    }

    // Determinar el nombre del campo según la categoría
    const isBroquel = selectedCategory.name?.toLowerCase() === "broquel";
    const fieldName = isBroquel ? "piezas" : "gramos";
    
    // Validar que la talla tenga gramos/piezas definidos
    if (!size.weight || size.weight <= 0) {
      toast.warning("Datos incompletos", {
        description: `Por favor ingresa las ${fieldName} para esta talla primero.`
      });
      return;
    }

    setCalculatingPriceForIndex(index);

    try {
      // Siempre calcular usando la fórmula completa
      const calculatedPrice = await calculateDynamicProductPrice({
        goldGrams: size.weight,
        subcategoryId: formData.internal_subcategory_id,
        categoryName: selectedCategory.name,
      });

      if (calculatedPrice !== null) {
        // Actualizar precio MXN y SIEMPRE recalcular el precio USD basado en el nuevo precio MXN
        const newSizes = [...formData.sizes];
        const roundedPrice = Math.round(calculatedPrice * 100) / 100;
        // Calcular precio USD basado en el nuevo precio MXN calculado
        const calculatedPriceUSD = exchangeRate > 0 ? Math.round((roundedPrice / exchangeRate) * 100) / 100 : null;
        
        console.log('Calculando precio USD:', {
          precioMXN: calculatedPrice,
          exchangeRate,
          precioUSD: calculatedPriceUSD,
          sizeIndex: index
        });
        
        newSizes[index] = {
          ...newSizes[index],
          price: roundedPrice,
          price_usd: calculatedPriceUSD // Siempre actualizar el precio USD cuando se calcula desde la calculadora
        };
        updateField("sizes", newSizes);
        toast.success("Precio calculado", {
          description: `El precio ha sido calculado exitosamente: $${calculatedPrice.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN${calculatedPriceUSD ? ` ($${calculatedPriceUSD.toFixed(2)} USD)` : ' (USD no disponible - verifica tasa de cambio)'}`
        });
      } else {
        toast.error("Error en configuración", {
          description: "No se pudo calcular el precio. Por favor verifica la configuración de la subcategoría."
        });
      }
    } catch (error) {
      console.error("Error calculating price:", error);
      if (error instanceof Error) {
        toast.error("Error al calcular el precio", {
          description: error.message || "Ocurrió un error al calcular el precio. Por favor intenta de nuevo."
        });
      } else {
        toast.error("Error al calcular el precio", {
          description: "Ocurrió un error inesperado. Por favor intenta de nuevo."
        });
      }
    } finally {
      setCalculatingPriceForIndex(null);
    }
  };

  const moveSize = (index: number, direction: "up" | "down") => {
    if (direction === "up" && index === 0) return;
    if (direction === "down" && index === formData.sizes.length - 1) return;

    const newSizes = [...formData.sizes];
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    
    // Intercambiar posiciones
    [newSizes[index], newSizes[targetIndex]] = [newSizes[targetIndex], newSizes[index]];
    
    // Actualizar display_order
    newSizes.forEach((size, i) => {
      size.display_order = i;
    });
    
    updateField("sizes", newSizes);
  };

  // Categoría interna elegida: define si la cantidad son piezas (Broquel) o gramos
  const selectedInternalCategory = internalCategories.find(cat => cat.id === formData.internal_category_id);
  const isBroquelSelected = selectedInternalCategory?.name?.toLowerCase() === "broquel";

  if (isPreviewMode) {
    return (
      <div className="pn-stack">
        <div className="pn-bar">
          <h2 className="pn-h3" style={{ fontSize: 15, margin: 0 }}>{t('productForm.previewTitle')}</h2>
          <div className="pn-actions">
            <LanguageToggle
              currentLocale={previewLocale}
              onLocaleChange={setPreviewLocale}
            />
            <button type="button" className="btn btn-line btn-sm" onClick={() => setIsPreviewMode(false)}>
              Editar
            </button>
          </div>
        </div>

        <MultilingualPreview locale={previewLocale}>
          <div className="pn-stack">
            <div>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
                {formData.name[previewLocale] || t('productForm.noName')}
              </h3>
              <p className="pn-muted" style={{ margin: "2px 0 0" }}>
                {formData.material[previewLocale] || t('productForm.noMaterial')}
              </p>
            </div>

            <div>
              <h4 className="pn-h3">{t('productForm.description')}</h4>
              <p style={{ margin: 0, fontSize: 13.5, color: "#3A332B" }}>
                {formData.description[previewLocale] || t('productForm.noDescription')}
              </p>
            </div>

            {formData.specifications.length > 0 && (
              <div>
                <h4 className="pn-h3">{t('productForm.specifications')}</h4>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5 }}>
                  {formData.specifications.map((spec, index) => (
                    <li key={index}>
                      <strong>{spec.spec_key[previewLocale]}:</strong> {spec.spec_value[previewLocale]}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {formData.sizes.length > 0 && (
              <div>
                <h4 className="pn-h3">{t('productForm.availableSizes')}</h4>
                <div className="pn-chips">
                  {formData.sizes.map((size, index) => (
                    <Pill key={index} tone="info">
                      {size.size} ({size.stock} {t('productForm.available')})
                    </Pill>
                  ))}
                </div>
              </div>
            )}
          </div>
        </MultilingualPreview>
      </div>
    );
  }

  return (
    <div className="pn-stack">
      <div className="pn-bar" style={{ justifyContent: "flex-end" }}>
        <LanguageToggle
          currentLocale={previewLocale}
          onLocaleChange={setPreviewLocale}
        />
        <button
          type="button"
          className="btn btn-line btn-sm"
          onClick={() => setIsPreviewMode(true)}
          disabled={!formData.name.es || !formData.name.en}
        >
          <Eye className="h-4 w-4" aria-hidden="true" />
          {t('productForm.preview')}
        </button>
      </div>

      <MultilingualForm onSubmit={handleSubmit}>
        <MultilingualCard title={t('productForm.basicInfo')}>
          <div className="pn-stack">
            <MultilingualInput
              label={t('productForm.productName')}
              value={formData.name}
              onChange={(value) => updateField("name", value)}
              placeholder={{ es: "Ej: Anillo de Compromiso", en: "Ex: Engagement Ring" }}
              required
            />

            <MultilingualInput
              label={t('productForm.description')}
              value={formData.description}
              onChange={(value) => updateField("description", value)}
              placeholder={{
                es: "Descripción detallada del producto...",
                en: "Detailed product description..."
              }}
              type="textarea"
              required
            />

            <MultilingualInput
              label={t('productForm.material')}
              value={formData.material}
              onChange={(value) => updateField("material", value)}
              placeholder={{ es: "Ej: Oro 18k", en: "Ex: 18k Gold" }}
              required
            />
          </div>
        </MultilingualCard>

        <MultilingualCard title={t('productForm.productDetails')}>
          <div className="pn-form">
            <Field label={t('productForm.category')} htmlFor="category">
              <select
                id="category"
                className="in"
                value={formData.category_id}
                onChange={(e) => {
                  updateField("category_id", e.target.value);
                }}
              >
                <option value="" disabled>
                  {t('productForm.selectCategory')}
                </option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name.es} / {category.name.en}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Idioma" htmlFor="available_languages">
              <select
                id="available_languages"
                className="in"
                value={formData.available_languages?.[0] || 'es'}
                onChange={(e) => {
                  const value = e.target.value;
                  const languages = value === 'es' ? ['es'] : ['en'];
                  updateField("available_languages", languages);
                }}
              >
                <option value="es">Español</option>
                <option value="en">Inglés</option>
              </select>
            </Field>
          </div>

          {/* Categorías Internas y Subcategorías */}
          <fieldset className="pn-fieldset">
            <legend className="lbl">{t('productForm.internalCategories') || 'Categorías Internas'}</legend>
            <p className="pn-hint" style={{ marginTop: 0, marginBottom: 8 }}>
              {t('productForm.internalCategoriesDescription') || 'Selecciona una categoría interna y una subcategoría para este producto (solo uso administrativo)'}
            </p>
            <div className="pn-radiogrid">
              {internalCategories.map((category) => {
                const subcategories = internalSubcategories.get(category.id) || [];
                const hasSubcategories = subcategories.length > 0;
                const isCategorySelected = formData.internal_category_id === category.id;

                return (
                  <div key={category.id} className={`pn-radiobox${isCategorySelected ? " on" : ""}`}>
                    {/* Categoría Principal */}
                    <label className="pn-check" htmlFor={`internal-category-${category.id}`}>
                      <input
                        type="radio"
                        name="internal-category"
                        id={`internal-category-${category.id}`}
                        value={category.id}
                        checked={isCategorySelected}
                        onChange={(e) => {
                          const value = e.target.value;
                          shouldRecalculatePricesRef.current = true;
                          updateField("internal_category_id", value || undefined);
                          // Si se cambia la categoría, limpiar la subcategoría seleccionada
                          updateField("internal_subcategory_id", undefined);
                        }}
                      />
                      {category.color && (
                        <span className="pn-swatch" style={{ backgroundColor: category.color }} aria-hidden="true" />
                      )}
                      {category.name}
                    </label>

                    {/* Subcategorías */}
                    {hasSubcategories && isCategorySelected && (
                      <div className="pn-subradios" role="radiogroup" aria-label={`Subcategorías de ${category.name}`}>
                        {subcategories.map((subcategory) => (
                          <label key={subcategory.id} className="pn-check" htmlFor={`internal-subcategory-${subcategory.id}`} style={{ fontWeight: 500 }}>
                            <input
                              type="radio"
                              name="internal-subcategory"
                              id={`internal-subcategory-${subcategory.id}`}
                              value={subcategory.id}
                              checked={formData.internal_subcategory_id === subcategory.id}
                              onChange={(e) => {
                                const value = e.target.value;
                                shouldRecalculatePricesRef.current = true;
                                updateField("internal_subcategory_id", value || undefined);
                              }}
                            />
                            {subcategory.color && (
                              <span className="pn-swatch sm" style={{ backgroundColor: subcategory.color }} aria-hidden="true" />
                            )}
                            <span>
                              {subcategory.special_code ? (
                                <>
                                  <strong>{subcategory.special_code}</strong>
                                  <span className="pn-muted"> - {subcategory.name}</span>
                                </>
                              ) : (
                                subcategory.name
                              )}
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {internalCategories.length === 0 && (
              <p className="pn-note">
                {t('productForm.noInternalCategories') || 'No hay categorías internas disponibles'}
              </p>
            )}
          </fieldset>

          <label className="pn-check" htmlFor="is_active" style={{ marginTop: 10 }}>
            <input
              type="checkbox"
              id="is_active"
              checked={formData.is_active}
              onChange={(e) => {
                updateField("is_active", e.target.checked === true);
              }}
            />
            {t('productForm.activeProduct')}
          </label>
        </MultilingualCard>

        <MultilingualCard title={t('productForm.images')}>
          <ProductImagesManager
            existingImages={formData.existing_images || []}
            newImages={formData.images || []}
            onExistingImagesChange={(images) => updateField("existing_images", images)}
            onNewImagesChange={(images) => updateField("images", images)}
            onDeleteImage={handleDeleteImage}
            primaryNewImage={primaryNewImage}
            onPrimaryNewImageChange={setPrimaryNewImage}
            productName={formData.name[previewLocale] || 'Product'}
          />
        </MultilingualCard>

        <MultilingualCard title="Video">
          <ProductVideoField value={videoUrl} onChange={setVideoUrl} available={videoAvailable} />
        </MultilingualCard>

        <MultilingualCard title={t('productForm.specifications')}>
          <div className="pn-stack">
            {formData.specifications.map((spec, index) => (
              <div key={index} className="pn-box pn-stack">
                <div className="pn-bar">
                  <h4 className="pn-h3" style={{ margin: 0 }}>{t('productForm.specification')} {index + 1}</h4>
                  <button
                    type="button"
                    className="btn btn-red btn-icon"
                    onClick={() => removeSpecification(index)}
                    aria-label={`Quitar ${t('productForm.specification').toLowerCase()} ${index + 1}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <MultilingualInput
                  label={t('productForm.specName')}
                  value={spec.spec_key}
                  onChange={(value) => updateSpecification(index, "spec_key", value)}
                  placeholder={{ es: "Ej: Quilates", en: "Ex: Carats" }}
                />

                <MultilingualInput
                  label={t('productForm.specValue')}
                  value={spec.spec_value}
                  onChange={(value) => updateSpecification(index, "spec_value", value)}
                  placeholder={{ es: "Ej: 0.5ct", en: "Ex: 0.5ct" }}
                />
              </div>
            ))}

            <button type="button" className="btn btn-line" onClick={addSpecification} style={{ width: "100%" }}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('productForm.addSpecification')}
            </button>
          </div>
        </MultilingualCard>

        <MultilingualCard title={t('productForm.availableSizesTitle')}>
          {/* Mostrar precio base de la subcategoría */}
          {formData.internal_subcategory_id && subcategoryBasePrice !== null && (
            <div className="pn-box gold" style={{ marginBottom: 12 }}>
              <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600 }}>
                {loadingBasePrice ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Spinner />
                    Calculando precio base...
                  </span>
                ) : (
                  <>
                    Precio base:{' '}
                    <strong style={{ fontSize: 16, color: "#1B1515" }}>
                      {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(subcategoryBasePrice)}
                    </strong>
                  </>
                )}
              </p>
              <p className="pn-hint">
                {isBroquelSelected
                  ? "Los precios de las tallas se calcularán proporcionalmente según las piezas"
                  : "Los precios de las tallas se calcularán proporcionalmente según sus gramos"}
              </p>
            </div>
          )}
          <div className="pn-stack">
            {formData.sizes.map((size, index) => {
              const qtyLabel = isBroquelSelected ? "Piezas" : t('productForm.grams');
              const qtyPlaceholder = isBroquelSelected ? "1.0" : "0.000";
              const qtyStep = isBroquelSelected ? "0.01" : "0.001";
              return (
                <div key={index} className="pn-sizerow">
                  {/* Botones de reordenamiento */}
                  <div className="pn-sizemove">
                    <button
                      type="button"
                      className="btn btn-line btn-icon"
                      onClick={() => moveSize(index, "up")}
                      disabled={index === 0}
                      title="Mover arriba"
                      aria-label={`Mover talla ${index + 1} arriba`}
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-line btn-icon"
                      onClick={() => moveSize(index, "down")}
                      disabled={index === formData.sizes.length - 1}
                      title="Mover abajo"
                      aria-label={`Mover talla ${index + 1} abajo`}
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <Field label={t('productForm.size')} htmlFor={`size-${index}`}>
                    <input
                      id={`size-${index}`}
                      className="in"
                      value={size.size}
                      onChange={(e) => updateSize(index, "size", e.target.value)}
                      placeholder="Ej: 5, 6, 7, 8"
                    />
                  </Field>
                  <Field label="Precio (MXN)" htmlFor={`price-${index}`}>
                    <span style={{ display: "flex", gap: 6 }}>
                      <input
                        id={`price-${index}`}
                        className="in num"
                        type="number"
                        value={size.price}
                        onChange={(e) => updateSize(index, "price", parseFloat(e.target.value) || 0)}
                        placeholder="0.00"
                        step="0.01"
                        disabled
                      />
                      <button
                        type="button"
                        className="btn btn-line btn-icon"
                        style={{ minHeight: 36, width: 36, minWidth: 36 }}
                        onClick={() => calculatePriceForSize(index)}
                        disabled={calculatingPriceForIndex === index || !formData.internal_category_id || !formData.internal_subcategory_id || !size.weight}
                        title="Calcular precio usando la calculadora"
                        aria-label={`Calcular precio de la talla ${index + 1}`}
                      >
                        {calculatingPriceForIndex === index ? (
                          <Spinner />
                        ) : (
                          <Calculator className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </span>
                  </Field>
                  <Field
                    label={
                      <>
                        Precio (USD) <span className="pn-muted" style={{ fontWeight: 500 }}>(auto)</span>
                      </>
                    }
                    htmlFor={`price-usd-${index}`}
                  >
                    <input
                      id={`price-usd-${index}`}
                      className="in num"
                      type="number"
                      value={size.price_usd ?? (size.price > 0 && exchangeRate > 0 ? Math.round((size.price / exchangeRate) * 100) / 100 : '')}
                      onChange={(e) => {
                        const value = e.target.value === '' ? null : parseFloat(e.target.value);
                        updateSize(index, "price_usd", value);
                      }}
                      placeholder="0.00"
                      step="0.01"
                      disabled
                      title="Se calcula automáticamente desde MXN."
                    />
                  </Field>
                  <Field label={qtyLabel} htmlFor={`grams-${index}`}>
                    <input
                      id={`grams-${index}`}
                      className="in num"
                      type="number"
                      step={qtyStep}
                      min="0"
                      value={size.weight !== undefined ? size.weight : ""}
                      onChange={(e) => {
                        const value = e.target.value;
                        if (value === "" || value === null) {
                          updateSize(index, "weight", undefined);
                        } else {
                          const parsed = parseFloat(value);
                          updateSize(index, "weight", isNaN(parsed) ? undefined : parsed);
                        }
                      }}
                      placeholder={qtyPlaceholder}
                    />
                  </Field>
                  <Field label={t('productForm.stock')} htmlFor={`stock-${index}`}>
                    <input
                      id={`stock-${index}`}
                      className="in num"
                      type="number"
                      value={size.stock}
                      onChange={(e) => updateSize(index, "stock", parseInt(e.target.value) || 0)}
                      placeholder="0"
                    />
                  </Field>
                  <button
                    type="button"
                    className="btn btn-red btn-icon pn-sizedel"
                    style={{ minHeight: 36, width: 36, minWidth: 36 }}
                    onClick={() => removeSize(index)}
                    title="Eliminar talla"
                    aria-label={`Eliminar talla ${index + 1}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              );
            })}

            <button type="button" className="btn btn-line" onClick={addSize} style={{ width: "100%" }}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('productForm.addSize')}
            </button>
          </div>
        </MultilingualCard>

        <div className="pn-formfoot">
          {onCancel && (
            <button type="button" className="btn btn-line" onClick={onCancel}>
              {t('productForm.cancel')}
            </button>
          )}
          <button type="submit" className="btn btn-pri" disabled={isLoading}>
            {isLoading ? <Spinner /> : <Save className="h-4 w-4" aria-hidden="true" />}
            {isLoading ? t('products.saving') : t('products.saveProduct')}
          </button>
        </div>
      </MultilingualForm>
    </div>
  );
}
