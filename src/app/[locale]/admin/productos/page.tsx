"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { Plus, Pencil, Trash2, Search, Loader2, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { getAllProducts, hardDeleteProduct } from "@/lib/supabase/products";
import type { ProductListItem } from "@/types/product";
import { useMemo } from "react";

export default function ProductsAdmin() {
  const t = useTranslations('admin.products');
  const [searchTerm, setSearchTerm] = useState("");
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [productToDelete, setProductToDelete] = useState<ProductListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Los setState van en el callback de la promesa, no de forma síncrona, para que el
  // efecto de montaje pueda llamarla (isLoading ya inicia en true)
  const fetchProducts = () =>
    getAllProducts().then((data) => {
      setProducts(data);
      setIsLoading(false);
    });

  // Recarga con indicador de carga (después de eliminar)
  const loadProducts = async () => {
    setIsLoading(true);
    await fetchProducts();
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  const handleDeleteClick = (product: ProductListItem) => {
    setProductToDelete(product);
    setDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!productToDelete) return;

    // Validar que el ID del producto sea válido
    if (!productToDelete.id || productToDelete.id.trim() === "") {
      console.error("Invalid product ID:", productToDelete);
      alert(t('deleteError') || "Error: ID de producto inválido. Por favor recarga la página e intenta de nuevo.");
      setDeleteDialogOpen(false);
      setProductToDelete(null);
      return;
    }

    setIsDeleting(true);
    try {
      const deletedProductId = productToDelete.id;

      console.log("Attempting to permanently delete product:", {
        id: deletedProductId,
        name: productToDelete.name
      });

      // Delete the product permanently (hard delete)
      // This will delete the product, all images from storage, and all related records
      await hardDeleteProduct(deletedProductId);

      console.log("Product permanently deleted successfully");

      // Remove the product from the list immediately for better UX
      setProducts(prevProducts => prevProducts.filter(p => p.id !== deletedProductId));

      // Close dialog
      setDeleteDialogOpen(false);
      setProductToDelete(null);

      // Reload to ensure sync with database (will include inactive products, which is fine for admin)
      await loadProducts();
    } catch (error: unknown) {
      console.error("Error deleting product:", error);
      const errorMessage = error instanceof Error ? error.message : "Error desconocido";
      alert(t('deleteError') || `Error al eliminar el producto: ${errorMessage}. Por favor intenta de nuevo.`);
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      // Filter by search term
      const matchesSearch = product.name.toLowerCase().includes(searchTerm.toLowerCase());

      return matchesSearch;
    });
  }, [products, searchTerm]);

  // Calcular estadísticas basadas en productos activos
  const stats = useMemo(() => {
    const activeProducts = products.filter((p) => p.is_active !== false);
    return {
      totalProducts: activeProducts.length,
      inventoryValue: activeProducts.reduce((sum, p) => {
        const totalStock = p.sizes && p.sizes.length > 0
          ? p.sizes.reduce((stockSum, size) => stockSum + size.stock, 0)
          : p.stock;
        // products.price es legado (siempre 0): valorar el inventario con el precio de cada talla
        if (p.sizes && p.sizes.length > 0) {
          return sum + p.sizes.reduce(
            (sizeSum, size) => sizeSum + (Number(size.price) || 0) * (size.stock || 0),
            0
          );
        }
        return sum + (p.base_price ?? p.price ?? 0) * totalStock;
      }, 0),
      lowStock: activeProducts.filter((p) => {
        const totalStock = p.sizes && p.sizes.length > 0
          ? p.sizes.reduce((stockSum, size) => stockSum + size.stock, 0)
          : p.stock;
        return totalStock < 10;
      }).length,
    };
  }, [products]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-[#D4AF37]" />
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground">{t('title')}</h1>
          <p className="mt-2 text-muted-foreground">
            {t('subtitle')}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <Button variant="outline" asChild>
            <Link href="/admin/productos/importar">
              <FileSpreadsheet className="mr-2 h-5 w-5" />
              Importar desde Excel
            </Link>
          </Button>
          <Button
            className="bg-[#D4AF37] hover:bg-[#B8941E] text-[#1a1a1a]"
            asChild
          >
            <Link href="/admin/productos/nuevo">
              <Plus className="mr-2 h-5 w-5" />
              {t('newProduct')}
            </Link>
          </Button>
        </div>
      </div>

      {/* Search */}
      <div className="mb-6">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
          <Input
            placeholder={t('searchPlaceholder')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10"
          />
        </div>
      </div>

      {/* Products Table */}
      <div className="rounded-lg bg-card border border-border shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-border">
            <thead className="bg-muted">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  {t('productColumn')}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  {t('category')}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  {t('stock')}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  {t('material')}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  {t('status')}
                </th>
                <th className="px-6 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  {t('actionsColumn')}
                </th>
              </tr>
            </thead>
            <tbody className="bg-card divide-y divide-border">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                    {searchTerm
                      ? t('noProductsFound')
                      : t('noProducts')}
                  </td>
                </tr>
              ) : (
                filteredProducts.map((product) => (
                <tr key={product.id} className="hover:bg-muted/50">
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center">
                      <div className="h-12 w-12 flex-shrink-0 rounded-lg overflow-hidden bg-muted relative">
                        {product.primary_image ? (
                          <Image
                            src={product.primary_image}
                            alt={product.name}
                            fill
                            className="object-cover"
                          />
                        ) : (
                          <div className="h-12 w-12 flex items-center justify-center text-muted-foreground text-xs">
                            {t('noImage')}
                          </div>
                        )}
                      </div>
                      <div className="ml-4">
                        <div className="text-sm font-medium text-foreground">
                          {product.name}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className="text-sm text-muted-foreground">
                      {product.category_name || t('noCategory')}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    {(() => {
                      // Calculate total stock from all sizes if sizes exist, otherwise use product.stock
                      const totalStock = product.sizes && product.sizes.length > 0
                        ? product.sizes.reduce((sum, size) => sum + size.stock, 0)
                        : product.stock;

                      return (
                        <span
                          className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${
                            totalStock < 10
                              ? "bg-red-100 text-red-800"
                              : "bg-green-100 text-green-800"
                          }`}
                        >
                          {totalStock} {totalStock === 1 ? t('unit') : t('units')}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-muted-foreground">
                    {product.material}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span
                      className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${
                        product.is_active !== false
                          ? "bg-green-100 text-green-800"
                          : "bg-gray-100 text-gray-800"
                      }`}
                    >
                      {product.is_active !== false ? t('active') : t('inactive')}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                        asChild
                      >
                        <Link href={`/admin/productos/${product.id}/editar`}>
                          <Pencil className="h-4 w-4" />
                        </Link>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-50"
                        onClick={() => handleDeleteClick(product)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stats */}
      <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-3">
        <div className="rounded-lg bg-card border border-border p-6">
          <div className="text-sm text-muted-foreground">{t('totalProducts')}</div>
          <div className="mt-2 text-3xl font-bold text-foreground">
            {stats.totalProducts}
          </div>
        </div>
        <div className="rounded-lg bg-card border border-border p-6">
          <div className="text-sm text-muted-foreground">{t('inventoryValue')}</div>
          <div className="mt-2 text-3xl font-bold text-[#D4AF37]">
            $
            {stats.inventoryValue.toLocaleString("es-MX")}
          </div>
        </div>
        <div className="rounded-lg bg-card border border-border p-6">
          <div className="text-sm text-muted-foreground">{t('lowStock')}</div>
          <div className="mt-2 text-3xl font-bold text-red-600">
            {stats.lowStock}
          </div>
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-100">
                <Trash2 className="h-5 w-5 text-red-600" />
              </div>
              {t('deleteProduct')}
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-3 pt-3">
              <p>
                {t('deleteConfirm')}{" "}
                <span className="font-semibold text-foreground">
                  {productToDelete?.name}
                </span>
                ?
              </p>
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3">
                <p className="text-sm text-amber-800">
                  {t('deleteWarning')}
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>
              {t('cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={isDeleting}
              className="bg-red-600 hover:bg-red-700 focus:ring-red-600 text-white"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t('deleting')}
                </>
              ) : (
                <>
                  <Trash2 className="mr-2 h-4 w-4" />
                  {t('deleteProduct')}
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
