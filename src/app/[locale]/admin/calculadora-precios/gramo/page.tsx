"use client";

// Calculadora de precios por gramo con el diseño del panel (Panel.dc.html,
// sección Precios): parámetros actuales, fórmula y subcategorías con su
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
import { updateMultipleProductPrices, getProductsWithDetailsBySubcategory } from "@/lib/supabase/products";
import type { ProductListItem } from "@/types/product";
import {
  getPricingParameters,
  updatePricingParameters,
  getAllSubcategoryPricing,
  upsertSubcategoryPricing,
  calculateGramoPrice,
  DEFAULT_SUBCATEGORY_GRAMO_PRICING,
  type SubcategoryPricingData,
} from "@/lib/supabase/pricing";
import type {
  PricingParameters,
  ProductPricingData,
  ProductPricingCalculation,
} from "@/types/pricing";

export default function PriceCalculatorPage() {
  const [subcategories, setSubcategories] = useState<InternalSubcategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmDialogOpen, setConfirmDialogOpen] = useState(false);
  const [confirmAllDialogOpen, setConfirmAllDialogOpen] = useState(false);
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState<string | null>(null);
  const [updatingSubcategories, setUpdatingSubcategories] = useState<Set<string>>(new Set());
  const [isUpdatingAll, setIsUpdatingAll] = useState(false);
  const [isSavingParameters, setIsSavingParameters] = useState(false);
  const [isSavingSubcategoryData, setIsSavingSubcategoryData] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const [unlockCode, setUnlockCode] = useState("");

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

  // Pricing parameters - default values
  const [parameters, setParameters] = useState<PricingParameters>({
    goldQuotation: 1500, // Gold price per gram in MXN
    profitMargin: 0.3, // 30% profit
    vat: 0.16, // 16% VAT
    stripePercentage: 0.036, // 3.6% Stripe commission
    stripeFixedFee: 3, // $3 MXN Stripe fixed fee
  });

  // Subcategory pricing data with calculation values
  const [subcategoryPricingData, setSubcategoryPricingData] = useState<
    Map<string, Partial<ProductPricingData>>
  >(new Map());

  useEffect(() => {
    const loadData = async () => {
      setIsLoading(true);
      try {
        // Load pricing parameters from database
        const params = await getPricingParameters();
        if (params) {
          setParameters(params);
        }

        // Obtener subcategorías de la categoría interna "Gramo"
        const subcategoriesData = await getInternalSubcategoriesByCategoryName("Gramo");
        setSubcategories(subcategoriesData);

        // Load saved pricing data from database
        const savedPricingData = await getAllSubcategoryPricing();
      
        // Initialize pricing data for all subcategories with default values or saved data
        const defaults = { ...DEFAULT_SUBCATEGORY_GRAMO_PRICING };
      
        const pricingMap = new Map<string, Partial<ProductPricingData>>();
        subcategoriesData.forEach((subcategory) => {
          // Use saved data if available, otherwise use defaults
          const saved = savedPricingData.get(subcategory.id);
          pricingMap.set(subcategory.id, saved || defaults);
        });
        setSubcategoryPricingData(pricingMap);
      } catch (error) {
        console.error("Error loading data:", error);
        alert("Error al cargar los datos. Por favor recarga la página.");
      } finally {
        setIsLoading(false);
      }
    };

    loadData();
  }, []);

  // Function to calculate final price of a subcategory
  const calculateSubcategoryPrice = (
    subcategory: InternalSubcategory,
    pricingData: Partial<ProductPricingData>
  ): ProductPricingCalculation | null => {
    // Default values if not defined - use nullish coalescing to preserve 0 values
    const goldGrams = pricingData.goldGrams ?? 5;
    const factor = pricingData.factor ?? 0.442;
    const laborCost = pricingData.laborCost ?? 15;
    const stoneCost = pricingData.stoneCost ?? 0;
    const salesCommission = pricingData.salesCommission ?? 30;
    const shippingCost = pricingData.shippingCost ?? 800;

    // Formula: ((($H$2*D5*F5)+(D5*(H5+I5)))*(1+J5)+(D5*K5)+L5)*(1+M5)*(1+N5)+O5
    const goldCost = parameters.goldQuotation * goldGrams * factor;
    const materialsCost = goldGrams * (laborCost + stoneCost);
    const subtotalBeforeProfit = goldCost + materialsCost;
    const subtotalWithProfit =
      subtotalBeforeProfit * (1 + parameters.profitMargin);
    const commissionCost = goldGrams * salesCommission;
    const subtotalWithCommissions =
      subtotalWithProfit + commissionCost + shippingCost;
    const subtotalWithVat = subtotalWithCommissions * (1 + parameters.vat);

    // INCLUIR comisiones de Stripe en el precio final usando los parámetros guardados
    const stripePercentage = parameters.stripePercentage;
    const stripeFixedFee = parameters.stripeFixedFee;
    const finalPrice = (subtotalWithVat * (1 + stripePercentage)) + stripeFixedFee;

    return {
      id: subcategory.id,
      name: subcategory.name,
      goldGrams,
      factor,
      laborCost,
      stoneCost,
      salesCommission,
      shippingCost,
      material: "",
      stock: 0,
      category_name: "",
      primary_image: undefined,
      is_active: subcategory.is_active,
      goldCost,
      materialsCost,
      subtotalBeforeProfit,
      subtotalWithProfit,
      commissionCost,
      subtotalWithCommissions,
      subtotalWithVat,
      subtotalWithStripePercentage: subtotalWithVat * (1 + parameters.stripePercentage), // Solo para mostrar en la tabla
      finalPrice,
    };
  };

  // Calculate prices for all subcategories
  const calculatedSubcategories = useMemo(() => {
    return subcategories
      .map((subcategory) => {
        const pricingData = subcategoryPricingData.get(subcategory.id) || {};
        return calculateSubcategoryPrice(subcategory, pricingData);
      })
      .filter((calc) => calc !== null) as ProductPricingCalculation[];
  }, [subcategories, subcategoryPricingData, parameters]);

  const handleParameterChange = async (key: keyof PricingParameters, value: string) => {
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
      setIsSavingParameters(true);
      try {
        await updatePricingParameters(newParameters);
        // Don't update state after save - keep local state to prevent re-render and focus loss
      } catch (error) {
        console.error("Error saving pricing parameters:", error);
        alert("Error al guardar los parámetros. Se restauraron los valores guardados.");
        // Revert on error
        const params = await getPricingParameters();
        if (params) {
          setParameters(params);
        }
      } finally {
        setIsSavingParameters(false);
      }
    }, 800); // 800 ms debounce
  };

  // Datos de cálculo de una subcategoría, para evaluar la fórmula completa por talla
  const getPricingDataFromCalc = (calc: ProductPricingCalculation): SubcategoryPricingData => ({
    goldGrams: calc.goldGrams,
    factor: calc.factor,
    laborCost: calc.laborCost,
    stoneCost: calc.stoneCost,
    salesCommission: calc.salesCommission,
    shippingCost: calc.shippingCost,
  });

  // Precio de una talla según sus gramos usando la fórmula completa (igual que el formulario de productos)
  const getSizePriceForCalc = (calc: ProductPricingCalculation, weight: number): number =>
    calculateGramoPrice({ ...getPricingDataFromCalc(calc), goldGrams: weight }, parameters);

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
  const getNewPriceLabel = (product: ProductListItem, calc: ProductPricingCalculation): string =>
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
    key: keyof ProductPricingData,
    value: string
  ) => {
    const numValue = parseFloat(value) || 0;

    // Update local state
    setSubcategoryPricingData((prev) => {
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
          await upsertSubcategoryPricing(subcategoryId, {
            goldGrams: updatedData.goldGrams ?? 5,
            factor: updatedData.factor ?? 0.442,
            laborCost: updatedData.laborCost ?? 15,
            stoneCost: updatedData.stoneCost ?? 0,
            salesCommission: updatedData.salesCommission ?? 30,
            shippingCost: updatedData.shippingCost ?? 800,
          });
          saveTimeoutsRef.current.delete(subcategoryId);
        } catch (error) {
          console.error("Error saving subcategory pricing:", error);
          saveTimeoutsRef.current.delete(subcategoryId);
          alert("Error al guardar los datos de la subcategoría. Los cambios no se guardaron.");
        }
      }, 1000); // 1 second debounce
      
      saveTimeoutsRef.current.set(subcategoryId, timeout);
      
      return newMap;
    });
  };

  // Removed update functions - subcategories are for calculation only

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

    if (!(parameters.goldQuotation > 0)) {
      alert("Error: La cotización del oro debe ser mayor a 0 para aplicar precios.");
      return;
    }

    const baseGrams = calc.goldGrams;
    if (!baseGrams || baseGrams <= 0) {
      alert("Error: Los gramos base deben ser mayores a 0.");
      return;
    }

    if (!confirm(`¿Estás seguro de aplicar el precio ${formatMXN(finalPrice)} (base: ${baseGrams} gr) a todos los productos con esta subcategoría?`)) {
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

      // Actualizar precios base y calcular el precio de cada talla con la fórmula completa según sus gramos
      const priceUpdates = productIds.map(id => ({
        id,
        price: finalPrice,
        baseGrams: baseGrams,
        getSizePrice: (weight: number) => getSizePriceForCalc(calc, weight),
      }));

      const results = await updateMultipleProductPrices(priceUpdates);
      await reloadProductsForSubcategory(subcategoryId);

      if (results.failed.length > 0) {
        alert(
          `Se actualizaron ${results.successful.length} productos correctamente. ${results.failed.length} productos fallaron.\n\n${results.failed.map(f => `- ${f.error}`).join('\n')}`
        );
      } else {
        alert(
          `¡Éxito! Se actualizaron ${results.successful.length} productos correctamente. Los precios de las tallas se calcularon con la fórmula completa según sus gramos.`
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
    if (!(parameters.goldQuotation > 0)) {
      alert("Error: La cotización del oro debe ser mayor a 0 para aplicar precios.");
      return;
    }
    setConfirmApplyAllDialogOpen(true);
  };

  const confirmApplyAllPrices = async () => {
    setConfirmApplyAllDialogOpen(false);
    if (!(parameters.goldQuotation > 0)) {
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
        const baseGrams = calc.goldGrams;
        if (!baseGrams || baseGrams <= 0) {
          failedSubcategories.push({
            name: calc.name,
            error: "Gramos base inválidos",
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

          // Actualizar precios base y calcular el precio de cada talla con la fórmula completa según sus gramos
          const priceUpdates = productIds.map(id => ({
            id,
            price: calc.finalPrice,
            baseGrams: baseGrams,
            getSizePrice: (weight: number) => getSizePriceForCalc(calc, weight),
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
          `¡Éxito! Se actualizaron ${totalSuccessful} productos correctamente en todas las subcategorías. Los precios de las tallas se calcularon con la fórmula completa según sus gramos.`
        );
      }
    } catch (error) {
      console.error("Error applying all prices:", error);
      alert("Error al aplicar los precios. Por favor intenta de nuevo.");
    } finally {
      setIsApplyingAllPrices(false);
    }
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

  // Estado solo de la vista: subcategorías abiertas y diálogo del cálculo paso a paso
  const [openSubs, setOpenSubs] = useState<Set<string>>(new Set());
  const [stepsFor, setStepsFor] = useState<string | null>(null);

  if (isLoading) {
    return <PanelLoading text="Cargando calculadora por gramo…" />;
  }

  const selectedSubcategory = selectedSubcategoryId
    ? calculatedSubcategories.find((s) => s.id === selectedSubcategoryId)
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
        title="Calculadora por gramo"
        sub="Precio final de cada subcategoría con la fórmula de costos por gramo de oro."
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
              disabled={isApplyingAllPrices || calculatedSubcategories.length === 0 || !(parameters.goldQuotation > 0)}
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
        description="Ajusta los parámetros globales para el cálculo de precios."
      >
        <div className="pn-form">
          <Field label="Cotización del oro (MXN/gr)" htmlFor="goldQuotation">
            <input
              id="goldQuotation"
              className="in"
              type="number"
              step="0.01"
              value={parameters.goldQuotation || ""}
              onChange={(e) => handleParameterChange("goldQuotation", e.target.value)}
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
        </div>
        {!isUnlocked && (
          <p className="pn-hint" style={{ marginTop: 12 }}>
            Desbloquea los campos para editar todo excepto la cotización.
          </p>
        )}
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
            <span>Cotización oro</span>
            <b>{formatMXN(parameters.goldQuotation)}/gr</b>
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
        </div>
      </PanelCard>

      {/* Fórmula de cálculo */}
      <Disclosure title="Fórmula de cálculo: gramo" meta="Así se calcula el precio final de cada subcategoría">
        <div className="pn-stack" style={{ paddingTop: 10 }}>
          <div>
            <h3 className="pn-h3">Precio final =</h3>
            <p className="pn-formula">
              (((Cotización × Oro × Factor) + (Oro × (Mano de obra + Piedra))) × (1 + Utilidad) + (Oro × Comisión de venta) +
              Envío) × (1 + IVA) × (1 + Stripe %) + Stripe fijo
            </p>
          </div>
          <div>
            <h3 className="pn-h3">Desglose de componentes</h3>
            <ul className="pn-fxlist">
              <li><b>Costo oro:</b> Cotización × Oro (grs) × Factor</li>
              <li><b>Costo materiales:</b> Oro (grs) × (Mano de obra + Piedra)</li>
              <li><b>Costo comisión:</b> Oro (grs) × Comisión de venta</li>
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
              <h3 className="pn-h3">Variables por subcategoría</h3>
              <div className="pn-tags">
                {["Oro (grs)", "Factor", "Mano de obra", "Piedra", "Comisión", "Envío"].map((t) => (
                  <Pill key={t} tone="org">{t}</Pill>
                ))}
              </div>
            </div>
            <div className="pn-box">
              <h3 className="pn-h3">Parámetros globales</h3>
              <div className="pn-tags">
                {["Cotización del oro", "Utilidad (%)", "IVA (%)", "Stripe (%)", "Stripe fijo"].map((t) => (
                  <Pill key={t} tone="ok">{t}</Pill>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Disclosure>

      {/* Subcategorías con su desglose */}
      <PanelCard
        title="Subcategorías y precio final"
        sub={`${calculatedSubcategories.length} subcategoría(s) con cálculo de precio final. Abre una para ver sus costos, desglose y productos.`}
      >
        {calculatedSubcategories.length === 0 ? (
          <EmptyState title="No hay subcategorías para calcular">
            Agrega subcategorías a la categoría interna Gramo en Categorías internas.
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
                            Precio final: <b className="pn-final">{formatMXN(calc.finalPrice)}</b>
                          </span>
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      onClick={() => handleApplyPriceToProducts(calc.id, calc.finalPrice)}
                      disabled={isApplyingPrices || applyingToSubcategory === calc.id || !(parameters.goldQuotation > 0)}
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
                                  step="0.01"
                                  value={calc.goldGrams}
                                  onChange={(e) => handleSubcategoryDataChange(calc.id, "goldGrams", e.target.value)}
                                />
                              </Field>
                              <Field label="Factor" htmlFor={`factor-${calc.id}`}>
                                <input
                                  id={`factor-${calc.id}`}
                                  className="in"
                                  type="number"
                                  step="0.01"
                                  value={calc.factor}
                                  onChange={(e) => handleSubcategoryDataChange(calc.id, "factor", e.target.value)}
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
                              <Field label="Comisión" htmlFor={`salesCommission-${calc.id}`}>
                                <input
                                  id={`salesCommission-${calc.id}`}
                                  className="in"
                                  type="number"
                                  step="0.01"
                                  value={calc.salesCommission}
                                  onChange={(e) => handleSubcategoryDataChange(calc.id, "salesCommission", e.target.value)}
                                  disabled={!isUnlocked}
                                />
                              </Field>
                              <Field label="Envío" htmlFor={`shippingCost-${calc.id}`}>
                                <input
                                  id={`shippingCost-${calc.id}`}
                                  className="in"
                                  type="number"
                                  step="0.01"
                                  value={calc.shippingCost}
                                  onChange={(e) => handleSubcategoryDataChange(calc.id, "shippingCost", e.target.value)}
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
                              <span>Costo oro</span>
                              <span>{formatMXN(calc.goldCost)}</span>
                            </div>
                            <div className="pn-line">
                              <span>Materiales</span>
                              <span>{formatMXN(calc.materialsCost)}</span>
                            </div>
                            <div className="pn-line">
                              <span>+ Utilidad</span>
                              <span>{formatMXN(calc.subtotalWithProfit)}</span>
                            </div>
                            <div className="pn-line">
                              <span>+ Comisiones</span>
                              <span>{formatMXN(calc.subtotalWithCommissions)}</span>
                            </div>
                            <div className="pn-line">
                              <span>+ IVA</span>
                              <span>{formatMXN(calc.subtotalWithVat)}</span>
                            </div>
                            <div className="pn-line">
                              <span>+ Stripe %</span>
                              <span>{formatMXN(calc.subtotalWithStripePercentage)}</span>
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

      {/* Cálculo paso a paso de una subcategoría */}
      <PanelDialog
        open={!!stepsCalc}
        onOpenChange={(open) => !open && setStepsFor(null)}
        title="Cómo se calculó el precio paso a paso"
        description={stepsCalc ? stepsCalc.name : undefined}
      >
        {stepsCalc &&
          (() => {
            const calc = stepsCalc;
            return (
              <ol className="pn-steps">
                <li className="pn-step">
                  <h3>Paso 1: ¿Cuánto cuesta el oro?</h3>
                  <p>El precio del oro por gramo es {formatMXN(parameters?.goldQuotation || 0)}</p>
                  <p>Este producto tiene {calc.goldGrams} gramos de oro</p>
                  <p>Y usamos un factor de {calc.factor} para calcular</p>
                  <p className="pn-calc">
                    {formatMXN(parameters?.goldQuotation || 0)} × {calc.goldGrams} × {calc.factor} = {formatMXN(calc.goldCost)}
                  </p>
                  <p className="pn-fx">Fórmula: (Cotización × Oro × Factor)</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 2: ¿Cuánto cuesta hacer el producto?</h3>
                  <p>La mano de obra cuesta {formatMXN(calc.laborCost)} por cada gramo</p>
                  <p>Las piedras cuestan {formatMXN(calc.stoneCost)} por cada gramo</p>
                  <p>Multiplicamos por los {calc.goldGrams} gramos del producto</p>
                  <p className="pn-calc">
                    {calc.goldGrams} × ({formatMXN(calc.laborCost)} + {formatMXN(calc.stoneCost)}) = {formatMXN(calc.materialsCost)}
                  </p>
                  <p className="pn-fx">Fórmula: (Oro × (Mano de obra + Piedra))</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 3: Sumamos todo antes de ganar dinero</h3>
                  <p>Costo del oro: {formatMXN(calc.goldCost)}</p>
                  <p>Costo de materiales: {formatMXN(calc.materialsCost)}</p>
                  <p className="pn-calc">
                    {formatMXN(calc.goldCost)} + {formatMXN(calc.materialsCost)} = {formatMXN(calc.subtotalBeforeProfit)}
                  </p>
                  <p className="pn-fx">Fórmula: (Costo Oro + Costo Materiales)</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 4: Agregamos la ganancia ({toPercent(parameters?.profitMargin || 0)}%)</h3>
                  <p>Tomamos el subtotal anterior y le agregamos {toPercent(parameters?.profitMargin || 0)}% de ganancia</p>
                  <p className="pn-calc">
                    {formatMXN(calc.subtotalBeforeProfit)} × {(1 + (parameters?.profitMargin || 0)).toFixed(2)} ={" "}
                    {formatMXN(calc.subtotalWithProfit)}
                  </p>
                  <p className="pn-fx">Fórmula: (Subtotal antes utilidad × (1 + Utilidad%))</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 5: Agregamos la comisión de venta</h3>
                  <p>Por cada gramo cobramos {formatMXN(calc.salesCommission)} de comisión</p>
                  <p>Este producto tiene {calc.goldGrams} gramos</p>
                  <p className="pn-calc">
                    {calc.goldGrams} × {formatMXN(calc.salesCommission)} = {formatMXN(calc.commissionCost)}
                  </p>
                  <p className="pn-fx">Fórmula: (Oro × Comisión de venta)</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 6: Agregamos el envío y las comisiones</h3>
                  <p>Subtotal con ganancia: {formatMXN(calc.subtotalWithProfit)}</p>
                  <p>Comisión de venta: {formatMXN(calc.commissionCost)}</p>
                  <p>Costo de envío: {formatMXN(calc.shippingCost)}</p>
                  <p className="pn-calc">
                    {formatMXN(calc.subtotalWithProfit)} + {formatMXN(calc.commissionCost)} + {formatMXN(calc.shippingCost)} ={" "}
                    {formatMXN(calc.subtotalWithCommissions)}
                  </p>
                  <p className="pn-fx">Fórmula: (Subtotal con utilidad + Comisión venta + Envío)</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 7: Agregamos el IVA ({toPercent(parameters?.vat || 0)}%)</h3>
                  <p>El gobierno cobra {toPercent(parameters?.vat || 0)}% de impuesto</p>
                  <p>Multiplicamos el subtotal anterior por {(1 + (parameters?.vat || 0)).toFixed(2)}</p>
                  <p className="pn-calc">
                    {formatMXN(calc.subtotalWithCommissions)} × {(1 + (parameters?.vat || 0)).toFixed(2)} ={" "}
                    {formatMXN(calc.subtotalWithVat)}
                  </p>
                  <p className="pn-fx">Fórmula: (Subtotal con comisiones × (1 + IVA%))</p>
                </li>
                <li className="pn-step">
                  <h3>Paso 8: Agregamos la comisión de Stripe</h3>
                  <p>
                    Stripe cobra {toPercent(parameters?.stripePercentage || 0)}% más {formatMXN(parameters?.stripeFixedFee || 0)}{" "}
                    fijos
                  </p>
                  <p>Primero multiplicamos por {(1 + (parameters?.stripePercentage || 0)).toFixed(4)}</p>
                  <p>Luego sumamos {formatMXN(parameters?.stripeFixedFee || 0)}</p>
                  <p className="pn-calc">
                    ({formatMXN(calc.subtotalWithVat)} × {(1 + (parameters?.stripePercentage || 0)).toFixed(4)}) +{" "}
                    {formatMXN(parameters?.stripeFixedFee || 0)} = {formatMXN(calc.finalPrice)}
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

      {/* Confirmación individual (deshabilitada, como antes) */}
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
              Actualizar precio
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

      {/* Confirmación masiva (deshabilitada, como antes) */}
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
              Actualizar todos los precios
            </button>
          </>
        }
      >
        <p>
          ¿Estás seguro de que deseas actualizar los precios de <strong>{calculatedSubcategories.length} producto(s)</strong>?
        </p>
        <div className="pn-alert">
          Esta acción actualizará todos los precios de los productos en la base de datos según los cálculos actuales. Esta
          acción no se puede deshacer.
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
          <li>Calculará el precio de cada talla con la fórmula completa según sus gramos</li>
          <li>Aplicará los precios según los cálculos actuales de cada subcategoría</li>
        </ul>
        <div className="pn-alert">
          Esta acción no se puede deshacer. Asegúrate de que los cálculos sean correctos antes de continuar.
        </div>
      </ConfirmDialog>
    </div>
  );
}
