import { supabase } from "./client";
import type { Product, ProductDetail, ProductListItem, FeaturedCategory } from "@/types/product";
import { getStoreSettings } from "./settings";

/**
 * Get all active products with their categories and primary images
 * For catalog and general listing
 */
export async function getProducts(locale: 'es' | 'en' = 'es') {
  const { data, error } = await supabase
    .from("products")
    .select(
      `
      id,
      name_es,
      name_en,
      slug_es,
      slug_en,
      description_es,
      description_en,
      price,
      stock,
      material_es,
      material_en,
      is_active,
      category:product_categories(id, name_es, name_en, slug_es, slug_en),
      images:product_images(id, image_url, is_primary),
      sizes:product_sizes(id, size, price, price_usd, stock, weight, display_order)
    `
    )
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching products:", error);
    return [];
  }

  // Transform data to use locale-specific fields
  const products = (data as unknown[]).map((product: unknown) => {
    const p = product as {
      id: string;
      name_es: string;
      name_en: string;
      slug_es: string;
      slug_en: string;
      description_es: string;
      description_en: string;
      price: number;
      stock: number;
      material_es: string;
      material_en: string;
      is_active: boolean;
      category?: { id: string; name_es: string; name_en: string; slug_es: string; slug_en: string };
      images?: Array<{ id: string; image_url: string; is_primary: boolean }>;
      sizes?: Array<{ id: string; size: string; price?: number; price_usd?: number | null; stock: number; weight?: number; display_order?: number }>;
    };
    
    // Obtener precio de la primera talla disponible, o usar el precio obsoleto como fallback
    const firstSize = p.sizes && p.sizes.length > 0 
      ? p.sizes.sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))[0]
      : null;
    const productPrice = firstSize?.price ?? p.price ?? 0;
    
    // Determinar slug - si no hay slug en el idioma actual, usar el del otro idioma
    const slug = locale === 'es' 
      ? (p.slug_es || p.slug_en || '') 
      : (p.slug_en || p.slug_es || '');
    
    return {
      id: p.id,
      name: locale === 'es' ? (p.name_es || p.name_en) : (p.name_en || p.name_es),
      slug: slug,
      description: locale === 'es' ? (p.description_es || p.description_en) : (p.description_en || p.description_es),
      price: productPrice, // Usar precio de la primera talla
      stock: p.stock,
      material: locale === 'es' ? (p.material_es || p.material_en) : (p.material_en || p.material_es),
      is_active: p.is_active,
      category: p.category ? {
        id: p.category.id,
        name: locale === 'es' ? (p.category.name_es || p.category.name_en) : (p.category.name_en || p.category.name_es),
        slug: locale === 'es' ? (p.category.slug_es || p.category.slug_en) : (p.category.slug_en || p.category.slug_es),
      } : null,
      images: p.images || [],
      sizes: p.sizes?.map(size => ({
        id: size.id,
        product_id: p.id,
        size: size.size,
        stock: size.stock,
        price: size.price ?? 0,
        price_usd: size.price_usd ?? null,
        weight: size.weight,
        display_order: size.display_order ?? 0,
        created_at: '', // Not needed for display
      })) || [],
    } as Product;
  });

  // Filtrar productos que no tienen slug válido (no se pueden mostrar sin slug)
  const validProducts = products.filter(p => p.slug && p.slug.trim() !== '');

  // Log warning si hay productos sin slug (solo en desarrollo)
  if (process.env.NODE_ENV === 'development' && validProducts.length < products.length) {
    const productsWithoutSlug = products.filter(p => !p.slug || p.slug.trim() === '');
    console.warn(`[getProducts] ${products.length - validProducts.length} producto(s) activo(s) sin slug válido:`, 
      productsWithoutSlug.map(p => ({ id: p.id, name: p.name }))
    );
  }

  return validProducts;
}

/**
 * Get all products (including inactive) for admin
 */
export async function getAllProducts() {
  const { data, error } = await supabase
    .from("products")
    .select(
      `
      id,
      name_es,
      name_en,
      slug_es,
      slug_en,
      price,
      base_price,
      stock,
      material_es,
      material_en,
      is_active,
      created_at,
      category:product_categories(id, name_es, name_en),
      images:product_images(image_url, is_primary),
      sizes:product_sizes(id, size, stock, price, price_usd, weight, display_order)
    `
    )
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching all products:", error);
    return [];
  }

  // Transform data for admin list view
  const products: ProductListItem[] = (data as unknown[]).map((product: unknown) => {
    const p = product as {
      id: string;
      name_es: string;
      name_en: string;
      slug_es: string;
      slug_en: string;
      price: number;
      base_price?: number | null;
      stock: number;
      material_es: string;
      material_en: string;
      is_active: boolean;
      category?: { name_es: string; name_en: string };
      images?: Array<{ is_primary: boolean; image_url: string }>;
      sizes?: Array<{ id: string; size: string; stock: number; price?: number; price_usd?: number; weight?: number; display_order?: number }>;
    };
    return {
      id: p.id,
      name: p.name_es || p.name_en || 'Sin nombre', // Preferir español, fallback a inglés
      slug: p.slug_es || p.slug_en || '',
      price: p.price,
      base_price: p.base_price ?? undefined,
      stock: p.stock,
      material: p.material_es || p.material_en || 'Sin material',
      is_active: p.is_active,
      category_name: p.category?.name_es || p.category?.name_en,
      primary_image: p.images?.find((img) => img.is_primary)?.image_url,
      sizes: p.sizes?.map(size => ({
        id: size.id,
        product_id: p.id,
        size: size.size,
        stock: size.stock,
        price: size.price,
        price_usd: size.price_usd ?? null,
        weight: size.weight,
        display_order: size.display_order,
        created_at: '', // Not needed for display
      })),
    };
  });

  return products;
}

/**
 * Get products by category name (for pricing calculators)
 * @param categoryName - Name of the category to filter by (in Spanish)
 */
export async function getProductsByCategoryName(categoryName: string) {
  const { data, error } = await supabase
    .from("products")
    .select(
      `
      id,
      name_es,
      name_en,
      slug_es,
      slug_en,
      price,
      stock,
      material_es,
      material_en,
      is_active,
      created_at,
      category:product_categories!inner(id, name_es, name_en),
      images:product_images(image_url, is_primary)
    `
    )
    .ilike("category.name_es", `${categoryName}%`)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching products by category:", error);
    return [];
  }

  // Transform data for admin list view
  const products: ProductListItem[] = (data as unknown[]).map((product: unknown) => {
    const p = product as {
      id: string;
      name_es: string;
      name_en: string;
      slug_es: string;
      slug_en: string;
      price: number;
      stock: number;
      material_es: string;
      material_en: string;
      is_active: boolean;
      category?: { id: string; name_es: string; name_en: string };
      images?: Array<{ is_primary: boolean; image_url: string }>;
    };
    return {
      id: p.id,
      name: p.name_es || p.name_en || 'Sin nombre',
      slug: p.slug_es || p.slug_en || '',
      price: p.price,
      stock: p.stock,
      material: p.material_es || p.material_en || 'Sin material',
      is_active: p.is_active,
      category_name: p.category?.name_es || p.category?.name_en,
      primary_image: p.images?.find((img) => img.is_primary)?.image_url,
    };
  });

  return products;
}

/**
 * Get products excluding a specific category (for pricing calculators)
 * @param categoryName - Name of the category to exclude (in Spanish)
 */
export async function getProductsExcludingCategory(categoryName: string) {
  const { data, error } = await supabase
    .from("products")
    .select(
      `
      id,
      name_es,
      name_en,
      slug_es,
      slug_en,
      price,
      stock,
      material_es,
      material_en,
      is_active,
      created_at,
      category:product_categories!inner(id, name_es, name_en),
      images:product_images(image_url, is_primary)
    `
    )
    .not("category.name_es", "ilike", `${categoryName}%`)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching products excluding category:", error);
    return [];
  }

  // Transform data for admin list view
  const products: ProductListItem[] = (data as unknown[]).map((product: unknown) => {
    const p = product as {
      id: string;
      name_es: string;
      name_en: string;
      slug_es: string;
      slug_en: string;
      price: number;
      stock: number;
      material_es: string;
      material_en: string;
      is_active: boolean;
      category?: { id: string; name_es: string; name_en: string };
      images?: Array<{ is_primary: boolean; image_url: string }>;
    };
    return {
      id: p.id,
      name: p.name_es || p.name_en || 'Sin nombre',
      slug: p.slug_es || p.slug_en || '',
      price: p.price,
      stock: p.stock,
      material: p.material_es || p.material_en || 'Sin material',
      is_active: p.is_active,
      category_name: p.category?.name_es || p.category?.name_en,
      primary_image: p.images?.find((img) => img.is_primary)?.image_url,
    };
  });

  return products;
}

/**
 * Get a single product by slug with all related data
 * For product detail page
 */
export async function getProductBySlug(slug: string, locale: 'es' | 'en' = 'es') {
  // Try to find product by slug in either language
  const slugField = locale === 'es' ? 'slug_es' : 'slug_en';
  const alternateSlugField = locale === 'es' ? 'slug_en' : 'slug_es';

  const selectQuery = `
    id,
    name_es,
    name_en,
    slug_es,
    slug_en,
    description_es,
    description_en,
    price,
    stock,
    material_es,
    material_en,
    weight,
    base_price,
    base_price_usd,
    base_grams,
    has_engraving,
    is_active,
    created_at,
    updated_at,
    category:product_categories(id, name_es, name_en, slug_es, slug_en, description_es, description_en),
    images:product_images(id, image_url, alt_text, display_order, is_primary, created_at),
    specifications:product_specifications(id, spec_key_es, spec_key_en, spec_value_es, spec_value_en, display_order),
    sizes:product_sizes(id, size, stock, price, price_usd, weight, display_order)
  `;

  let { data, error } = await supabase
    .from("products")
    .select(selectQuery)
    .eq(slugField, slug)
    .eq("is_active", true)
    .maybeSingle();

  // If not found, try alternate language slug
  if (!data && (!error || error.code === 'PGRST116')) {
    const result = await supabase
      .from("products")
      .select(selectQuery)
      .eq(alternateSlugField, slug)
      .eq("is_active", true)
      .maybeSingle();

    data = result.data;
    error = result.error;
  }

  // If still not found and slug looks like a UUID, try searching by ID as fallback
  if (!data && (!error || error.code === 'PGRST116')) {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (uuidRegex.test(slug)) {
      const result = await supabase
        .from("products")
        .select(selectQuery)
        .eq("id", slug)
        .eq("is_active", true)
        .maybeSingle();

      data = result.data;
      error = result.error;
    }
  }

  if (error && error.code !== 'PGRST116') {
    console.error("Error fetching product by slug:", error);
    return null;
  }

  if (!data) {
    return null;
  }

  // Transform to use locale-specific fields
  const p = data as unknown as {
    id: string;
    name_es: string;
    name_en: string;
    slug_es: string;
    slug_en: string;
    description_es: string;
    description_en: string;
    price: number;
    stock: number;
    material_es: string;
    material_en: string;
    weight?: number;
    base_price?: number;
    base_price_usd?: number | null;
    base_grams?: number;
    has_engraving?: boolean;
    is_active: boolean;
    created_at: string;
    updated_at: string;
    category?: { id: string; name_es: string; name_en: string; slug_es: string; slug_en: string; description_es: string; description_en: string } | null;
    images?: Array<{ id: string; image_url: string; alt_text?: { es: string; en: string } | null; display_order: number; is_primary: boolean; created_at: string }>;
    specifications?: Array<{ id: string; spec_key_es: string; spec_key_en: string; spec_value_es: string; spec_value_en: string; display_order: number }>;
    sizes?: Array<{ id: string; size: string; stock: number; price?: number; price_usd?: number | null; weight?: number; display_order?: number }>;
  };

  const product: ProductDetail = {
    id: p.id,
    name: locale === 'es' ? (p.name_es || p.name_en) : (p.name_en || p.name_es),
    slug: locale === 'es' ? (p.slug_es || p.slug_en) : (p.slug_en || p.slug_es),
    description: locale === 'es' ? (p.description_es || p.description_en) : (p.description_en || p.description_es),
    price: p.price,
    stock: p.stock,
    material: locale === 'es' ? (p.material_es || p.material_en) : (p.material_en || p.material_es),
    weight: p.weight,
    base_price: p.base_price ?? undefined,
    base_price_usd: p.base_price_usd ?? undefined,
    base_grams: p.base_grams ?? undefined,
    is_active: p.is_active,
    created_at: p.created_at,
    updated_at: p.updated_at,
    category: p.category ? {
      id: p.category.id,
      name: locale === 'es' ? (p.category.name_es || p.category.name_en) : (p.category.name_en || p.category.name_es),
      slug: locale === 'es' ? (p.category.slug_es || p.category.slug_en) : (p.category.slug_en || p.category.slug_es),
      description: locale === 'es' ? (p.category.description_es || p.category.description_en) : (p.category.description_en || p.category.description_es),
      created_at: '',
      updated_at: '',
    } : null,
    images: (p.images || []).map(img => ({
      id: img.id,
      product_id: p.id,
      image_url: img.image_url,
      alt_text: img.alt_text ? (locale === 'es' ? (img.alt_text.es || img.alt_text.en) : (img.alt_text.en || img.alt_text.es)) : '',
      display_order: img.display_order,
      is_primary: img.is_primary,
      created_at: img.created_at,
    })),
    specifications: (p.specifications || []).map(spec => ({
      id: spec.id,
      product_id: p.id,
      spec_key: locale === 'es' ? (spec.spec_key_es || spec.spec_key_en) : (spec.spec_key_en || spec.spec_key_es),
      spec_value: locale === 'es' ? (spec.spec_value_es || spec.spec_value_en) : (spec.spec_value_en || spec.spec_value_es),
      display_order: spec.display_order,
      created_at: '',
    })),
    sizes: (p.sizes || [])
      .sort((a, b) => {
        const orderA = a.display_order ?? 999;
        const orderB = b.display_order ?? 999;
        return orderA - orderB;
      })
      .map(size => ({
        id: size.id,
        product_id: p.id,
        size: size.size,
        stock: size.stock,
        price: size.price,
        price_usd: size.price_usd ?? undefined,
        weight: size.weight,
        display_order: size.display_order ?? 0,
        created_at: '',
      })),
  };

  return product;
}

/**
 * Get a single product by ID (for admin) - with multilingual fields
 */
export async function getProductById(id: string) {
  const { data, error } = await supabase
    .from("products")
    .select(
      `
      id,
      name_es,
      name_en,
      slug_es,
      slug_en,
      description_es,
      description_en,
      price,
      stock,
      material_es,
      material_en,
      weight,
      has_engraving,
      is_active,
      available_languages,
      category_id,
      base_price,
      base_price_usd,
      base_grams,
      created_at,
      updated_at,
      category:product_categories(id, name_es, name_en, slug_es, slug_en),
      images:product_images(id, image_url, alt_text, display_order, is_primary),
      specifications:product_specifications(id, spec_key_es, spec_key_en, spec_value_es, spec_value_en, display_order),
      sizes:product_sizes(id, size, price, price_usd, stock, weight, display_order)
    `
    )
    .eq("id", id)
    .single();

  if (error) {
    console.error("Error fetching product by ID:", error);
    return null;
  }

  return data;
}

/**
 * Get products by category
 */
export async function getProductsByCategory(categorySlug: string, locale: 'es' | 'en' = 'es') {
  // Try to find category by slug in either language
  const slugField = locale === 'es' ? 'slug_es' : 'slug_en';
  const alternateSlugField = locale === 'es' ? 'slug_en' : 'slug_es';

  let { data, error } = await supabase
    .from("products")
    .select(
      `
      id,
      name_es,
      name_en,
      slug_es,
      slug_en,
      description_es,
      description_en,
      price,
      stock,
      material_es,
      material_en,
      is_active,
      category:product_categories!inner(id, name_es, name_en, slug_es, slug_en),
      images:product_images(id, image_url, is_primary),
      sizes:product_sizes(id, size, price, price_usd, stock, weight, display_order)
    `
    )
    .eq("is_active", true)
    .eq(`category.${slugField}`, categorySlug)
    .order("created_at", { ascending: false });

  // If not found, try alternate language slug
  if ((!data || data.length === 0) && !error) {
    const result = await supabase
      .from("products")
      .select(
        `
        id,
        name_es,
        name_en,
        slug_es,
        slug_en,
        description_es,
        description_en,
        price,
        stock,
        material_es,
        material_en,
        is_active,
        category:product_categories!inner(id, name_es, name_en, slug_es, slug_en),
        images:product_images(id, image_url, is_primary),
        sizes:product_sizes(id, size, price, price_usd, stock, weight, display_order)
      `
      )
      .eq("is_active", true)
      .eq(`category.${alternateSlugField}`, categorySlug)
      .order("created_at", { ascending: false });

    data = result.data;
    error = result.error;
  }

  if (error) {
    console.error("Error fetching products by category:", error);
    return [];
  }

  // Transform data to use locale-specific fields
  const products = (data as unknown[]).map((product: unknown) => {
    const p = product as {
      id: string;
      name_es: string;
      name_en: string;
      slug_es: string;
      slug_en: string;
      description_es: string;
      description_en: string;
      price: number;
      stock: number;
      material_es: string;
      material_en: string;
      is_active: boolean;
      category?: { id: string; name_es: string; name_en: string; slug_es: string; slug_en: string };
      images?: Array<{ id: string; image_url: string; is_primary: boolean }>;
      sizes?: Array<{ id: string; size: string; price?: number; price_usd?: number | null; stock: number; weight?: number; display_order?: number }>;
    };
    
    // Obtener precio de la primera talla disponible, o usar el precio obsoleto como fallback
    const firstSize = p.sizes && p.sizes.length > 0 
      ? p.sizes.sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))[0]
      : null;
    const productPrice = firstSize?.price ?? p.price ?? 0;
    
    return {
      id: p.id,
      name: locale === 'es' ? (p.name_es || p.name_en) : (p.name_en || p.name_es),
      slug: locale === 'es' ? (p.slug_es || p.slug_en) : (p.slug_en || p.slug_es),
      description: locale === 'es' ? (p.description_es || p.description_en) : (p.description_en || p.description_es),
      price: productPrice, // Usar precio de la primera talla
      stock: p.stock,
      material: locale === 'es' ? (p.material_es || p.material_en) : (p.material_en || p.material_es),
      is_active: p.is_active,
      category: p.category ? {
        id: p.category.id,
        name: locale === 'es' ? (p.category.name_es || p.category.name_en) : (p.category.name_en || p.category.name_es),
        slug: locale === 'es' ? (p.category.slug_es || p.category.slug_en) : (p.category.slug_en || p.category.slug_es),
      } : null,
      images: p.images || [],
      sizes: p.sizes?.map(size => ({
        id: size.id,
        product_id: p.id,
        size: size.size,
        stock: size.stock,
        price: size.price ?? 0,
        price_usd: size.price_usd ?? null,
        weight: size.weight,
        display_order: size.display_order ?? 0,
        created_at: '', // Not needed for display
      })) || [],
    } as Product;
  });

  return products;
}

/**
 * Get all categories
 */
export async function getCategories() {
  const { data, error } = await supabase
    .from("product_categories")
    .select("*")
    .order("name", { ascending: true });

  if (error) {
    console.error("Error fetching categories:", error);
    return [];
  }

  return data;
}

/**
 * Search products by name or description
 */
export async function searchProducts(query: string) {
  const { data, error } = await supabase
    .from("products")
    .select(
      `
      id,
      name,
      slug,
      description,
      price,
      stock,
      material,
      is_active,
      category:product_categories(id, name, slug),
      images:product_images(id, image_url, is_primary)
    `
    )
    .eq("is_active", true)
    .or(`name.ilike.%${query}%,description.ilike.%${query}%`)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error searching products:", error);
    return [];
  }

  return data as unknown as Product[];
}

/**
 * Update a product
 */
export async function updateProduct(
  productId: string,
  updates: {
    name?: string;
    description?: string;
    category_id?: string | null;
    price?: number;
    stock?: number;
    material?: string;
    weight?: number | null;
    has_engraving?: boolean;
    is_active?: boolean;
  }
) {
  // Generate slug if name is being updated
  const dataToUpdate: Record<string, unknown> = { ...updates };
  if (updates.name) {
    dataToUpdate.slug = updates.name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  const { data, error } = await supabase
    .from("products")
    .update(dataToUpdate)
    .eq("id", productId)
    .select()
    .single();

  if (error) {
    console.error("Error updating product:", error);
    throw error;
  }

  return data;
}

/**
 * Delete product images from database and storage
 * Si se elimina la imagen principal, se promueve la siguiente imagen (por display_order) a principal
 */
export async function deleteProductImages(imageIds: string[]) {
  // First, get the image URLs to delete from storage
  const { data: images, error: fetchError } = await supabase
    .from("product_images")
    .select("id, image_url, product_id, is_primary")
    .in("id", imageIds);

  if (fetchError) {
    console.error("Error fetching images for deletion:", fetchError);
    throw fetchError;
  }

  // Delete from storage first (si falla, el registro se conserva y se puede reintentar)
  if (images && images.length > 0) {
    const filePaths: string[] = [];
    for (const image of images) {
      try {
        // Extract the file path from the public URL
        const url = new URL(image.image_url);
        const pathParts = url.pathname.split('/');
        const bucketIndex = pathParts.findIndex(part => part === 'product-images');

        if (bucketIndex !== -1 && bucketIndex < pathParts.length - 1) {
          filePaths.push(decodeURIComponent(pathParts.slice(bucketIndex + 1).join('/')));
        }
      } catch (error) {
        console.error("Error parsing image URL:", error);
        // URL externa o inválida: no hay archivo que eliminar en el bucket
      }
    }

    if (filePaths.length > 0) {
      const { error: storageError } = await supabase.storage
        .from("product-images")
        .remove(filePaths);

      if (storageError) {
        console.error("Error deleting image from storage:", storageError);
        throw storageError;
      }
    }
  }

  // Delete from database
  const { error: dbError } = await supabase
    .from("product_images")
    .delete()
    .in("id", imageIds);

  if (dbError) {
    console.error("Error deleting product images from database:", dbError);
    throw dbError;
  }

  // Si se eliminó la imagen principal, promover la siguiente imagen del producto
  const affectedProductIds = Array.from(
    new Set((images || []).filter((img) => img.is_primary && img.product_id).map((img) => img.product_id as string))
  );

  for (const productId of affectedProductIds) {
    const { data: remaining, error: remainingError } = await supabase
      .from("product_images")
      .select("id, is_primary, display_order")
      .eq("product_id", productId)
      .order("display_order", { ascending: true });

    if (remainingError) {
      console.error("Error fetching remaining product images:", remainingError);
      continue;
    }

    if (remaining && remaining.length > 0 && !remaining.some((img) => img.is_primary)) {
      const { error: promoteError } = await supabase
        .from("product_images")
        .update({ is_primary: true })
        .eq("id", remaining[0].id);

      if (promoteError) {
        console.error("Error promoting next image to primary:", promoteError);
      }
    }
  }
}

/**
 * Add product images
 */
export async function addProductImages(
  productId: string,
  images: Array<{ file: File; isPrimary: boolean; displayOrder: number }>
) {
  const uploadedImages = [];

  for (const image of images) {
    const fileExt = image.file.name.split(".").pop();
    const fileName = `${productId}/${Date.now()}-${Math.random()
      .toString(36)
      .substring(7)}.${fileExt}`;

    // Upload to Supabase Storage
    const { error: uploadError } = await supabase.storage
      .from("product-images")
      .upload(fileName, image.file);

    if (uploadError) {
      console.error("Error uploading image:", uploadError);
      throw uploadError;
    }

    // Get public URL
    const {
      data: { publicUrl },
    } = supabase.storage.from("product-images").getPublicUrl(fileName);

    // Create image record
    const { data, error: imageError } = await supabase
      .from("product_images")
      .insert({
        product_id: productId,
        image_url: publicUrl,
        alt_text: "",
        display_order: image.displayOrder,
        is_primary: image.isPrimary,
      })
      .select()
      .single();

    if (imageError) {
      console.error("Error creating image record:", imageError);
      // Evitar archivos huérfanos si no se pudo crear el registro
      await supabase.storage.from("product-images").remove([fileName]);
      throw imageError;
    }

    uploadedImages.push(data);
  }

  return uploadedImages;
}

/**
 * Update product image properties
 */
export async function updateProductImage(
  imageId: string,
  updates: {
    is_primary?: boolean;
    display_order?: number;
    alt_text?: string;
  }
) {
  const { error } = await supabase
    .from("product_images")
    .update(updates)
    .eq("id", imageId);

  if (error) {
    console.error("Error updating product image:", error);
    throw error;
  }
}

/**
 * Delete all specifications for a product
 */
export async function deleteProductSpecifications(productId: string) {
  // Validar que productId sea un UUID válido
  if (!productId || productId.trim() === "") {
    throw new Error("Invalid product ID: ID cannot be empty");
  }

  const { error } = await supabase
    .from("product_specifications")
    .delete()
    .eq("product_id", productId);

  if (error) {
    console.error("Error deleting specifications:", error);
    throw error;
  }
}

/**
 * Add product specifications
 */
export async function addProductSpecifications(
  productId: string,
  specifications: Array<{ key: string; value: string; displayOrder: number }>
) {
  const { error } = await supabase.from("product_specifications").insert(
    specifications.map((spec) => ({
      product_id: productId,
      spec_key: spec.key,
      spec_value: spec.value,
      display_order: spec.displayOrder,
    }))
  );

  if (error) {
    console.error("Error adding specifications:", error);
    throw error;
  }
}

/**
 * Delete all sizes for a product
 */
export async function deleteProductSizes(productId: string) {
  // Validar que productId sea un UUID válido
  if (!productId || productId.trim() === "") {
    throw new Error("Invalid product ID: ID cannot be empty");
  }

  const { error } = await supabase
    .from("product_sizes")
    .delete()
    .eq("product_id", productId);

  if (error) {
    console.error("Error deleting sizes:", error);
    throw error;
  }
}

/**
 * Add product sizes
 */
export async function addProductSizes(
  productId: string,
  sizes: Array<{ size: string; stock: number }>
) {
  const { error } = await supabase.from("product_sizes").insert(
    sizes.map((size) => ({
      product_id: productId,
      size: size.size,
      stock: size.stock,
    }))
  );

  if (error) {
    console.error("Error adding sizes:", error);
    throw error;
  }
}

/**
 * Delete a product (soft delete by setting is_active to false)
 */
export async function softDeleteProduct(productId: string) {
  // Validar que productId sea un UUID válido
  if (!productId || productId.trim() === "") {
    const error = new Error("Invalid product ID: ID cannot be empty");
    console.error("Validation error:", error);
    throw error;
  }

  console.log("Soft deleting product with ID:", productId);

  const { data, error } = await supabase
    .from("products")
    .update({ is_active: false })
    .eq("id", productId)
    .select()
    .single();

  if (error) {
    console.error("Error soft deleting product:", {
      productId,
      error,
      code: error.code,
      message: error.message,
      details: error.details
    });
    throw new Error(`Failed to delete product: ${error.message}`);
  }

  if (!data) {
    const error = new Error("Product not found or already deleted");
    console.error("No data returned after soft delete:", productId);
    throw error;
  }

  console.log("Product soft deleted successfully:", data);
  return data;
}

/**
 * Delete a product permanently (hard delete)
 * This will delete:
 * - All product images from storage bucket
 * - All product records from database (CASCADE will handle related tables)
 */
export async function hardDeleteProduct(productId: string) {
  // Validar que productId sea un UUID válido
  if (!productId || productId.trim() === "") {
    const error = new Error("Invalid product ID: ID cannot be empty");
    console.error("Validation error:", error);
    throw error;
  }

  console.log("Hard deleting product with ID:", productId);

  try {
    // PASO 1: Obtener todas las imágenes del producto
    const { data: images, error: fetchError } = await supabase
      .from("product_images")
      .select("image_url")
      .eq("product_id", productId);

    if (fetchError) {
      console.error("Error fetching product images:", fetchError);
      throw new Error(`Failed to fetch product images: ${fetchError.message}`);
    }

    // PASO 2: Eliminar todas las imágenes del storage
    if (images && images.length > 0) {
      console.log(`Deleting ${images.length} images from storage for product ${productId}`);

      for (const img of images) {
        try {
          const imageUrl = img.image_url;

          // Extraer el path del archivo desde la URL
          if (imageUrl.includes('http')) {
            const url = new URL(imageUrl);
            const pathParts = url.pathname.split('/');
            const bucketIndex = pathParts.findIndex(part => part === 'product-images');

            if (bucketIndex !== -1 && bucketIndex < pathParts.length - 1) {
              const filePath = pathParts.slice(bucketIndex + 1).join('/');

              const { error: storageError } = await supabase.storage
                .from("product-images")
                .remove([filePath]);

              if (storageError) {
                console.error("Error deleting image from storage:", storageError);
              } else {
                console.log("Deleted image from storage:", filePath);
              }
            }
          } else {
            // Si es un path relativo, usarlo directamente
            const { error: storageError } = await supabase.storage
              .from("product-images")
              .remove([imageUrl]);

            if (storageError) {
              console.error("Error deleting image from storage:", storageError);
            } else {
              console.log("Deleted image from storage:", imageUrl);
            }
          }
        } catch (err) {
          console.error("Error parsing image URL:", err);
        }
      }

      // PASO 3: Eliminar la carpeta del producto en el storage (si existe)
      try {
        const { data: folderFiles, error: listError } = await supabase.storage
          .from("product-images")
          .list(productId);

        if (!listError && folderFiles && folderFiles.length > 0) {
          const filePaths = folderFiles.map(file => `${productId}/${file.name}`);
          const { error: removeFolderError } = await supabase.storage
            .from("product-images")
            .remove(filePaths);

          if (removeFolderError) {
            console.error("Error removing product folder:", removeFolderError);
          } else {
            console.log("Deleted product folder from storage:", productId);
          }
        }
      } catch (err) {
        console.error("Error cleaning up product folder:", err);
      }
    }

    // PASO 4: Eliminar el producto de la base de datos
    // CASCADE eliminará automáticamente:
    // - product_images
    // - product_specifications
    // - product_sizes
    const { error: deleteError } = await supabase
      .from("products")
      .delete()
      .eq("id", productId);

    if (deleteError) {
      console.error("Error deleting product from database:", {
        productId,
        error: deleteError,
        code: deleteError.code,
        message: deleteError.message,
        details: deleteError.details
      });
      throw new Error(`Failed to delete product: ${deleteError.message}`);
    }

    console.log("Product hard deleted successfully:", productId);
  } catch (error) {
    console.error("Error in hardDeleteProduct:", error);
    throw error;
  }
}

/**
 * Get featured categories for homepage
 */
export async function getFeaturedCategories(): Promise<FeaturedCategory[]> {
  try {
    const { data, error } = await supabase.rpc("get_featured_categories");

    if (error) {
      console.error("Error fetching featured categories:", error);
      return [];
    }

    return data as FeaturedCategory[];
  } catch (error) {
    console.error("Error in getFeaturedCategories:", error);
    return [];
  }
}

/**
 * Update product price
 * Used by price calculator to apply calculated prices
 */
export async function updateProductPrice(productId: string, newPrice: number) {
  const { data, error } = await supabase
    .from("products")
    .update({ price: newPrice })
    .eq("id", productId)
    .select()
    .single();

  if (error) {
    console.error("Error updating product price:", error);
    throw error;
  }

  return data;
}

/**
 * Update multiple product prices at once
 * Used by price calculator for bulk price updates
 * Updates base_price / base_grams (and base_price_usd) and recalculates every size price.
 *
 * - getSizePrice (opcional): evalúa la fórmula completa de la calculadora para el peso de la talla
 *   (gramos en Gramo, piezas en Broquel). Así "Aplicar" y el formulario de productos dan el mismo precio.
 * - Sin getSizePrice se conserva el cálculo proporcional anterior: (peso_talla / baseGrams) × precio_base
 * - Cada vez que se escribe un precio MXN también se escribe su precio USD con la tasa de cambio de la tienda
 */
export async function updateMultipleProductPrices(
  priceUpdates: Array<{
    id: string;
    price: number;
    baseGrams: number;
    getSizePrice?: (weight: number) => number;
  }>
) {
  const results = {
    successful: [] as string[],
    failed: [] as Array<{ id: string; error: string }>,
  };

  // Tasa de cambio (MXN por 1 USD) para mantener sincronizados los precios USD
  const settings = await getStoreSettings();
  const exchangeRate = Number(settings?.exchange_rate);
  const hasExchangeRate = Number.isFinite(exchangeRate) && exchangeRate > 0;
  if (!hasExchangeRate) {
    console.warn("[updateMultipleProductPrices] Tasa de cambio no disponible; los precios USD se dejarán en NULL para convertirse al vuelo");
  }
  const round2 = (value: number) => Math.round(value * 100) / 100;
  const toUsd = (priceMxn: number): number | null =>
    hasExchangeRate && priceMxn > 0 ? round2(priceMxn / exchangeRate) : null;

  // Update products one by one to ensure proper error handling
  for (const update of priceUpdates) {
    try {
      if (!Number.isFinite(update.price) || update.price <= 0) {
        throw new Error("Precio calculado inválido");
      }

      const basePrice = round2(update.price);

      // 1. Update base_price, base_price_usd and base_grams in the product
      const { error: productError } = await supabase
        .from("products")
        .update({
          base_price: basePrice,
          base_price_usd: toUsd(basePrice),
          base_grams: update.baseGrams
        })
        .eq("id", update.id);

      if (productError) {
        throw productError;
      }

      // 2. Get all sizes for this product
      const { data: sizes, error: sizesError } = await supabase
        .from("product_sizes")
        .select("id, size, weight, price")
        .eq("product_id", update.id);

      if (sizesError) {
        throw sizesError;
      }

      // 3. Update all size prices based on weight
      if (sizes && sizes.length > 0) {
        const sizeUpdates = sizes.map(size => {
          let calculatedPrice = update.price;
          const weight = Number(size.weight);

          if (weight > 0) {
            if (update.getSizePrice) {
              // Fórmula completa de la calculadora para el peso/piezas de esta talla
              const formulaPrice = update.getSizePrice(weight);
              if (Number.isFinite(formulaPrice) && formulaPrice > 0) {
                calculatedPrice = formulaPrice;
              }
            } else if (update.baseGrams > 0) {
              calculatedPrice = (weight / update.baseGrams) * update.price;
            }
          }

          return {
            id: size.id,
            size: size.size,
            price: round2(calculatedPrice), // Round to 2 decimal places
          };
        });

        // Update all size prices (MXN y USD)
        const sizeErrors: string[] = [];
        for (const sizeUpdate of sizeUpdates) {
          const { error: sizeUpdateError } = await supabase
            .from("product_sizes")
            .update({ price: sizeUpdate.price, price_usd: toUsd(sizeUpdate.price) })
            .eq("id", sizeUpdate.id);

          if (sizeUpdateError) {
            console.error(`Error updating size ${sizeUpdate.id}:`, sizeUpdateError);
            // Continue with other sizes even if one fails
            sizeErrors.push(`${sizeUpdate.size}: ${sizeUpdateError.message}`);
          }
        }

        if (sizeErrors.length > 0) {
          throw new Error(`No se pudieron actualizar ${sizeErrors.length} talla(s) (${sizeErrors.join("; ")})`);
        }
      }

      results.successful.push(update.id);
    } catch (error) {
      results.failed.push({
        id: update.id,
        error: error instanceof Error
          ? error.message
          : (error as { message?: string })?.message || "Unknown error",
      });
    }
  }

  return results;
}

/**
 * Get products with full details by internal subcategory ID
 * Used by price calculators to show products in accordions
 */
export async function getProductsWithDetailsBySubcategory(subcategoryId: string): Promise<ProductListItem[]> {
  // First get product IDs for this subcategory
  const { data: productRelations, error: relationError } = await supabase
    .from("product_internal_categories")
    .select("product_id")
    .eq("internal_subcategory_id", subcategoryId);

  if (relationError || !productRelations || productRelations.length === 0) {
    return [];
  }

  const productIds = productRelations.map(rel => rel.product_id);

  // Now get full product details
  const { data, error } = await supabase
    .from("products")
    .select(
      `
      id,
      name_es,
      name_en,
      slug_es,
      slug_en,
      price,
      base_price,
      base_grams,
      stock,
      material_es,
      material_en,
      is_active,
      created_at,
      category:product_categories(id, name_es, name_en),
      images:product_images(image_url, is_primary),
      sizes:product_sizes(id, size, stock, price, price_usd, weight, display_order)
    `
    )
    .in("id", productIds)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching products by subcategory:", error);
    return [];
  }

  // Transform data for list view
  const products: ProductListItem[] = (data as unknown[]).map((product: unknown) => {
    const p = product as {
      id: string;
      name_es: string;
      name_en: string;
      slug_es: string;
      slug_en: string;
      price: number;
      base_price?: number;
      base_grams?: number;
      stock: number;
      material_es: string;
      material_en: string;
      is_active: boolean;
      category?: { name_es: string; name_en: string };
      images?: Array<{ is_primary: boolean; image_url: string }>;
      sizes?: Array<{ id: string; size: string; stock: number; price?: number; price_usd?: number; weight?: number; display_order?: number }>;
    };
    return {
      id: p.id,
      name: p.name_es || p.name_en || 'Sin nombre',
      slug: p.slug_es || p.slug_en || '',
      price: p.price,
      base_price: p.base_price,
      base_grams: p.base_grams,
      stock: p.stock,
      material: p.material_es || p.material_en || 'Sin material',
      is_active: p.is_active,
      category_name: p.category?.name_es || p.category?.name_en,
      primary_image: p.images?.find((img) => img.is_primary)?.image_url,
      sizes: p.sizes?.map(size => ({
        id: size.id,
        product_id: p.id,
        size: size.size,
        stock: size.stock,
        price: size.price,
        price_usd: size.price_usd ?? null,
        weight: size.weight,
        display_order: size.display_order,
        created_at: '',
      })),
    };
  });

  return products;
}

/**
 * Video opcional del producto (products.video_url, migración 069). Se lee
 * aparte para que la ficha siga funcionando igual si la columna aún no
 * existe: cualquier error devuelve null.
 */
export async function getProductVideoUrl(productId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.from("products").select("video_url").eq("id", productId).maybeSingle();
    if (error || !data) return null;
    const url = (data as { video_url?: unknown }).video_url;
    return typeof url === "string" && url ? url : null;
  } catch {
    return null;
  }
}
