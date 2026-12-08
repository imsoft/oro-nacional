"use client";

// Calculadora de precios de broqueles con el diseño del panel (Panel.dc.html,
// sección Precios): parámetros actuales, costos por modelo, modelos con su
// desglose y precio final. La lógica y las fórmulas son las de antes.
import { useState, useEffect, useMemo, useRef } from "react";
import { Settings, Save, Lock } from "lucide-react";
import { Link } from "@/i18n/routing";
import { PanelLoading, Pill } from "@/components/admin/panel/ui";
import {
  ConfirmDialog,
  Disclosure,
  EmptyState,
  Field,
  PanelCard,
  PanelDialog,
  PanelHead,
  Spinner,
} from "@/components/admin/panel/kit";
import { getInternalSubcategoriesByCategoryName, getProductsByInternalSubcategory, type InternalSubcategory } from "@/lib/supabase/internal-categories";
import {
  getAllSubcategoryBroquelPricing,
  upsertSubcategoryBroquelPricing,
  getBroquelPricingParameters,
  updateBroquelPricingParameters,
  calculateBroquelBreakdown,
  calculateBroquelPrice,
  DEFAULT_SUBCATEGORY_BROQUEL_PRICING,
  type BroquelPricingParameters,
} from "@/lib/supabase/pricing";
import { BroquelCostsPanel, type BroquelModel } from "@/components/admin/broquel-costs-panel";
import { updateMultipleProductPrices, getProductsWithDetailsBySubcategory } from "@/lib/supabase/products";
import type { ProductListItem } from "@/types/product";

// Costos de cada modelo (subcategoría). La comisión de venta y las piezas
// son parámetros generales; el envío ya no entra en el precio.
interface ProductBroquelData {
  id: string;
  name: string;
  goldGrams: number; // Oro (GRS)
  carats: number; // Kilataje
  factor: number; // Factor
  merma: number; // Merma %
  laborCost: number; // Mano de obra
  stoneCost: number; // Piedra
  is_active: boolean;
}

// Cálculos completos por modelo (con las piezas base de los parámetros)
interface ProductBroquelCalculation extends ProductBroquelData {
  pz: number; // Piezas base (parámetro general)
  goldCost: number; // Costo oro por pieza
  goldCostWithMerma: number; // Costo oro con merma por pieza
  broquelCost: number; // Costo broquel (antes de utilidad)
  subtotalWithProfit: number; // + Utilidad
  commissionCost: number; // PZ × comisión de venta
  subtotalWithVat: number; // + IVA
  subtotalWithStripe: number; // + Stripe %
  finalPrice: number; // Precio final (fórmula completa)
}

export default function BroquelCalculatorPage() {
  const [subcategories, setSubcategories] = useState<InternalSubcategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmDialogOpen, setConfirmDialogOpen] = useState(false);
  const [confirmAllDialogOpen, setConfirmAllDialogOpen] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const [unlockCode, setUnlockCode] = useState("");
  const [selectedSubcategoryId, setSelectedProductId] = useState<string | null>(null);
  const [updatingSubcategories, setUpdatingProducts] = useState<Set<string>>(new Set());
  const [isUpdatingAll, setIsUpdatingAll] = useState(false);

  // Products by subcategory for accordion display
  const [subcategoryProducts, setSubcategoryProducts] = useState<Map<string, ProductListItem[]>>(new Map());
  const [loadingProducts, setLoadingProducts] = useState<Set<string>>(new Set());

  // Refs for debouncing save operations
  const saveTimeoutsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // Debounce para guardar los parámetros globales (evita guardar en cada tecla)
  const parametersSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Convertir decimal a porcentaje sin artefactos de punto flotante (0.07 -> 7, no 7.000000000000001)
  const toPercent = (value: number): number => parseFloat((value * 100).toFixed(4));
  // Convertir el valor de un input de porcentaje a decimal (permite dejar el campo vacío)
  const percentInputToDecimal = (value: string): string =>
    value === "" ? "" : (parseFloat(value) / 100).toString();

  // Format currency in Mexican Pesos
  const formatMXN = (amount: number): string => {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  };

  // Parámetros globales
  const [parameters, setParameters] = useState<BroquelPricingParameters>({
    quotation: 2550, // Cotización
    profitMargin: 0.08, // 8% utilidad
    vat: 0.16, // 16% IVA
    stripePercentage: 0.036, // 3.6% Stripe
    stripeFixedFee: 3.00, // $3 MXN Stripe fijo
    salesCommission: 0, // Comisión de venta por pieza
    pz: 1, // Piezas base
  });

  // Datos por subcategoría - valores por defecto
  const [productBroquelData, setProductBroquelData] = useState<
    Map<string, Partial<ProductBroquelData>>
  >(new Map());

  // Pide parámetros, subcategorías y precios guardados. Los setState van en callbacks
  // de la promesa, no de forma síncrona, para que el efecto de montaje pueda llamarla
  // (isLoading ya inicia en true). El orden de las consultas es el mismo de antes.
  const fetchProducts = () =>
    getBroquelPricingParameters()
      .then(async (params) => {
        setParameters(params);

        // Obtener subcategorías de la categoría interna "Broquel"
        const subcategoriesData = await getInternalSubcategoriesByCategoryName("Broquel");
        setSubcategories(subcategoriesData);

        // Load saved pricing data from database
        const savedPricingData = await getAllSubcategoryBroquelPricing();

        // Initialize broquel data with default values or saved data
        const defaults = { ...DEFAULT_SUBCATEGORY_BROQUEL_PRICING };

        const broquelMap = new Map<string, Partial<ProductBroquelData>>();
        subcategoriesData.forEach((subcategory: InternalSubcategory) => {
          // Use saved data if available, otherwise use defaults
          const saved = savedPricingData.get(subcategory.id);
          broquelMap.set(subcategory.id, saved || defaults);
        });
        setProductBroquelData(broquelMap);
      })
      .catch((error) => {
        console.error("Error loading broquel data:", error);
        alert("Error al cargar los datos. Por favor recarga la página.");
      })
      .finally(() => {
        setIsLoading(false);
      });

  // Recarga con indicador de carga (después de importar desde Excel)
  const loadProducts = async () => {
    setIsLoading(true);
    await fetchProducts();
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  // Costos y precio final de un modelo, con la misma fórmula que el Excel del cliente
  // (ver calculateBroquelBreakdown). El envío no se incluye: se cobra aparte.
  const calculateSubcategoryPrice = (
    subcategoryItem: InternalSubcategory,
    broquelData: Partial<ProductBroquelData>
  ): ProductBroquelCalculation | null => {
    // Usar ?? para conservar valores en 0
    const pricing = {
      goldGrams: broquelData.goldGrams ?? 0,
      carats: broquelData.carats ?? DEFAULT_SUBCATEGORY_BROQUEL_PRICING.carats,
      factor: 0, // No se usa en la fórmula
      merma: broquelData.merma ?? DEFAULT_SUBCATEGORY_BROQUEL_PRICING.merma,
      laborCost: broquelData.laborCost ?? 0,
      stoneCost: broquelData.stoneCost ?? 0,
    };
    const breakdown = calculateBroquelBreakdown(pricing, parameters);

    return {
      id: subcategoryItem.id,
      name: subcategoryItem.name,
      ...pricing,
      is_active: subcategoryItem.is_active,
      pz: parameters.pz,
      ...breakdown,
      subtotalWithStripe: breakdown.subtotalWithVat * (1 + parameters.stripePercentage),
    };
  };

  // Modelos para la tabla de costos (código = special_code de la subcategoría)
  const brokerModels: BroquelModel[] = useMemo(
    () =>
      subcategories.map((sub) => {
        const data = productBroquelData.get(sub.id) || {};
        return {
          id: sub.id,
          code: sub.special_code || sub.name,
          name: sub.name,
          internalCategoryId: sub.internal_category_id,
          pricing: {
            goldGrams: data.goldGrams ?? 0,
            carats: data.carats ?? DEFAULT_SUBCATEGORY_BROQUEL_PRICING.carats,
            factor: 0,
            merma: data.merma ?? DEFAULT_SUBCATEGORY_BROQUEL_PRICING.merma,
            laborCost: data.laborCost ?? 0,
            stoneCost: data.stoneCost ?? 0,
          },
        };
      }),
    [subcategories, productBroquelData]
  );

  // Calculate prices for all subcategories
  const calculatedSubcategories = useMemo(() => {
    return subcategories
      .map((subcategory) => {
        const broquelData = productBroquelData.get(subcategory.id) || {};
        return calculateSubcategoryPrice(subcategory, broquelData);
      })
      .filter((calc) => calc !== null) as ProductBroquelCalculation[];
  }, [subcategories, productBroquelData, parameters]);

  const handleParameterChange = async (key: keyof BroquelPricingParameters, value: string) => {
    // Allow empty string for better UX while typing
    if (value === "" || value === "-") {
      setParameters({ ...parameters, [key]: 0 });
      return;
    }
    
    const numValue = parseFloat(value);
    if (isNaN(numValue)) {
      return; // Don't update if invalid number
    }
    
    const newParameters = { ...parameters, [key]: numValue };
    // Update state immediately for responsive UI
    setParameters(newParameters);

    // Auto-save to database with debounce (no guardar en cada tecla)
    if (parametersSaveTimeoutRef.current) {
      clearTimeout(parametersSaveTimeoutRef.current);
    }
    parametersSaveTimeoutRef.current = setTimeout(async () => {
      parametersSaveTimeoutRef.current = null;
      try {
        await updateBroquelPricingParameters(newParameters);
        // Don't update state after save - keep local state to prevent re-render and focus loss
      } catch (error) {
        console.error("Error saving broquel pricing parameters:", error);
        alert("Error al guardar los parámetros. Se restauraron los valores guardados.");
        // Revert on error
        const params = await getBroquelPricingParameters();
        setParameters(params);
      }
    }, 800); // 800 ms debounce
  };

  // Precio de una talla según sus piezas usando la fórmula completa (igual que el formulario de productos).
  // En productos Broquel, product_sizes.weight guarda el número de piezas.
  const getSizePriceForCalc = (calc: ProductBroquelCalculation, pieces: number): number =>
    calculateBroquelPrice(
      {
        goldGrams: calc.goldGrams,
        carats: calc.carats,
        factor: calc.factor,
        merma: calc.merma,
        laborCost: calc.laborCost,
        stoneCost: calc.stoneCost,
      },
      parameters,
      pieces
    );

  // Rango de precios (mín – máx) para mostrar
  const formatPriceRange = (prices: number[], fallback: number): string => {
    const valid = prices.filter((price) => Number.isFinite(price) && price > 0);
    if (valid.length === 0) return formatMXN(fallback);
    const min = Math.min(...valid);
    const max = Math.max(...valid);
    return min === max ? formatMXN(min) : `${formatMXN(min)} – ${formatMXN(max)}`;
  };

  // Precio actual del producto: precios de sus tallas o, si no tiene, el precio base
  const getCurrentPriceLabel = (product: ProductListItem): string =>
    formatPriceRange(
      (product.sizes || []).map((size) => Number(size.price)),
      product.base_price ?? product.price ?? 0
    );

  // Precio nuevo que se aplicaría a cada talla del producto
  const getNewPriceLabel = (product: ProductListItem, calc: ProductBroquelCalculation): string =>
    formatPriceRange(
      (product.sizes || []).map((size) =>
        size.weight && size.weight > 0 ? getSizePriceForCalc(calc, Number(size.weight)) : calc.finalPrice
      ),
      calc.finalPrice
    );

  // Recargar los productos de una subcategoría ya abierta (después de aplicar precios)
  const reloadProductsForSubcategory = async (subcategoryId: string) => {
    if (!subcategoryProducts.has(subcategoryId)) return;
    try {
      const products = await getProductsWithDetailsBySubcategory(subcategoryId);
      setSubcategoryProducts(prev => new Map(prev).set(subcategoryId, products));
    } catch (error) {
      console.error(`Error reloading products for subcategory ${subcategoryId}:`, error);
    }
  };

  const handleSubcategoryDataChange = async (
    subcategoryId: string,
    key: keyof ProductBroquelData,
    value: string
  ) => {
    const numValue = parseFloat(value) || 0;
    setProductBroquelData((prev) => {
      const newMap = new Map(prev);
      const currentData = newMap.get(subcategoryId) || {};
      const updatedData = { ...currentData, [key]: numValue };
      newMap.set(subcategoryId, updatedData);
      
      // Clear existing timeout for this subcategory
      const existingTimeout = saveTimeoutsRef.current.get(subcategoryId);
      if (existingTimeout) {
        clearTimeout(existingTimeout);
      }
      
      // Auto-save to database with debounce
      const timeout = setTimeout(async () => {
        try {
          await upsertSubcategoryBroquelPricing(subcategoryId, {
            goldGrams: updatedData.goldGrams ?? DEFAULT_SUBCATEGORY_BROQUEL_PRICING.goldGrams,
            carats: updatedData.carats ?? DEFAULT_SUBCATEGORY_BROQUEL_PRICING.carats,
            factor: updatedData.factor ?? DEFAULT_SUBCATEGORY_BROQUEL_PRICING.factor,
            merma: updatedData.merma ?? DEFAULT_SUBCATEGORY_BROQUEL_PRICING.merma,
            laborCost: updatedData.laborCost ?? DEFAULT_SUBCATEGORY_BROQUEL_PRICING.laborCost,
            stoneCost: updatedData.stoneCost ?? DEFAULT_SUBCATEGORY_BROQUEL_PRICING.stoneCost,
          });
          saveTimeoutsRef.current.delete(subcategoryId);
        } catch (error) {
          console.error("Error saving subcategory broquel pricing:", error);
          saveTimeoutsRef.current.delete(subcategoryId);
          // Mostrar el error para que el admin sepa que el cambio NO se guardó
          const message = (error as { message?: string } | null)?.message || "Error desconocido";
          alert(`Error al guardar los datos de la subcategoría. Los cambios no se guardaron.\n\n${message}`);
        }
      }, 1000); // 1 second debounce
      
      saveTimeoutsRef.current.set(subcategoryId, timeout);
      
      return newMap;
    });
  };

  const handleUnlockSubmit = () => {
    if (unlockCode === "2487") {
      setIsUnlocked(true);
      setUnlockDialogOpen(false);
      setUnlockCode("");
    } else {
      alert("Código incorrecto");
      setUnlockCode("");
    }
  };

  // Load products for a subcategory when accordion is opened
  const loadProductsForSubcategory = async (subcategoryId: string) => {
    // Skip if already loaded or loading
    if (subcategoryProducts.has(subcategoryId) || loadingProducts.has(subcategoryId)) {
      return;
    }

    setLoadingProducts(prev => new Set(prev).add(subcategoryId));

    try {
      const products = await getProductsWithDetailsBySubcategory(subcategoryId);
      setSubcategoryProducts(prev => new Map(prev).set(subcategoryId, products));
    } catch (error) {
      console.error(`Error loading products for subcategory ${subcategoryId}:`, error);
    } finally {
      setLoadingProducts(prev => {
        const newSet = new Set(prev);
        newSet.delete(subcategoryId);
        return newSet;
      });
    }
  };

  // Removed update functions - subcategories don't have prices to update

  const [isApplyingPrices, setIsApplyingPrices] = useState(false);
  const [applyingToSubcategory, setApplyingToSubcategory] = useState<string | null>(null);
  const [isApplyingAllPrices, setIsApplyingAllPrices] = useState(false);
  const [confirmApplyAllDialogOpen, setConfirmApplyAllDialogOpen] = useState(false);

  const handleApplyPriceToProducts = async (subcategoryId: string, finalPrice: number) => {
    // Get the calculation data to find baseGrams
    const calc = calculatedSubcategories.find(c => c.id === subcategoryId);
    if (!calc) {
      alert("Error: No se pudo encontrar la información de cálculo.");
      return;
    }

    if (!(parameters.quotation > 0)) {
      alert("Error: La cotización del oro debe ser mayor a 0 para aplicar precios.");
      return;
    }

    // Para Broquel: las tallas guardan PIEZAS en `weight`, así que la base se expresa en piezas
    // (misma unidad que product_sizes.weight) y cada talla se calcula con la fórmula completa.
    const basePieces = parameters.pz;
    if (!basePieces || basePieces <= 0) {
      alert("Error: Las piezas base (PZ) deben ser mayores a 0.");
      return;
    }

    if (!confirm(`¿Estás seguro de aplicar el precio ${formatMXN(finalPrice)} (base: ${basePieces} pz de ${calc.goldGrams} gr c/u) a todos los productos con esta subcategoría? El precio de cada talla se calculará con la fórmula completa según sus piezas.`)) {
      return;
    }

    setIsApplyingPrices(true);
    setApplyingToSubcategory(subcategoryId);

    try {
      // Obtener todos los productos con esta subcategoría
      const productIds = await getProductsByInternalSubcategory(subcategoryId);
      
      if (productIds.length === 0) {
        alert("No hay productos con esta subcategoría para actualizar.");
        return;
      }

      // Actualizar precios base y calcular el precio de cada talla con la fórmula completa según sus piezas
      const priceUpdates = productIds.map(id => ({
        id,
        price: finalPrice,
        baseGrams: basePieces,
        getSizePrice: (pieces: number) => getSizePriceForCalc(calc, pieces),
      }));

      const results = await updateMultipleProductPrices(priceUpdates);
      await reloadProductsForSubcategory(subcategoryId);

      if (results.failed.length > 0) {
        alert(
          `Se actualizaron ${results.successful.length} productos correctamente. ${results.failed.length} productos fallaron.\n\n${results.failed.map(f => `- ${f.error}`).join('\n')}`
        );
      } else {
        alert(
          `¡Éxito! Se actualizaron ${results.successful.length} productos correctamente. Los precios de las tallas se calcularon con la fórmula completa según sus piezas.`
        );
      }
    } catch (error) {
      console.error("Error applying prices to products:", error);
      alert("Error al aplicar los precios. Por favor intenta de nuevo.");
    } finally {
      setIsApplyingPrices(false);
      setApplyingToSubcategory(null);
    }
  };

  const handleApplyAllPrices = async () => {
    if (!(parameters.quotation > 0)) {
      alert("Error: La cotización del oro debe ser mayor a 0 para aplicar precios.");
      return;
    }
    setConfirmApplyAllDialogOpen(true);
  };

  const confirmApplyAllPrices = async () => {
    setConfirmApplyAllDialogOpen(false);
    if (!(parameters.quotation > 0)) {
      alert("Error: La cotización del oro debe ser mayor a 0 para aplicar precios.");
      return;
    }
    setIsApplyingAllPrices(true);

    try {
      let totalSuccessful = 0;
      let totalFailed = 0;
      const failedSubcategories: Array<{ name: string; error: string }> = [];

      // Iterar sobre todas las subcategorías calculadas
      for (const calc of calculatedSubcategories) {
        // Para Broquel: la base se expresa en piezas (misma unidad que product_sizes.weight)
        const basePieces = parameters.pz;
        if (!basePieces || basePieces <= 0) {
          failedSubcategories.push({
            name: calc.name,
            error: "Piezas base inválidas",
          });
          totalFailed++;
          continue;
        }

        try {
          // Obtener todos los productos con esta subcategoría
          const productIds = await getProductsByInternalSubcategory(calc.id);

          if (productIds.length === 0) {
            continue; // No hay productos, continuar con la siguiente
          }

          // Actualizar precios base y calcular el precio de cada talla con la fórmula completa según sus piezas
          const priceUpdates = productIds.map(id => ({
            id,
            price: calc.finalPrice,
            baseGrams: basePieces,
            getSizePrice: (pieces: number) => getSizePriceForCalc(calc, pieces),
          }));

          const results = await updateMultipleProductPrices(priceUpdates);
          await reloadProductsForSubcategory(calc.id);
          totalSuccessful += results.successful.length;
          totalFailed += results.failed.length;

          // Agregar fallos a la lista
          results.failed.forEach(failed => {
            failedSubcategories.push({
              name: calc.name,
              error: failed.error,
            });
          });
        } catch (error) {
          console.error(`Error applying prices for subcategory ${calc.name}:`, error);
          failedSubcategories.push({
            name: calc.name,
            error: error instanceof Error ? error.message : "Error desconocido",
          });
          totalFailed++;
        }
      }

      // Mostrar resultados
      if (totalFailed > 0) {
        alert(
          `Se actualizaron ${totalSuccessful} productos correctamente. ${totalFailed} productos fallaron.\n\nSubcategorías con errores:\n${failedSubcategories.map(f => `- ${f.name}: ${f.error}`).join('\n')}`
        );
      } else {
        alert(
          `¡Éxito! Se actualizaron ${totalSuccessful} productos correctamente en todas las subcategorías. Los precios de las tallas se calcularon con la fórmula completa según sus piezas.`
        );
      }
    } catch (error) {
      console.error("Error applying all prices:", error);
      alert("Error al aplicar los precios. Por favor intenta de nuevo.");
    } finally {
      setIsApplyingAllPrices(false);
    }
  };

  // Removed update functions - subcategories don't have prices to update

  // Estado solo de la vista: modelos abiertos y diálogo del cálculo paso a paso
  const [openSubs, setOpenSubs] = useState<Set<string>>(new Set());
  const [stepsFor, setStepsFor] = useState<string | null>(null);

  if (isLoading) {
    return <PanelLoading text="Cargando calculadora de broqueles…" />;
  }

  const selectedSubcategory = selectedSubcategoryId
    ? calculatedSubcategories.find((p) => p.id === selectedSubcategoryId)
    : null;

  const selectedSubcategoryOriginal = selectedSubcategoryId
    ? subcategories.find((s) => s.id === selectedSubcategoryId)
    : null;

  const stepsCalc = stepsFor ? calculatedSubcategories.find((c) => c.id === stepsFor) : null;

  const toggleSub = (id: string) =>
    setOpenSubs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="c-precios pn-stack">
      <PanelHead
        back={<Link href="/admin/calculadora-precios">← Calculadoras</Link>}
        title="Calculadora de broqueles"
        sub="Precio final de cada modelo de broquel con la fórmula del Excel de costos."
        actions={
          <>
            {!isUnlocked && (
              <button type="button" className="btn btn-line" onClick={() => setUnlockDialogOpen(true)}>
                <Lock className="h-4 w-4" aria-hidden="true" />
                Desbloquear campos
              </button>
            )}
            <button type="button" className="btn btn-line" onClick={() => setSettingsOpen(true)}>
              <Settings className="h-4 w-4" aria-hidden="true" />
              Parámetros
            </button>
            <button
              type="button"
              className="btn btn-pri"
              onClick={handleApplyAllPrices}
              disabled={isApplyingAllPrices || calculatedSubcategories.length === 0 || !(parameters.quotation > 0)}
            >
              {isApplyingAllPrices ? (
                <>
                  <Spinner />
                  Aplicando a todos…
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  Aplicar a todos
                </>
              )}
            </button>
          </>
        }
      />

      {/* Desbloqueo de campos */}
      {!isUnlocked && (
        <PanelDialog
          open={unlockDialogOpen}
          onOpenChange={setUnlockDialogOpen}
          size="sm"
          title="Desbloquear campos de edición"
          description="Ingresa el código para habilitar la edición de todos los campos."
          footer={
            <button type="button" className="btn btn-pri" onClick={handleUnlockSubmit}>
              Desbloquear
            </button>
          }
        >
          <Field label="Código de desbloqueo" htmlFor="unlockCode">
            <input
              id="unlockCode"
              className="in"
              type="password"
              autoComplete="off"
              value={unlockCode}
              onChange={(e) => setUnlockCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  handleUnlockSubmit();
                }
              }}
              placeholder="Ingresa el código"
            />
          </Field>
        </PanelDialog>
      )}

      {/* Parámetros globales */}
      <PanelDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        title="Parámetros de cálculo"
        description="Ajusta los parámetros globales para el cálculo de precios por broquel."
      >
        <div className="pn-form">
          <Field label="Cotización (MXN)" htmlFor="quotation" className="pn-span">
            <input
              id="quotation"
              className="in"
              type="number"
              step="0.01"
              value={parameters.quotation || ""}
              onChange={(e) => handleParameterChange("quotation", e.target.value)}
            />
          </Field>
          <Field label="Utilidad (%)" htmlFor="profitMargin">
            <input
              id="profitMargin"
              className="in"
              type="number"
              step="0.01"
              value={toPercent(parameters.profitMargin)}
              onChange={(e) => handleParameterChange("profitMargin", percentInputToDecimal(e.target.value))}
              disabled={!isUnlocked}
            />
          </Field>
          <Field label="IVA (%)" htmlFor="vat">
            <input
              id="vat"
              className="in"
              type="number"
              step="0.01"
              value={toPercent(parameters.vat)}
              onChange={(e) => handleParameterChange("vat", percentInputToDecimal(e.target.value))}
              disabled={!isUnlocked}
            />
          </Field>
          <Field label="Stripe (%)" htmlFor="stripePercentage">
            <input
              id="stripePercentage"
              className="in"
              type="number"
              step="0.01"
              value={toPercent(parameters.stripePercentage)}
              onChange={(e) => handleParameterChange("stripePercentage", percentInputToDecimal(e.target.value))}
              disabled={!isUnlocked}
            />
          </Field>
          <Field label="Comisión fija Stripe (MXN)" htmlFor="stripeFixedFee">
            <input
              id="stripeFixedFee"
              className="in"
              type="number"
              step="0.01"
              value={parameters.stripeFixedFee}
              onChange={(e) => handleParameterChange("stripeFixedFee", e.target.value)}
              disabled={!isUnlocked}
            />
          </Field>
          <Field label="PZ (piezas base)" htmlFor="pz">
            <input
              id="pz"
              className="in"
              type="number"
              step="1"
              min="1"
              value={parameters.pz}
              onChange={(e) => handleParameterChange("pz", e.target.value)}
              disabled={!isUnlocked}
            />
          </Field>
          <Field label="Comisión de venta por pieza (MXN)" htmlFor="salesCommission">
            <input
              id="salesCommission"
              className="in"
              type="number"
              step="0.01"
              value={parameters.salesCommission}
              onChange={(e) => handleParameterChange("salesCommission", e.target.value)}
              disabled={!isUnlocked}
            />
          </Field>
        </div>
        <p className="pn-hint" style={{ marginTop: 12 }}>
          Estos parámetros se aplican a todos los modelos de broquel. El envío ya no se incluye en el precio: se cobra
          aparte al cliente.{!isUnlocked && " Desbloquea los campos para editar todo excepto la cotización."}
        </p>
      </PanelDialog>

      {/* Parámetros actuales */}
      <PanelCard
        title={
          <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            Parámetros actuales
            <Pill tone={isUnlocked ? "ok" : "warn"}>{isUnlocked ? "Campos desbloqueados" : "Campos bloqueados"}</Pill>
          </span>
        }
        sub="Valores utilizados para calcular los precios finales."
        actions={
          <button type="button" className="btn btn-line btn-sm" onClick={() => setSettingsOpen(true)}>
            Editar parámetros
          </button>
        }
      >
        <div className="pn-pvgrid">
          <div className="pv">
            <span>Cotización</span>
            <b>{formatMXN(parameters.quotation)}</b>
          </div>
          <div className="pv">
            <span>Utilidad</span>
            <b>{(parameters.profitMargin * 100).toFixed(1)}%</b>
          </div>
          <div className="pv">
            <span>IVA</span>
            <b>{(parameters.vat * 100).toFixed(1)}%</b>
          </div>
          <div className="pv">
            <span>Stripe %</span>
            <b>{(parameters.stripePercentage * 100).toFixed(2)}%</b>
          </div>
          <div className="pv">
            <span>Stripe fija</span>
            <b>{formatMXN(parameters.stripeFixedFee)}</b>
          </div>
          <div className="pv">
            <span>PZ</span>
            <b>{parameters.pz}</b>
          </div>
          <div className="pv">
            <span>Comisión de venta</span>
            <b>{formatMXN(parameters.salesCommission)}</b>
          </div>
        </div>
      </PanelCard>

      {/* Fórmula de cálculo */}
      <Disclosure title="Fórmula de cálculo: broquel" meta="Así se calcula el precio final de cada modelo">
        <div className="pn-stack" style={{ paddingTop: 10 }}>
          <div>
            <h3 className="pn-h3">Precio final =</h3>
            <p className="pn-formula">
              ((((Cotización × Kilataje / 24 × Oro) × (1 + Merma) + Mano de obra + Piedra) × PZ) × (1 + Utilidad) + (PZ ×
              Comisión de venta)) × (1 + IVA) × (1 + Stripe %) + Stripe fijo
            </p>
          </div>
          <div>
            <h3 className="pn-h3">Desglose de componentes</h3>
            <ul className="pn-fxlist">
              <li><b>Costo oro:</b> Cotización × (Kilataje / 24) × Oro (grs)</li>
              <li><b>Costo oro con merma:</b> Costo oro × (1 + Merma %)</li>
              <li><b>Costo broquel:</b> (Costo oro con merma + Mano de obra + Piedra) × PZ</li>
              <li><b>Costo comisión:</b> PZ × Comisión de venta</li>
              <li><b>Envío:</b> ya no se incluye; se cobra aparte al cliente</li>
            </ul>
          </div>
          <div className="pn-alert">
            <span>
              <strong>Nota importante:</strong> Las comisiones de Stripe ({(parameters.stripePercentage * 100).toFixed(2)}% +{" "}
              {formatMXN(parameters.stripeFixedFee)}) sí se incluyen en el precio final calculado. El cliente verá este
              precio final en el sitio web y no habrá cargos adicionales en el checkout.
            </span>
          </div>
          <div className="pn-form">
            <div className="pn-box">
              <h3 className="pn-h3">Costos por modelo</h3>
              <div className="pn-tags">
                {["Oro (grs)", "Kilataje", "Merma %", "Mano de obra", "Piedra"].map((t) => (
                  <Pill key={t} tone="org">{t}</Pill>
                ))}
              </div>
            </div>
            <div className="pn-box">
              <h3 className="pn-h3">Parámetros globales</h3>
              <div className="pn-tags">
                {["Cotización", "Utilidad (%)", "IVA (%)", "Stripe (%)", "Stripe fijo", "PZ (piezas)", "Comisión de venta"].map((t) => (
                  <Pill key={t} tone="ok">{t}</Pill>
                ))}
              </div>
            </div>
          </div>
          <p className="pn-note" style={{ fontSize: 13, color: "#4A433A" }}>
            <strong>Diferencia con gramo:</strong> la fórmula de broquel considera el <strong>kilataje</strong> (pureza del
            oro) y aplica una <strong>merma</strong> al costo del oro. Además, los cálculos se multiplican por el número de{" "}
            <strong>piezas (PZ)</strong> del producto.
          </p>
        </div>
      </Disclosure>

      {/* Tabla de costos por modelo con carga desde Excel */}
      <BroquelCostsPanel models={brokerModels} parameters={parameters} onImported={loadProducts} />

      {/* Modelos con su desglose */}
      <PanelCard
        title="Modelos y precio final"
        sub={`${calculatedSubcategories.length} subcategoría(s) con cálculo de precio final. Abre un modelo para ver sus costos, desglose y productos.`}
      >
        {calculatedSubcategories.length === 0 ? (
          <EmptyState title="No hay subcategorías para calcular">
            Agrega modelos en Categorías internas o súbelos con el Excel de costos.
          </EmptyState>
        ) : (
          <div>
            {calculatedSubcategories.map((calc) => {
              const subcategory = subcategories.find((s) => s.id === calc.id);
              const products = subcategoryProducts.get(calc.id) || [];
              const isLoadingProductsForThis = loadingProducts.has(calc.id);
              const isOpen = openSubs.has(calc.id);
              const panelId = `sub-panel-${calc.id}`;

              return (
                <div key={calc.id} className="pn-acc" data-sub={calc.id}>
                  <div className="pn-accrow">
                    <button
                      type="button"
                      className="pn-accbtn"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => {
                        toggleSub(calc.id);
                        loadProductsForSubcategory(calc.id);
                      }}
                    >
                      <svg className="pn-acc-i" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M6 9l6 6 6-6" />
                      </svg>
                      <span style={{ minWidth: 0 }}>
                        <span className="pn-accname">
                          {subcategory?.special_code ? (
                            <>
                              {subcategory.special_code}
                              <span className="pn-muted"> - {calc.name}</span>
                            </>
                          ) : (
                            calc.name
                          )}
                        </span>
                        <span className="pn-accmeta">
                          <span>Oro: {calc.goldGrams}g</span>
                          <span>
                            Costo broquel: <b>{formatMXN(calc.broquelCost)}</b>
                          </span>
                          <span>
                            Precio final: <b className="pn-final">{formatMXN(calc.finalPrice)}</b>
                          </span>
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      onClick={() => handleApplyPriceToProducts(calc.id, calc.finalPrice)}
                      disabled={isApplyingPrices || applyingToSubcategory === calc.id || !(parameters.quotation > 0)}
                      aria-label={`Aplicar precio a los productos de ${subcategory?.special_code || calc.name}`}
                    >
                      {isApplyingPrices && applyingToSubcategory === calc.id ? (
                        <>
                          <Spinner size={12} />
                          Aplicando…
                        </>
                      ) : (
                        <>
                          <Save className="h-3.5 w-3.5" aria-hidden="true" />
                          Aplicar
                        </>
                      )}
                    </button>
                  </div>
                  {isOpen && (
                    <div id={panelId} className="pn-acc-b">
                      <div className="pn-cols" style={{ paddingTop: 12 }}>
                        <div className="pn-main pn-stack">
                          {/* Variables de entrada */}
                          <div>
                            <h3 className="pn-h3">Variables de cálculo</h3>
                            <div className="pn-subfields">
                              <Field label="Oro (grs)" htmlFor={`goldGrams-${calc.id}`}>
                                <input
                                  id={`goldGrams-${calc.id}`}
                                  className="in"
                                  type="number"
                                  step="0.001"
                                  value={calc.goldGrams}
                                  onChange={(e) => handleSubcategoryDataChange(calc.id, "goldGrams", e.target.value)}
                                />
                              </Field>
                              <Field label="Kilataje" htmlFor={`carats-${calc.id}`}>
                                <input
                                  id={`carats-${calc.id}`}
                                  className="in"
                                  type="number"
                                  step="1"
                                  value={calc.carats}
                                  onChange={(e) => handleSubcategoryDataChange(calc.id, "carats", e.target.value)}
                                  disabled={!isUnlocked}
                                />
                              </Field>
                              <Field label="Merma %" htmlFor={`merma-${calc.id}`}>
                                <input
                                  id={`merma-${calc.id}`}
                                  className="in"
                                  type="number"
                                  step="0.01"
                                  value={calc.merma}
                                  onChange={(e) => handleSubcategoryDataChange(calc.id, "merma", e.target.value)}
                                  disabled={!isUnlocked}
                                />
                              </Field>
                              <Field label="Mano de obra" htmlFor={`laborCost-${calc.id}`}>
                                <input
                                  id={`laborCost-${calc.id}`}
                                  className="in"
                                  type="number"
                                  step="0.01"
                                  value={calc.laborCost}
                                  onChange={(e) => handleSubcategoryDataChange(calc.id, "laborCost", e.target.value)}
                                  disabled={!isUnlocked}
                                />
                              </Field>
                              <Field label="Piedra" htmlFor={`stoneCost-${calc.id}`}>
                                <input
                                  id={`stoneCost-${calc.id}`}
                                  className="in"
                                  type="number"
                                  step="0.01"
                                  value={calc.stoneCost}
                                  onChange={(e) => handleSubcategoryDataChange(calc.id, "stoneCost", e.target.value)}
                                  disabled={!isUnlocked}
                                />
                              </Field>
                            </div>
                          </div>

                          {/* Productos relacionados */}
                          <div>
                            <h3 className="pn-h3">Productos relacionados</h3>
                            {isLoadingProductsForThis ? (
                              <p className="pn-note" role="status" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <Spinner />
                                Cargando productos…
                              </p>
                            ) : products.length === 0 ? (
                              <p className="pn-note">No hay productos con esta subcategoría.</p>
                            ) : (
                              <div>
                                {products.map((product) => (
                                  <div key={product.id} className="pn-prod">
                                    {product.primary_image && (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img src={product.primary_image} alt={product.name} />
                                    )}
                                    <div className="pn-prod-b">
                                      <strong>{product.name}</strong>
                                      <span className="pn-note">Material: {product.material}</span>
                                      <span className="pn-prod-p">
                                        <span>
                                          Precio actual: <b>{getCurrentPriceLabel(product)}</b>
                                        </span>
                                        <span>
                                          Nuevo precio: <b style={{ color: "#3F5A48" }}>{getNewPriceLabel(product, calc)}</b>
                                        </span>
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      className="btn btn-line btn-sm"
                                      onClick={() => setStepsFor(calc.id)}
                                      aria-label={`Ver cálculo paso a paso de ${product.name}`}
                                    >
                                      Ver cálculo
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Desglose de costos */}
                        <div className="pn-aside pn-box gold">
                          <div className="eyebrow">Desglose</div>
                          <div style={{ marginTop: 6 }}>
                            <div className="pn-line">
                              <span>Costo broquel</span>
                              <span>{formatMXN(calc.broquelCost)}</span>
                            </div>
                            <div className="pn-line">
                              <span>+ Utilidad</span>
                              <span>{formatMXN(calc.subtotalWithProfit)}</span>
                            </div>
                            <div className="pn-line">
                              <span>+ IVA</span>
                              <span>{formatMXN(calc.subtotalWithVat)}</span>
                            </div>
                            <div className="pn-line">
                              <span>+ Stripe %</span>
                              <span>{formatMXN(calc.subtotalWithStripe)}</span>
                            </div>
                          </div>
                          <div className="pn-total">
                            <span>Precio final</span>
                            <b>{formatMXN(calc.finalPrice)}</b>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </PanelCard>

      {/* Cálculo paso a paso de un modelo */}
      <PanelDialog
        open={!!stepsCalc}
        onOpenChange={(open) => !open && setStepsFor(null)}
        title="Cómo se calculó el precio paso a paso"
        description={stepsCalc ? stepsCalc.name : undefined}
      >
        {stepsCalc &&
          (() => {
            const calc = stepsCalc;
            // Calcular valores intermedios para el desglose
            const goldCostPerPiece = calc.goldCost;
            const mermaDecimal = calc.merma / 100;
            const goldCostWithMermaPerPiece = calc.goldCostWithMerma;
            const subtotalBeforeProfitPerPiece = goldCostWithMermaPerPiece + calc.laborCost + calc.stoneCost;
            const subtotalByPieces = calc.broquelCost;
            const commissionCost = calc.commissionCost;
            const subtotalWithCommission = calc.subtotalWithProfit + commissionCost;
            const stripePercentage = parameters.stripePercentage;
            const stripeFixedFee = parameters.stripeFixedFee;

            return (
              <ol className="pn-steps">
                <li className="pn-step">
                  <h3>Paso 1: ¿Cuánto cuesta el oro por cada pieza?</h3>
                  <p>El precio del oro es {formatMXN(parameters?.quotation || 0)} por gramo</p>
                  <p>
                    Este producto es de {calc.carats} kilates (eso es {calc.carats}/24 = {(calc.carats / 24).toFixed(4)} del
                    oro puro)
                  </p>
                  <p>Cada pieza tiene {calc.goldGrams} gramos de oro</p>
                  <p className="pn-calc">
                    {formatMXN(parameters?.quotation || 0)} × ({calc.carats} ÷ 24) × {calc.goldGrams} = {formatMXN(goldCostPerPiece)}
                  </p>
                  <p className="pn-fx">Fórmula: (Cotización × (Kilataje ÷ 24) × Oro(gr))</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 2: Agregamos la merma ({calc.merma}%)</h3>
                  <p>Cuando trabajamos el oro, siempre se pierde un poco (eso es la merma)</p>
                  <p>Agregamos {calc.merma}% al costo del oro</p>
                  <p className="pn-calc">
                    {formatMXN(goldCostPerPiece)} × {(1 + mermaDecimal).toFixed(2)} = {formatMXN(goldCostWithMermaPerPiece)}
                  </p>
                  <p className="pn-fx">Fórmula: (Costo oro × (1 + Merma%))</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 3: Agregamos la mano de obra y las piedras (por pieza)</h3>
                  <p>Costo del oro con merma: {formatMXN(goldCostWithMermaPerPiece)}</p>
                  <p>Mano de obra: {formatMXN(calc.laborCost)}</p>
                  <p>Piedras: {formatMXN(calc.stoneCost)}</p>
                  <p className="pn-calc">
                    {formatMXN(goldCostWithMermaPerPiece)} + {formatMXN(calc.laborCost)} + {formatMXN(calc.stoneCost)} ={" "}
                    {formatMXN(subtotalBeforeProfitPerPiece)}
                  </p>
                  <p className="pn-fx">Fórmula: (Costo oro con merma + Mano de obra + Piedra)</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 4: Costo broquel (multiplicamos por el número de piezas)</h3>
                  <p>Cada pieza cuesta: {formatMXN(subtotalBeforeProfitPerPiece)}</p>
                  <p>
                    Este producto tiene {calc.pz} pieza{calc.pz !== 1 ? "s" : ""}
                  </p>
                  <p className="pn-calc">
                    {formatMXN(subtotalBeforeProfitPerPiece)} × {calc.pz} = {formatMXN(subtotalByPieces)}
                  </p>
                  <p className="pn-fx">Fórmula: (Subtotal por pieza × Piezas)</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 5: Agregamos la ganancia ({toPercent(parameters?.profitMargin || 0)}%)</h3>
                  <p>Tomamos el subtotal anterior y le agregamos {toPercent(parameters?.profitMargin || 0)}% de ganancia</p>
                  <p className="pn-calc">
                    {formatMXN(subtotalByPieces)} × {(1 + (parameters?.profitMargin || 0)).toFixed(2)} ={" "}
                    {formatMXN(calc.subtotalWithProfit)}
                  </p>
                  <p className="pn-fx">Fórmula: (Subtotal por piezas × (1 + Utilidad%))</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 6: Agregamos la comisión de venta</h3>
                  <p>Por cada pieza cobramos {formatMXN(parameters.salesCommission)} de comisión</p>
                  <p>
                    Este producto tiene {calc.pz} pieza{calc.pz !== 1 ? "s" : ""}
                  </p>
                  <p className="pn-calc">
                    {calc.pz} × {formatMXN(parameters.salesCommission)} = {formatMXN(commissionCost)}
                  </p>
                  <p className="pn-fx">Fórmula: (Piezas × Comisión de venta)</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 7: Sumamos la comisión al subtotal</h3>
                  <p>Subtotal con ganancia: {formatMXN(calc.subtotalWithProfit)}</p>
                  <p>Comisión de venta: {formatMXN(commissionCost)}</p>
                  <p className="pn-calc">
                    {formatMXN(calc.subtotalWithProfit)} + {formatMXN(commissionCost)} = {formatMXN(subtotalWithCommission)}
                  </p>
                  <p className="pn-fx">Fórmula: (Subtotal con utilidad + Comisión de venta)</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 8: Agregamos el IVA ({toPercent(parameters?.vat || 0)}%)</h3>
                  <p>El gobierno cobra {toPercent(parameters?.vat || 0)}% de impuesto</p>
                  <p>Multiplicamos el subtotal anterior por {(1 + (parameters?.vat || 0)).toFixed(2)}</p>
                  <p className="pn-calc">
                    {formatMXN(subtotalWithCommission)} × {(1 + (parameters?.vat || 0)).toFixed(2)} ={" "}
                    {formatMXN(calc.subtotalWithVat)}
                  </p>
                  <p className="pn-fx">Fórmula: (Subtotal con comisión × (1 + IVA%))</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 9: Agregamos la comisión de Stripe</h3>
                  <p>
                    Stripe cobra {toPercent(parameters?.stripePercentage || 0)}% más {formatMXN(parameters?.stripeFixedFee || 0)}{" "}
                    fijos
                  </p>
                  <p>Primero multiplicamos por {(1 + stripePercentage).toFixed(4)}</p>
                  <p>Luego sumamos {formatMXN(stripeFixedFee)}</p>
                  <p className="pn-calc">
                    ({formatMXN(calc.subtotalWithVat)} × {(1 + stripePercentage).toFixed(4)}) + {formatMXN(stripeFixedFee)} ={" "}
                    {formatMXN(calc.finalPrice)}
                  </p>
                  <p className="pn-fx">Fórmula: ((Subtotal con IVA × (1 + Stripe%)) + Stripe fijo)</p>
                </li>
                <li className="pn-total">
                  <span>Precio final que paga el cliente</span>
                  <b>{formatMXN(calc.finalPrice)}</b>
                </li>
              </ol>
            );
          })()}
      </PanelDialog>

      {/* Confirmación individual (solo cálculo) */}
      <PanelDialog
        open={confirmDialogOpen}
        onOpenChange={setConfirmDialogOpen}
        size="sm"
        title="Confirmar actualización de precio"
        footer={
          <>
            <button type="button" className="btn btn-line" onClick={() => setConfirmDialogOpen(false)}>
              Cancelar
            </button>
            <button type="button" className="btn btn-pri" disabled>
              Solo cálculo
            </button>
          </>
        }
      >
        {selectedSubcategory && (
          <>
            <p>
              Precio calculado para{" "}
              <strong>
                {selectedSubcategoryOriginal?.special_code ? (
                  <>
                    <span>{selectedSubcategoryOriginal.special_code}</span>
                    <span className="pn-muted"> - {selectedSubcategory?.name || ""}</span>
                  </>
                ) : (
                  selectedSubcategory?.name || ""
                )}
              </strong>
            </p>
            <dl className="pn-kv">
              <dt>Precio calculado</dt>
              <dd>{formatMXN(selectedSubcategory.finalPrice)}</dd>
            </dl>
          </>
        )}
      </PanelDialog>

      {/* Confirmación masiva (solo cálculo) */}
      <PanelDialog
        open={confirmAllDialogOpen}
        onOpenChange={setConfirmAllDialogOpen}
        size="sm"
        title="Confirmar actualización masiva"
        footer={
          <>
            <button type="button" className="btn btn-line" onClick={() => setConfirmAllDialogOpen(false)}>
              Cancelar
            </button>
            <button type="button" className="btn btn-pri" disabled>
              Solo cálculo
            </button>
          </>
        }
      >
        <p>
          ¿Estás seguro de que deseas actualizar los precios de <strong>{calculatedSubcategories.length} subcategoría(s)</strong>?
        </p>
        <div className="pn-alert">
          Esta acción actualizará todos los precios de las subcategorías en la base de datos según los cálculos actuales.
          Esta acción no se puede deshacer.
        </div>
      </PanelDialog>

      {/* Aplicar precios a todos */}
      <ConfirmDialog
        open={confirmApplyAllDialogOpen}
        onOpenChange={setConfirmApplyAllDialogOpen}
        tone="primary"
        title="Aplicar precios a todos"
        confirmLabel="Aplicar a todos"
        onConfirm={confirmApplyAllPrices}
      >
        <p>
          ¿Estás seguro de que deseas aplicar los precios finales calculados a todos los productos de{" "}
          <strong>{calculatedSubcategories.length} subcategoría(s)</strong>?
        </p>
        <p style={{ fontWeight: 600 }}>Esta acción:</p>
        <ul style={{ margin: "0 0 10px", paddingLeft: 18, listStyle: "disc" }}>
          <li>Actualizará el precio base de todos los productos</li>
          <li>Calculará el precio de cada talla con la fórmula completa según sus piezas</li>
          <li>Aplicará los precios según los cálculos actuales de cada subcategoría</li>
        </ul>
        <div className="pn-alert">
          Esta acción no se puede deshacer. Asegúrate de que los cálculos sean correctos antes de continuar.
        </div>
      </ConfirmDialog>
    </div>
  );
}
