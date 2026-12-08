"use client";

// Tabla de costos por modelo de broquel con descarga y carga desde Excel
// (estilo del panel: PanelCard, pn-table y PanelDialog para la revisión).
import { useMemo, useRef, useState } from "react";
import { AlertCircle, Download, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { Pill, type PillTone } from "@/components/admin/panel/ui";
import { PanelCard, PanelDialog, Spinner } from "@/components/admin/panel/kit";
import {
  calculateBroquelBreakdown,
  upsertSubcategoryBroquelPricing,
  type BroquelPricingParameters,
  type SubcategoryBroquelPricingData,
} from "@/lib/supabase/pricing";
import { createInternalSubcategory, getAllInternalCategories } from "@/lib/supabase/internal-categories";
import {
  buildBroquelWorkbook,
  normalizeCode,
  parseBroquelWorkbook,
  type ParsedBroquelRow,
} from "@/lib/broquel-pricing/excel";

export interface BroquelModel {
  /** id de la subcategoría interna */
  id: string;
  code: string;
  name: string;
  internalCategoryId: string;
  pricing: SubcategoryBroquelPricingData;
}

interface BroquelCostsPanelProps {
  models: BroquelModel[];
  parameters: BroquelPricingParameters;
  /** Se llama después de guardar una importación, para recargar los datos */
  onImported: () => Promise<void> | void;
}

type RowStatus = "new" | "update" | "same" | "error";

interface PreviewRow extends ParsedBroquelRow {
  status: RowStatus;
  model?: BroquelModel;
  currentFinal?: number;
  newFinal: number;
  newBroquelCost: number;
}

const formatMXN = (amount: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", minimumFractionDigits: 2 }).format(amount);

const samePricing = (a: SubcategoryBroquelPricingData, b: SubcategoryBroquelPricingData) =>
  Math.abs(a.goldGrams - b.goldGrams) < 1e-6 &&
  Math.abs(a.carats - b.carats) < 1e-6 &&
  Math.abs(a.merma - b.merma) < 1e-6 &&
  Math.abs(a.laborCost - b.laborCost) < 1e-6 &&
  Math.abs(a.stoneCost - b.stoneCost) < 1e-6;

const statusTone: Record<RowStatus, PillTone> = {
  new: "info",
  update: "ok",
  same: "mute",
  error: "bad",
};

const statusLabel: Record<RowStatus, string> = {
  new: "Nuevo",
  update: "Cambia",
  same: "Sin cambios",
  error: "Error",
};

export function BroquelCostsPanel({ models, parameters, onImported }: BroquelCostsPanelProps) {
  const [search, setSearch] = useState("");
  const [isExporting, setIsExporting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [preview, setPreview] = useState<PreviewRow[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const rows = useMemo(
    () =>
      models.map((model) => ({
        model,
        breakdown: calculateBroquelBreakdown(model.pricing, parameters),
      })),
    [models, parameters]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      ({ model }) => model.code.toLowerCase().includes(q) || model.name.toLowerCase().includes(q)
    );
  }, [rows, search]);

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const blob = await buildBroquelWorkbook(
        models.map((m) => ({ code: m.code, description: m.name, pricing: m.pricing })),
        parameters
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "calculadora-broqueles-oro-nacional.xlsx";
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Error exporting broquel workbook:", error);
      toast.error("No se pudo generar el Excel");
    } finally {
      setIsExporting(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setIsParsing(true);
    setFileErrors([]);
    setPreview([]);
    try {
      const result = await parseBroquelWorkbook(file);
      const byCode = new Map(models.map((m) => [normalizeCode(m.code), m]));
      setFileErrors(result.fileErrors);
      // Primero lo que requiere atención: errores, cambios, nuevos y al final sin cambios
      const order: Record<RowStatus, number> = { error: 0, update: 1, new: 2, same: 3 };
      setPreview(
        result.rows.map((row) => {
          const model = byCode.get(normalizeCode(row.code));
          const next = calculateBroquelBreakdown(row.pricing, parameters);
          const status: RowStatus =
            row.errors.length > 0 ? "error" : !model ? "new" : samePricing(model.pricing, row.pricing) ? "same" : "update";
          return {
            ...row,
            status,
            model,
            currentFinal: model ? calculateBroquelBreakdown(model.pricing, parameters).finalPrice : undefined,
            newFinal: next.finalPrice,
            newBroquelCost: next.broquelCost,
          };
        }).sort((a, b) => order[a.status] - order[b.status] || a.row - b.row)
      );
      setDialogOpen(true);
    } catch (error) {
      console.error("Error parsing broquel workbook:", error);
      toast.error("No se pudo leer el archivo");
    } finally {
      setIsParsing(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const pending = preview.filter((r) => r.status === "new" || r.status === "update");
  const counts = {
    new: preview.filter((r) => r.status === "new").length,
    update: preview.filter((r) => r.status === "update").length,
    same: preview.filter((r) => r.status === "same").length,
    error: preview.filter((r) => r.status === "error").length,
  };

  const handleSave = async () => {
    if (pending.length === 0) return;
    setIsSaving(true);
    setProgress(0);
    let saved = 0;
    const failed: string[] = [];

    // Categoría interna "Broquel" para los modelos nuevos
    let broquelCategoryId: string | undefined = models[0]?.internalCategoryId;
    if (!broquelCategoryId && counts.new > 0) {
      const categories = await getAllInternalCategories();
      broquelCategoryId = categories.find((c) => c.name.trim().toLowerCase().startsWith("broquel"))?.id;
    }

    for (let i = 0; i < pending.length; i++) {
      const row = pending[i];
      try {
        let subcategoryId = row.model?.id;
        if (!subcategoryId) {
          if (!broquelCategoryId) throw new Error('No existe la categoría interna "Broquel"');
          const created = await createInternalSubcategory({
            internal_category_id: broquelCategoryId,
            name: row.description || row.code,
            special_code: row.code,
            is_active: true,
            display_order: models.length + i,
          });
          subcategoryId = created.id;
        }
        await upsertSubcategoryBroquelPricing(subcategoryId, row.pricing);
        saved++;
      } catch (error) {
        const message = (error as { message?: string } | null)?.message || "Error desconocido";
        failed.push(`${row.code}: ${message}`);
      }
      setProgress(i + 1);
    }

    setIsSaving(false);
    await onImported();

    if (failed.length > 0) {
      toast.error(`Se guardaron ${saved} de ${pending.length} modelos`, {
        description: failed.slice(0, 5).join("\n"),
        duration: 12000,
      });
    } else {
      toast.success(`Se guardaron ${saved} modelos`, {
        description: 'Usa "Aplicar a todos" para actualizar los precios de los productos en la tienda.',
        duration: 10000,
      });
      setDialogOpen(false);
      setPreview([]);
    }
  };

  return (
    <PanelCard
      id="costos-excel"
      title="Costos por modelo"
      sub="Costo broquel = (costo oro con merma + mano de obra + piedra) × PZ. Costo final = con utilidad, comisión, IVA y Stripe. El envío no se incluye."
      actions={
        <>
          <button type="button" className="btn btn-line btn-sm" onClick={handleExport} disabled={isExporting || models.length === 0}>
            {isExporting ? <Spinner /> : <Download className="h-4 w-4" aria-hidden="true" />}
            Descargar Excel
          </button>
          <button type="button" className="up" style={{ minHeight: 32, padding: "0 12px", fontSize: 12.5 }} onClick={() => fileInput.current?.click()} disabled={isParsing}>
            {isParsing ? <Spinner /> : <Upload className="h-4 w-4" aria-hidden="true" />}
            Subir Excel de costos
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            tabIndex={-1}
            aria-label="Subir Excel de costos de broqueles"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </>
      }
    >
      <div className="pn-stack">
        <label className="pn-inicon" style={{ maxWidth: 360 }}>
          <span className="sr-only">Buscar modelo</span>
          <Search size={16} aria-hidden="true" />
          <input
            className="in"
            type="search"
            placeholder="Buscar por código o descripción"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="card pn-tablewrap" style={{ boxShadow: "none" }} tabIndex={0} role="region" aria-label="Tabla de costos por modelo">
          <table className="pn-table pn-tight" style={{ minWidth: 860 }}>
            <thead>
              <tr>
                <th scope="col">Código</th>
                <th scope="col">Descripción</th>
                <th scope="col" className="num">Kilataje</th>
                <th scope="col" className="num">Oro (g)</th>
                <th scope="col" className="num">Merma</th>
                <th scope="col" className="num">Costo oro con merma</th>
                <th scope="col" className="num">Mano de obra</th>
                <th scope="col" className="num">Piedra</th>
                <th scope="col" className="num">Costo broquel</th>
                <th scope="col" className="num">Costo final</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="pn-empty">
                    {models.length === 0 ? "Aún no hay modelos. Sube el Excel para cargarlos." : "Sin resultados"}
                  </td>
                </tr>
              ) : (
                filtered.map(({ model, breakdown }) => (
                  <tr key={model.id}>
                    <td className="pn-code" style={{ whiteSpace: "nowrap" }}>{model.code || "—"}</td>
                    <td style={{ minWidth: 180 }}>{model.name}</td>
                    <td className="num">{model.pricing.carats}</td>
                    <td className="num">{model.pricing.goldGrams}</td>
                    <td className="num">{model.pricing.merma}%</td>
                    <td className="num">{formatMXN(breakdown.goldCostWithMerma)}</td>
                    <td className="num">{formatMXN(model.pricing.laborCost)}</td>
                    <td className="num">{formatMXN(model.pricing.stoneCost)}</td>
                    <td className="num pn-strong">{formatMXN(breakdown.broquelCost)}</td>
                    <td className="num" style={{ fontWeight: 800, color: "#3F5A48" }}>
                      {formatMXN(breakdown.finalPrice)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PanelDialog
        open={dialogOpen}
        onOpenChange={(open) => !isSaving && setDialogOpen(open)}
        size="lg"
        title="Revisa los costos antes de guardar"
        description={
          <>
            {preview.length} modelos en el archivo · {counts.update} cambian · {counts.new} nuevos · {counts.same} sin cambios
            {counts.error > 0 && ` · ${counts.error} con errores (no se guardan)`}. Los costos finales usan los parámetros
            actuales de la plataforma.
          </>
        }
        footer={
          <>
            <p className="pn-note" aria-live="polite" style={{ flex: "1 1 260px", alignSelf: "center" }}>
              {isSaving
                ? `Guardando ${progress} de ${pending.length}…`
                : "Guardar actualiza los costos de la calculadora. Los precios de la tienda cambian hasta que uses “Aplicar a todos”."}
            </p>
            <button type="button" className="btn btn-line" onClick={() => setDialogOpen(false)} disabled={isSaving}>
              Cancelar
            </button>
            <button type="button" className="btn btn-pri" onClick={handleSave} disabled={isSaving || pending.length === 0}>
              {isSaving && <Spinner />}
              Guardar {pending.length} modelo{pending.length === 1 ? "" : "s"}
            </button>
          </>
        }
      >
        <div className="pn-stack">
          {fileErrors.length > 0 && (
            <div role="alert" className="pn-alert bad" style={{ flexDirection: "column", alignItems: "flex-start" }}>
              {fileErrors.map((error, i) => (
                <span key={i} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <AlertCircle className="h-4 w-4" style={{ marginTop: 2, flex: "0 0 auto" }} aria-hidden="true" />
                  {error}
                </span>
              ))}
            </div>
          )}

          {preview.length > 0 && (
            <div className="card pn-tablewrap" style={{ boxShadow: "none" }} tabIndex={0} role="region" aria-label="Modelos del archivo">
              <table className="pn-table" style={{ minWidth: 720 }}>
                <thead>
                  <tr>
                    <th scope="col">Estado</th>
                    <th scope="col">Código</th>
                    <th scope="col">Descripción</th>
                    <th scope="col" className="num">Costo broquel</th>
                    <th scope="col" className="num">Costo final actual</th>
                    <th scope="col" className="num">Costo final nuevo</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map((row) => (
                    <tr key={`${row.row}-${row.code}`} style={{ verticalAlign: "top" }}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <Pill tone={statusTone[row.status]}>{statusLabel[row.status]}</Pill>
                        {row.errors.length > 0 && (
                          <ul className="pn-err" style={{ margin: "4px 0 0", paddingLeft: 0, listStyle: "none", whiteSpace: "normal" }}>
                            {row.errors.map((e, i) => (
                              <li key={i}>
                                Fila {row.row}: {e}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="pn-code" style={{ whiteSpace: "nowrap" }}>{row.code || "—"}</td>
                      <td>{row.model?.name || row.description}</td>
                      <td className="num">{row.status === "error" ? "—" : formatMXN(row.newBroquelCost)}</td>
                      <td className="num pn-muted">{row.currentFinal !== undefined ? formatMXN(row.currentFinal) : "—"}</td>
                      <td className="num pn-strong">{row.status === "error" ? "—" : formatMXN(row.newFinal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </PanelDialog>
    </PanelCard>
  );
}
