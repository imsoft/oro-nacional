// Catálogo de broqueles por modelo: lectura en el servidor.
// SOLO servidor (componentes de servidor y rutas de API): usa el cliente con
// service role para leer costos y parámetros, que no son públicos.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabase as anonClient } from "@/lib/supabase/client";
import {
  resolveBroquelPricingParameters,
  type BroquelPricingParameters,
  type BroquelPricingParametersRow,
  type SubcategoryBroquelPricingData,
} from "@/lib/supabase/pricing";
import { broquelPairPrice } from "./pricing";
import {
  REFERENCE_PAIR_PRICES,
  defaultStorePackages,
  designPackage,
  isValidPackagePairs,
  packagePdfFileName,
  packagePriceRatio,
  storePackagePrice,
  validatePackageContents,
  type StorePackage,
} from "./packages";
import { resolveDiscountTiers, type DiscountTier } from "./discounts";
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
  "viewer_shape, photo_path, photo_full_path, face_photo_path, face_width, face_height, ear_photo_path, tags, sort_order";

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
    earPhoto: row.ear_photo_path ?? null,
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
 * Escala de descuento por pares de store_settings (migración 064). Sin la
 * columna, vacía o no válida: la escala del diseño. store_settings se lee en
 * público, así que sirve también sin service role.
 */
export async function getPairDiscountTiers(
  client: SupabaseClient = createAdminClient() ?? anonClient
): Promise<DiscountTier[]> {
  const { data, error } = await client.from("store_settings").select("*").limit(1).maybeSingle();
  if (error) console.error("[broquel-catalog] escala de descuento:", error.message);
  return resolveDiscountTiers((data as { pair_discount_tiers?: unknown } | null)?.pair_discount_tiers);
}

/** Fila de broquel_packages (migración 064). */
export interface BroquelPackageRow {
  pairs: number;
  list_label: string;
  discount: number | string;
  base_price: number | string | null;
  contents: unknown;
  with_box: boolean;
  active: boolean;
  photo_path: string | null;
  pdf_path: string | null;
  pdf_file_name: string | null;
  sort_order: number;
  updated_at?: string;
}

/** Convierte una fila de broquel_packages; null si el tamaño o el contenido no son válidos. */
export function toStorePackage(row: BroquelPackageRow): StorePackage | null {
  const pairs = Number(row.pairs);
  if (!isValidPackagePairs(pairs)) return null;
  const contents = validatePackageContents(pairs, row.contents);
  if (!contents.ok) return null;
  // Los paquetes del diseño usan su foto y su PDF fijo si la fila no trae otros
  const def = designPackage(pairs);
  const base = row.base_price == null ? null : Number(row.base_price);
  return {
    pairs,
    list: row.list_label || def?.list || "",
    discount: Number(row.discount),
    basePrice: base != null && Number.isFinite(base) && base > 0 ? base : null,
    models: Object.keys(contents.contents).length,
    photo: row.photo_path || def?.photo || null,
    pdf: row.pdf_path || def?.pdf || "",
    pdfFileName: row.pdf_file_name || def?.pdfFileName || packagePdfFileName(pairs),
    contents: contents.contents,
    active: row.active !== false,
    withBox: row.with_box !== false,
  };
}

/**
 * Paquetes listos de la tienda (broquel_packages, migraciones 064 y 067),
 * ordenados por número de pares. Trae también los quitados de la tienda
 * (`active: false`); quien los venda o los muestre debe filtrarlos. Sin la
 * tabla o con la tabla vacía se usan los 5 paquetes del diseño (constantes de
 * packages.ts). Una fila no válida de un tamaño del diseño cae al del diseño;
 * una de otro tamaño se omite. broquel_packages se lee en público, así que
 * sirve también sin service role.
 */
export async function getBroquelPackages(
  client: SupabaseClient = createAdminClient() ?? anonClient
): Promise<StorePackage[]> {
  return (await readBroquelPackages(client)).packages;
}

/**
 * Igual que getBroquelPackages, pero dice si la tabla existe (migración 064)
 * y si ya tiene filas: el panel lo usa para avisar que falta correrla y para
 * guardar los paquetes del diseño antes del primer cambio.
 */
export async function readBroquelPackages(
  client: SupabaseClient
): Promise<{ hasTable: boolean; stored: boolean; packages: StorePackage[] }> {
  const defaults = defaultStorePackages();
  const { data, error } = await client.from("broquel_packages").select("*").order("pairs", { ascending: true });
  if (error) {
    // Sin la 064 la tabla no existe: paquetes del diseño
    const missing = error.code === "42P01" || error.code === "PGRST205";
    if (!missing) console.error("[broquel-catalog] paquetes:", error.message);
    return { hasTable: !missing, stored: false, packages: defaults };
  }
  const rows = (data ?? []) as BroquelPackageRow[];
  if (rows.length === 0) return { hasTable: true, stored: false, packages: defaults };
  const byPairs = new Map<number, StorePackage>();
  for (const row of rows) {
    const pkg = toStorePackage(row);
    const fallback = defaults.find((d) => d.pairs === Number(row.pairs));
    if (pkg) byPairs.set(pkg.pairs, pkg);
    else if (fallback) {
      console.error(`[broquel-catalog] paquete de ${row.pairs} pares no válido: se usa el del diseño`);
      byPairs.set(fallback.pairs, fallback);
    } else console.error(`[broquel-catalog] paquete de ${row.pairs} pares no válido: se omite`);
  }
  return {
    hasTable: true,
    stored: true,
    packages: Array.from(byPairs.values()).sort((x, y) => x.pairs - y.pairs),
  };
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

  // Sin service role solo se pueden leer las columnas públicas (migración 061)
  const readCatalog = (columns: string) =>
    client.from("broquel_catalog").select(columns).order("sort_order", { ascending: true });
  const [familiesRes, firstCatalogRes, discountTiers, storePackages] = await Promise.all([
    client.from("broquel_families").select("*").order("sort_disponibles", { ascending: true }),
    readCatalog(admin ? "*" : PUBLIC_CATALOG_COLUMNS),
    getPairDiscountTiers(client),
    getBroquelPackages(client),
  ]);
  // Sin la migración 076 todavía no existe ear_photo_path
  const catalogRes =
    !admin && firstCatalogRes.error?.code === "42703"
      ? await readCatalog(PUBLIC_CATALOG_COLUMNS.replace(" ear_photo_path,", ""))
      : firstCatalogRes;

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
  // Sin precios del servidor, los paquetes con contenido propio se muestran con
  // los precios de referencia (no se venden: el pago exige pricesAvailable)
  const pairPrice = (code: string) =>
    pricesAvailable ? (priceByCode.get(code) ?? null) : (REFERENCE_PAIR_PRICES[code] ?? null);
  const packages: BroquelPackage[] = [];
  for (const pkg of storePackages) {
    if (!pkg.active) continue;
    const price = storePackagePrice(pkg, ratio, pairPrice);
    if (price == null || !(price > 0)) continue; // algún modelo del paquete ya no tiene precio
    packages.push({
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
      withBox: pkg.withBox,
    });
  }

  return {
    families,
    packages,
    // Descuento de cada tamaño, aunque el paquete listo no se venda: lo usa el paquete personalizado
    packDiscounts: Object.fromEntries(storePackages.map((p) => [p.pairs, p.discount])),
    counts: {
      disponibles: models.filter((m) => m.status === "disponible").length,
      proximos: models.filter((m) => m.status === "proximo").length,
    },
    pricesAvailable,
    discountTiers,
  };
}
