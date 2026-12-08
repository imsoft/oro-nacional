// Catálogo de broqueles por modelo: lectura en el servidor.
// SOLO servidor (componentes de servidor y rutas de API): usa el cliente con
// service role para leer costos y parámetros, que no son públicos.
import { createAdminClient } from "@/lib/supabase/admin";
import { supabase as anonClient } from "@/lib/supabase/client";
import {
  resolveBroquelPricingParameters,
  type BroquelPricingParameters,
  type BroquelPricingParametersRow,
  type SubcategoryBroquelPricingData,
} from "@/lib/supabase/pricing";
import { broquelPairPrice } from "./pricing";
import { BROQUEL_PACKAGES, packagePriceRatio, scalePackagePrice } from "./packages";
import type {
  BroquelCatalog,
  BroquelCatalogRow,
  BroquelFamily,
  BroquelFamilyRow,
  BroquelModel,
  BroquelPackage,
} from "./types";

if (typeof window !== "undefined") {
  throw new Error("broquel-catalog/server solo puede usarse en el servidor");
}

/** Columnas de broquel_catalog que puede leer el público (ver migración 061). */
const PUBLIC_CATALOG_COLUMNS =
  "id, code, name_es, name_en, family_key, status, season_label, measure_label, measure_mm, measure_approx, " +
  "viewer_shape, photo_path, photo_full_path, face_photo_path, face_width, face_height, tags, sort_order";

interface BroquelCostRow {
  subcategory_id: string;
  gold_grams: number | string;
  carats: number | string;
  factor: number | string;
  merma: number | string;
  labor_cost: number | string;
  stone_cost: number | string;
}

const toCosts = (row: BroquelCostRow): SubcategoryBroquelPricingData => ({
  goldGrams: Number(row.gold_grams),
  carats: Number(row.carats),
  factor: Number(row.factor),
  merma: Number(row.merma),
  laborCost: Number(row.labor_cost),
  stoneCost: Number(row.stone_cost),
});

const toNumberOrNull = (value: number | string | null): number | null => {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** Convierte una fila del catálogo en el modelo público. */
export function toBroquelModel(row: BroquelCatalogRow, pricePerPair: number | null): BroquelModel {
  const status = row.status === "proximo" ? "proximo" : "disponible";
  return {
    code: row.code,
    name: row.name_es,
    nameEn: row.name_en,
    family: row.family_key,
    status,
    seasonLabel: row.season_label,
    measureLabel: row.measure_label,
    measureMm: toNumberOrNull(row.measure_mm),
    measureApprox: row.measure_approx,
    viewerShape: row.viewer_shape,
    photo: row.photo_path,
    photoFull: row.photo_full_path ?? row.photo_path,
    face:
      row.face_width && row.face_height
        ? { photo: row.face_photo_path, width: row.face_width, height: row.face_height }
        : null,
    tags: row.tags ?? [],
    sortOrder: row.sort_order,
    // Los próximos no muestran precio
    pricePerPair: status === "proximo" ? null : pricePerPair,
  };
}

/** Parámetros generales de Broquel leídos con el cliente de servidor. */
async function fetchBroquelParams(
  client: NonNullable<ReturnType<typeof createAdminClient>>
): Promise<BroquelPricingParameters> {
  const [broquel, gold] = await Promise.all([
    client
      .from("broquel_pricing_parameters")
      .select("*")
      .order("updated_at", { ascending: false })
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle(),
    client
      .from("pricing_parameters")
      .select("gold_quotation")
      .order("updated_at", { ascending: false })
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);
  if (broquel.error) console.error("[broquel-catalog] parámetros de Broquel:", broquel.error);
  if (gold.error) console.error("[broquel-catalog] cotización del oro:", gold.error);
  return resolveBroquelPricingParameters(
    (broquel.data as BroquelPricingParametersRow | null) ?? null,
    gold.data?.gold_quotation
  );
}

/**
 * Precio por par (MXN) de cada modelo, por clave, con los costos de su
 * subcategoría y los parámetros actuales. Los modelos sin oro no llevan precio.
 * También lo usa el panel (/api/admin/catalog).
 */
export async function getBroquelPairPrices(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  rows: Pick<BroquelCatalogRow, "code" | "subcategory_id">[]
): Promise<Map<string, number>> {
  const priceByCode = new Map<string, number>();
  if (rows.length === 0) return priceByCode;

  const [params, costsRes] = await Promise.all([
    fetchBroquelParams(admin),
    admin
      .from("subcategory_broquel_pricing")
      .select("subcategory_id, gold_grams, carats, factor, merma, labor_cost, stone_cost")
      .in("subcategory_id", rows.map((row) => row.subcategory_id)),
  ]);
  if (costsRes.error) console.error("[broquel-catalog] costos:", costsRes.error);

  const costsBySubcategory = new Map<string, SubcategoryBroquelPricingData>();
  for (const row of (costsRes.data ?? []) as BroquelCostRow[]) {
    costsBySubcategory.set(row.subcategory_id, toCosts(row));
  }
  for (const row of rows) {
    const costs = costsBySubcategory.get(row.subcategory_id);
    // Sin oro no hay costo real (próximos sin datos)
    if (!costs || !(costs.goldGrams > 0)) continue;
    priceByCode.set(row.code, broquelPairPrice(costs, params));
  }
  return priceByCode;
}

/**
 * Catálogo completo para el sitio público: familias con sus modelos disponibles
 * (con precio por par) y próximos (sin precio), y los paquetes listos con su
 * precio reescalado. Los modelos ocultos no se devuelven.
 *
 * Sin service role (p. ej. en local sin la variable) devuelve el catálogo sin precios.
 */
export async function getBroquelCatalog(): Promise<BroquelCatalog> {
  const admin = createAdminClient();
  const client = admin ?? anonClient;

  const [familiesRes, catalogRes] = await Promise.all([
    client.from("broquel_families").select("*").order("sort_disponibles", { ascending: true }),
    // Sin service role solo se pueden leer las columnas públicas (migración 061)
    client
      .from("broquel_catalog")
      .select(admin ? "*" : PUBLIC_CATALOG_COLUMNS)
      .order("sort_order", { ascending: true }),
  ]);

  if (familiesRes.error) console.error("[broquel-catalog] familias:", familiesRes.error);
  if (catalogRes.error) console.error("[broquel-catalog] modelos:", catalogRes.error);

  const familyRows = (familiesRes.data ?? []) as BroquelFamilyRow[];
  // Con service role llegan también los ocultos: cuentan para reescalar los paquetes
  const allRows = (catalogRes.data ?? []) as unknown as BroquelCatalogRow[];

  // Precios por par (solo con service role)
  const priceByCode = admin ? await getBroquelPairPrices(admin, allRows) : new Map<string, number>();

  const visible = allRows.filter((row) => row.status !== "oculto");
  const models = visible.map((row) => toBroquelModel(row, priceByCode.get(row.code) ?? null));

  const families: BroquelFamily[] = familyRows
    .map((f) => ({
      key: f.key,
      name: f.name_es,
      nameEn: f.name_en,
      sortDisponibles: f.sort_disponibles,
      sortProximos: f.sort_proximos,
      viewerShape: f.viewer_shape,
      viewerDefaultCode: f.viewer_default_code,
      measureUnit: f.measure_unit,
      disponibles: models.filter((m) => m.family === f.key && m.status === "disponible"),
      proximos: models.filter((m) => m.family === f.key && m.status === "proximo"),
    }))
    .filter((f) => f.disponibles.length > 0 || f.proximos.length > 0);

  const pricesAvailable = priceByCode.size > 0;
  const ratio = pricesAvailable ? packagePriceRatio((code) => priceByCode.get(code) ?? null) : 1;
  const packages: BroquelPackage[] = BROQUEL_PACKAGES.map((pkg) => {
    const price = scalePackagePrice(pkg.basePrice, ratio);
    return {
      pairs: pkg.pairs,
      list: pkg.list,
      discount: pkg.discount,
      models: pkg.models,
      photo: pkg.photo,
      pdf: pkg.pdf,
      pdfFileName: pkg.pdfFileName,
      price,
      pricePerPair: Math.round(price / pkg.pairs),
      contents: { ...pkg.contents },
    };
  });

  return {
    families,
    packages,
    counts: {
      disponibles: models.filter((m) => m.status === "disponible").length,
      proximos: models.filter((m) => m.status === "proximo").length,
    },
    pricesAvailable,
  };
}
