"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { Plus, Pencil, Trash2, Search, FileSpreadsheet } from "lucide-react";
import { PanelLoading, Pill } from "@/components/admin/panel/ui";
import { ConfirmDialog, EmptyState, PanelHead, StatTile } from "@/components/admin/panel/kit";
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
    return <PanelLoading text="Cargando productos…" />;
  }

  // Existencia total: suma de las tallas si las hay; si no, la del producto
  const totalStockOf = (product: ProductListItem) =>
    product.sizes && product.sizes.length > 0
      ? product.sizes.reduce((sum, size) => sum + size.stock, 0)
      : product.stock;

  return (
    <div className="c-productos pn-stack">
      <PanelHead
        title={t('title')}
        sub={t('subtitle')}
        actions={
          <>
            <Link href="/admin/productos/importar" className="btn btn-line">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              Importar desde Excel
            </Link>
            <Link href="/admin/productos/nuevo" className="btn btn-pri">
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('newProduct')}
            </Link>
          </>
        }
      />

      <div className="pn-stats">
        <StatTile label={t('totalProducts')} value={stats.totalProducts} />
        <StatTile
          label={t('inventoryValue')}
          value={<>${stats.inventoryValue.toLocaleString("es-MX")}</>}
          tone="gold"
        />
        <StatTile label={t('lowStock')} value={stats.lowStock} tone={stats.lowStock > 0 ? "bad" : undefined} />
      </div>

      <div className="pn-bar">
        <label className="pn-inicon" style={{ flex: "1 1 280px", maxWidth: 420 }}>
          <Search className="h-4 w-4" aria-hidden="true" />
          <input
            className="in"
            type="search"
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchPlaceholder')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </label>
        <span className="pn-muted" style={{ fontSize: 12.5 }}>
          {filteredProducts.length} {filteredProducts.length === 1 ? "producto" : "productos"}
        </span>
      </div>

      {filteredProducts.length === 0 ? (
        <div className="card">
          <EmptyState title={searchTerm ? t('noProductsFound') : t('noProducts')} />
        </div>
      ) : (
        <div className="card pn-tablewrap">
          <table className="pn-table pn-cards">
            <thead>
              <tr>
                <th scope="col">{t('productColumn')}</th>
                <th scope="col">{t('category')}</th>
                <th scope="col">{t('stock')}</th>
                <th scope="col">{t('material')}</th>
                <th scope="col">{t('status')}</th>
                <th scope="col" className="num">{t('actionsColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map((product) => {
                const totalStock = totalStockOf(product);
                return (
                  <tr key={product.id}>
                    <td className="pn-cardtitle">
                      <span style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <span className="pn-tile" style={{ position: "relative", width: 44, height: 44, flex: "0 0 44px" }}>
                          {product.primary_image ? (
                            <Image src={product.primary_image} alt={product.name} fill className="object-cover" sizes="44px" />
                          ) : (
                            <span style={{ fontSize: 9.5, textAlign: "center", lineHeight: 1.1 }}>{t('noImage')}</span>
                          )}
                        </span>
                        <span className="pn-strong" style={{ minWidth: 0 }}>{product.name}</span>
                      </span>
                    </td>
                    <td data-label={t('category')}>
                      <span className="pn-muted">{product.category_name || t('noCategory')}</span>
                    </td>
                    <td data-label={t('stock')}>
                      <Pill tone={totalStock < 10 ? "bad" : "ok"}>
                        {totalStock} {totalStock === 1 ? t('unit') : t('units')}
                      </Pill>
                    </td>
                    <td data-label={t('material')}>
                      <span className="pn-muted">{product.material}</span>
                    </td>
                    <td data-label={t('status')}>
                      <Pill tone={product.is_active !== false ? "ok" : "mute"}>
                        {product.is_active !== false ? t('active') : t('inactive')}
                      </Pill>
                    </td>
                    <td className="pn-cardactions">
                      <span className="pn-actions end">
                        <Link
                          href={`/admin/productos/${product.id}/editar`}
                          className="btn btn-line btn-icon"
                          aria-label={`Editar ${product.name}`}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Link>
                        <button
                          type="button"
                          className="btn btn-red btn-icon"
                          aria-label={`Eliminar ${product.name}`}
                          onClick={() => handleDeleteClick(product)}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title={t('deleteProduct')}
        confirmLabel={t('deleteProduct')}
        cancelLabel={t('cancel')}
        busy={isDeleting}
        busyLabel={t('deleting')}
        onConfirm={handleDeleteConfirm}
      >
        <p>
          {t('deleteConfirm')} <strong>{productToDelete?.name}</strong>?
        </p>
        <div className="pn-alert">{t('deleteWarning')}</div>
      </ConfirmDialog>
    </div>
  );
}
