"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@/i18n/routing";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileArchive,
  FileSpreadsheet,
  Upload,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Pill } from "@/components/admin/panel/ui";
import { PanelCard, PanelHead, Spinner } from "@/components/admin/panel/kit";
import { getCategories, createProduct } from "@/lib/supabase/products-multilingual";
import { saveProductVideo } from "@/lib/media/product-video";
import { getAllProducts } from "@/lib/supabase/products";
import {
  getAllInternalCategories,
  getInternalSubcategories,
  updateProductInternalCategoriesAndSubcategories,
} from "@/lib/supabase/internal-categories";
import { calculateDynamicProductPrice } from "@/lib/supabase/pricing";
import { getStoreSettings } from "@/lib/supabase/settings";
import { buildProductTemplate } from "@/lib/product-import/template";
import { normalizeName } from "@/lib/product-import/columns";
import {
  parseProductImport,
  type ImportLookups,
  type ParsedProduct,
} from "@/lib/product-import/parse";

type Step = "upload" | "review" | "importing" | "done";
type ImportStatus = { key: string; name: string; ok: boolean; message?: string; productId?: string };

const formatMoney = (amount: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(amount);

const round2 = (n: number) => Math.round(n * 100) / 100;

export default function ImportProductsPage() {
  const [lookups, setLookups] = useState<ImportLookups | null>(null);
  const [templateLists, setTemplateLists] = useState<{
    categories: string[];
    internalCategories: string[];
    internalSubcategories: Array<{ category: string; name: string }>;
  } | null>(null);
  const [exchangeRate, setExchangeRate] = useState(18);
  const [loadingLookups, setLoadingLookups] = useState(true);

  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [step, setStep] = useState<Step>("upload");
  const [isParsing, setIsParsing] = useState(false);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [products, setProducts] = useState<ParsedProduct[]>([]);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<ImportStatus[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const excelInput = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);

  // Catálogos actuales de la plataforma (para validar y para las listas de la plantilla)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [categories, internalCategories, existing, settings] = await Promise.all([
          getCategories("es"),
          getAllInternalCategories(),
          getAllProducts(),
          getStoreSettings(),
        ]);
        const activeInternal = internalCategories.filter((c) => c.is_active);
        const subLists = await Promise.all(activeInternal.map((c) => getInternalSubcategories(c.id)));
        if (cancelled) return;

        const subcategories = activeInternal.flatMap((cat, i) =>
          subLists[i]
            .filter((s) => (s as { is_active?: boolean }).is_active !== false)
            .map((s) => ({ id: s.id, name: s.name, internalCategoryId: cat.id, categoryName: cat.name }))
        );

        setLookups({
          categories: categories.map((c) => ({ id: c.id as string, name: (c.name as string).trim() })),
          internalCategories: activeInternal.map((c) => ({ id: c.id, name: c.name })),
          internalSubcategories: subcategories.map((s) => ({ id: s.id, name: s.name, internalCategoryId: s.internalCategoryId })),
          existingProductNames: new Set(existing.map((p) => normalizeName(p.name))),
        });
        setTemplateLists({
          categories: categories.map((c) => (c.name as string).trim()),
          internalCategories: activeInternal.map((c) => c.name),
          internalSubcategories: subcategories.map((s) => ({ category: s.categoryName, name: s.name })),
        });
        const rate = Number(settings?.exchange_rate);
        if (rate > 0) setExchangeRate(rate);
      } catch (error) {
        console.error("Error loading import lookups:", error);
        toast.error("No se pudieron cargar las categorías", { description: "Recarga la página e intenta de nuevo." });
      } finally {
        if (!cancelled) setLoadingLookups(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Evitar cerrar la página a media importación
  useEffect(() => {
    if (step !== "importing") return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [step]);

  const handleDownloadTemplate = async () => {
    if (!templateLists) return;
    try {
      const blob = await buildProductTemplate(templateLists);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "plantilla-productos-oro-nacional.xlsx";
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Error building template:", error);
      toast.error("No se pudo generar la plantilla");
    }
  };

  /** Calcula con la calculadora los precios que vienen vacíos. */
  const fillCalculatedPrices = async (items: ParsedProduct[]) => {
    const cache = new Map<string, number | null>();
    for (const product of items) {
      if (product.errors.length > 0 || !product.internalSubcategoryId) continue;
      for (const size of product.sizes) {
        if (size.priceMxn || !size.weight) continue;
        const cacheKey = `${product.internalSubcategoryId}|${size.weight}`;
        if (!cache.has(cacheKey)) {
          try {
            cache.set(
              cacheKey,
              await calculateDynamicProductPrice({
                goldGrams: size.weight,
                subcategoryId: product.internalSubcategoryId,
                categoryName: product.internalCategoryName,
              })
            );
          } catch {
            cache.set(cacheKey, null);
          }
        }
        const price = cache.get(cacheKey);
        if (price && price > 0) {
          size.priceMxn = round2(price);
        } else {
          product.errors.push(`Fila ${size.row}: no se pudo calcular el precio con la calculadora. Escribe el precio MXN.`);
        }
      }
    }
  };

  const handleReview = async () => {
    if (!excelFile || !lookups) return;
    setIsParsing(true);
    setFileErrors([]);
    try {
      const result = await parseProductImport(excelFile, zipFile, lookups);
      await fillCalculatedPrices(result.products);
      setFileErrors(result.fileErrors);
      setProducts(result.products);
      if (result.products.length > 0) setStep("review");
    } catch (error) {
      console.error("Error parsing import:", error);
      setFileErrors(["No se pudo leer el archivo. Verifica que sea la plantilla en formato .xlsx."]);
    } finally {
      setIsParsing(false);
    }
  };

  const validProducts = useMemo(() => products.filter((p) => p.errors.length === 0), [products]);
  const invalidCount = products.length - validProducts.length;

  const handleImport = async () => {
    if (validProducts.length === 0) return;
    setStep("importing");
    setProgress(0);
    const statuses: ImportStatus[] = [];

    for (let i = 0; i < validProducts.length; i++) {
      const p = validProducts[i];
      try {
        const created = await createProduct(
          {
            name: { es: p.nameEs, en: p.nameEn || p.nameEs },
            description: { es: p.descriptionEs, en: p.descriptionEn || p.descriptionEs },
            material: { es: p.materialEs, en: p.materialEn || p.materialEs },
            category_id: p.categoryId ?? "",
            price: 0,
            stock: 0,
            is_active: p.active,
            available_languages: ["es", "en"],
            specifications: p.specifications.map((spec, index) => ({
              spec_key: { es: spec.key, en: spec.key },
              spec_value: { es: spec.value, en: spec.value },
              display_order: index,
            })),
            sizes: p.sizes.map((size) => ({
              size: size.size,
              stock: size.stock,
              price: size.priceMxn ?? 0,
              price_usd:
                size.priceUsd ??
                (size.priceMxn && exchangeRate > 0 ? round2(size.priceMxn / exchangeRate) : null),
              weight: size.weight ?? undefined,
            })),
            images: p.images,
          },
          { primaryImageIndex: 0 }
        );

        if (p.internalCategoryId) {
          await updateProductInternalCategoriesAndSubcategories(
            created.id,
            [p.internalCategoryId],
            p.internalSubcategoryId ? [p.internalSubcategoryId] : []
          );
        }

        // Video (columna «Video»; requiere la migración 069)
        const videoError = p.videoUrl ? await saveProductVideo(created.id, p.videoUrl) : null;

        const imageErrors = (created as { imageErrors?: string[] }).imageErrors || [];
        const notes = [
          imageErrors.length > 0 ? `${imageErrors.length} imagen(es) no se subieron` : null,
          videoError ? `video sin guardar: ${videoError}` : null,
        ].filter(Boolean);
        statuses.push({
          key: p.key,
          name: p.nameEs,
          ok: true,
          productId: created.id,
          message: notes.length > 0 ? notes.join(" · ") : undefined,
        });
      } catch (error) {
        statuses.push({
          key: p.key,
          name: p.nameEs,
          ok: false,
          message: error instanceof Error ? error.message : "Error inesperado",
        });
      }
      setProgress(i + 1);
      setResults([...statuses]);
    }

    setStep("done");
    const created = statuses.filter((s) => s.ok).length;
    toast.success(`Importación terminada: ${created} de ${validProducts.length} productos creados`);
  };

  const reset = () => {
    setStep("upload");
    setProducts([]);
    setResults([]);
    setFileErrors([]);
    setExcelFile(null);
    setZipFile(null);
    setProgress(0);
    if (excelInput.current) excelInput.current.value = "";
    if (zipInput.current) zipInput.current.value = "";
  };

  const priceRange = (p: ParsedProduct) => {
    const prices = p.sizes.map((s) => s.priceMxn).filter((x): x is number => !!x);
    if (prices.length === 0) return "—";
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return min === max ? formatMoney(min) : `${formatMoney(min)} – ${formatMoney(max)}`;
  };

  return (
    <div className="c-productos pn-stack">
      <PanelHead
        back={
          <Link href="/admin/productos">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Volver a productos
          </Link>
        }
        title={
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <FileSpreadsheet className="h-5 w-5" aria-hidden="true" style={{ color: "#7E6637" }} />
            Importar productos desde Excel
          </span>
        }
        sub="Llena la plantilla, súbela con un ZIP de fotos y revisa la vista previa antes de crear los productos."
      />

      {/* Paso 1: plantilla */}
      <PanelCard
        title="1. Descarga la plantilla"
        sub="Incluye instrucciones, un ejemplo y listas con las categorías actuales de la tienda. Una fila por talla; repite la misma Clave en las tallas de un producto."
      >
        <button
          type="button"
          className="btn btn-line"
          onClick={handleDownloadTemplate}
          disabled={loadingLookups || !templateLists}
        >
          {loadingLookups ? <Spinner /> : <Download className="h-4 w-4" aria-hidden="true" />}
          Descargar plantilla (.xlsx)
        </button>
      </PanelCard>

      {/* Paso 2: subir */}
      {(step === "upload" || step === "review") && (
        <PanelCard title="2. Sube tus archivos">
          <div className="pn-form">
            <div className="fld">
              <span className="lbl" id="excel-file-lbl">
                Plantilla llena (.xlsx) <span className="pn-req" aria-hidden="true">*</span>
              </span>
              <div className="pn-filepick">
                <label className="up" htmlFor="excel-file">
                  <input
                    ref={excelInput}
                    id="excel-file"
                    type="file"
                    aria-labelledby="excel-file-lbl"
                    accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={(e) => {
                      setExcelFile(e.target.files?.[0] ?? null);
                      setStep("upload");
                    }}
                  />
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                  Elegir Excel
                </label>
                <span className="pn-filename">{excelFile ? excelFile.name : "Ningún archivo elegido"}</span>
              </div>
            </div>
            <div className="fld">
              <span className="lbl" id="zip-file-lbl">
                Fotos en ZIP <span className="pn-muted" style={{ fontWeight: 400 }}>(opcional)</span>
              </span>
              <div className="pn-filepick">
                <label className="up" htmlFor="zip-file">
                  <input
                    ref={zipInput}
                    id="zip-file"
                    type="file"
                    aria-labelledby="zip-file-lbl"
                    accept=".zip,application/zip"
                    onChange={(e) => {
                      setZipFile(e.target.files?.[0] ?? null);
                      setStep("upload");
                    }}
                  />
                  <FileArchive className="h-4 w-4" aria-hidden="true" />
                  Elegir ZIP
                </label>
                <span className="pn-filename">{zipFile ? zipFile.name : "Ningún archivo elegido"}</span>
              </div>
              <p className="pn-hint">Fotos .jpg, .png o .webp. Sus nombres deben coincidir con la columna Imágenes.</p>
            </div>
          </div>
          <div style={{ marginTop: 14 }}>
            <button
              type="button"
              className="btn btn-pri"
              onClick={handleReview}
              disabled={!excelFile || isParsing || !lookups}
            >
              {isParsing ? <Spinner /> : <Upload className="h-4 w-4" aria-hidden="true" />}
              {isParsing ? "Revisando archivo…" : "Revisar archivo"}
            </button>
          </div>

          {fileErrors.length > 0 && (
            <div role="alert" className="pn-alert bad" style={{ marginTop: 12, flexDirection: "column", alignItems: "stretch" }}>
              {fileErrors.map((error, i) => (
                <p key={i} style={{ margin: 0, display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <AlertCircle className="h-4 w-4" aria-hidden="true" style={{ flex: "0 0 auto", marginTop: 2 }} />
                  {error}
                </p>
              ))}
            </div>
          )}
        </PanelCard>
      )}

      {/* Paso 3: vista previa */}
      {step === "review" && (
        <PanelCard
          className="pn-tablewrap"
          title={<span style={{ display: "block", padding: "14px 16px 0" }}>3. Revisa antes de importar</span>}
          sub={
            <span style={{ display: "block", padding: "0 16px" }}>
              {products.length} productos en el archivo · <strong style={{ color: "#3F5A48" }}>{validProducts.length} listos</strong>
              {invalidCount > 0 && (
                <>
                  {" "}· <strong style={{ color: "#7B2420" }}>{invalidCount} con errores (no se importan)</strong>
                </>
              )}
            </span>
          }
          actions={
            <span style={{ display: "block", padding: "14px 16px 0" }}>
              <button
                type="button"
                className="btn btn-pri"
                onClick={handleImport}
                disabled={validProducts.length === 0}
              >
                Importar {validProducts.length} producto{validProducts.length === 1 ? "" : "s"}
              </button>
            </span>
          }
        >
          <table className="pn-table pn-cards">
            <thead>
              <tr>
                <th scope="col">Estado</th>
                <th scope="col">Clave</th>
                <th scope="col">Producto</th>
                <th scope="col">Categoría</th>
                <th scope="col">Tallas</th>
                <th scope="col">Precio</th>
                <th scope="col" className="num">Fotos</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const hasErrors = p.errors.length > 0;
                const messages = [...p.errors, ...p.warnings];
                const isOpen = expanded === p.key;
                return (
                  <tr key={p.key} style={{ verticalAlign: "top" }}>
                    <td className="pn-wide" data-label="Estado">
                      {hasErrors ? (
                        <Pill tone="bad">
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" style={{ marginRight: 4 }} /> Error
                        </Pill>
                      ) : p.warnings.length > 0 ? (
                        <Pill tone="warn">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" style={{ marginRight: 4 }} /> Aviso
                        </Pill>
                      ) : (
                        <Pill tone="ok">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" style={{ marginRight: 4 }} /> Listo
                        </Pill>
                      )}
                      {messages.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpanded(isOpen ? null : p.key)}
                          className="pn-linkbtn"
                          aria-expanded={isOpen}
                        >
                          {isOpen ? "Ocultar" : `Ver ${messages.length} detalle${messages.length === 1 ? "" : "s"}`}
                        </button>
                      )}
                      {isOpen && (
                        <ul className="pn-msgs">
                          {p.errors.map((m, i) => (
                            <li key={`e${i}`} className="p-bad-t">• {m}</li>
                          ))}
                          {p.warnings.map((m, i) => (
                            <li key={`w${i}`} style={{ color: "#6B552B" }}>• {m}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td data-label="Clave">
                      <span className="pn-code">{p.key}</span>
                    </td>
                    <td data-label="Producto">
                      <span>
                        <span className="pn-strong">{p.nameEs || "—"}</span>
                        <span className="pn-cellsub">
                          {p.materialEs}
                          {!p.active && " · Inactivo"}
                        </span>
                      </span>
                    </td>
                    <td data-label="Categoría">
                      <span>
                        {p.categoryName || "—"}
                        {p.internalCategoryName && <span className="pn-cellsub">{p.internalCategoryName}</span>}
                      </span>
                    </td>
                    <td data-label="Tallas">
                      <span>
                        {p.sizes.length}
                        <span className="pn-cellsub pn-trunc" style={{ maxWidth: 160 }} title={p.sizes.map((s) => s.size).join(", ")}>
                          {p.sizes.map((s) => s.size).join(", ")}
                        </span>
                      </span>
                    </td>
                    <td data-label="Precio" style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                      {priceRange(p)}
                    </td>
                    <td data-label="Fotos" className="num">{p.images.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </PanelCard>
      )}

      {/* Paso 4: importando / resultado */}
      {(step === "importing" || step === "done") && (
        <section className="card" aria-live="polite">
          <h2>{step === "importing" ? "Importando productos…" : "Importación terminada"}</h2>
          <div style={{ marginTop: 12 }}>
            <div className="pn-bar pn-muted" style={{ fontSize: 13, marginBottom: 6 }}>
              <span>
                {progress} de {validProducts.length}
              </span>
              {step === "importing" && <span>No cierres esta página</span>}
            </div>
            <div className="pn-progress">
              <div style={{ width: `${validProducts.length ? (progress / validProducts.length) * 100 : 0}%` }} />
            </div>
          </div>
          {step === "done" && (
            <p style={{ margin: "12px 0 0", fontSize: 13.5 }}>
              <strong style={{ color: "#3F5A48" }}>{results.filter((r) => r.ok).length} creados</strong>
              {results.some((r) => !r.ok) && (
                <>
                  {" "}· <strong style={{ color: "#7B2420" }}>{results.filter((r) => !r.ok).length} con error</strong>
                </>
              )}
            </p>
          )}
          {results.length > 0 && (
            <ul className="pn-results">
              {results.map((r) => (
                <li key={r.key}>
                  <span style={{ display: "flex", gap: 8, alignItems: "flex-start", minWidth: 0 }}>
                    {r.ok ? (
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" style={{ color: "#3F5A48", flex: "0 0 auto", marginTop: 2 }} />
                    ) : (
                      <XCircle className="h-4 w-4" aria-hidden="true" style={{ color: "#7B2420", flex: "0 0 auto", marginTop: 2 }} />
                    )}
                    <span style={{ minWidth: 0 }}>
                      <span className="pn-code" style={{ marginRight: 8 }}>{r.key}</span>
                      {r.name}
                      {r.message && (
                        <span className="pn-cellsub" style={{ color: r.ok ? "#6B552B" : "#7B2420" }}>
                          {r.message}
                        </span>
                      )}
                    </span>
                  </span>
                  {r.ok && r.productId && (
                    <Link href={`/admin/productos/${r.productId}/editar`} className="pn-link" style={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
                      Ver producto
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
          {step === "done" && (
            <div className="pn-actions" style={{ marginTop: 14 }}>
              <Link href="/admin/productos" className="btn btn-pri">
                <FileArchive className="h-4 w-4" aria-hidden="true" />
                Ir a productos
              </Link>
              <button type="button" className="btn btn-line" onClick={reset}>
                Importar otro archivo
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
