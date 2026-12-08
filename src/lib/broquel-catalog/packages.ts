// Paquetes listos del rediseño (arreglo PK de Catalogo.dc.html).
// Sin dependencias: se usa en el servidor para calcular precios y puede usarse en el navegador.

/** Definición base de un paquete, tal como viene en el diseño. */
export interface BroquelPackageDefinition {
  pairs: number;
  /** Precio base del diseño (MXN), calculado con los parámetros por defecto (cotización 2800, utilidad 100 %, IVA 8 %, Stripe 3.6 % + $3). */
  basePrice: number;
  list: string;
  discount: number;
  models: number;
  photo: string | null;
  /** PDF fijo del diseño: respaldo si no se puede generar el del día (ver pdfs.ts) */
  pdf: string;
  pdfFileName: string;
  /** Composición básica: clave del modelo → pares */
  contents: Record<string, number>;
}

// Fotos de las cajas en public/rediseno/paquetes; PDFs fijos de respaldo en public/rediseno/pdf.
export const BROQUEL_PACKAGES: readonly BroquelPackageDefinition[] = [
  {
    pairs: 15, basePrice: 4618.94, list: "Lista 5", discount: 15, models: 15, photo: "/rediseno/paquetes/15.jpg",
    pdf: "/rediseno/pdf/paquete-15.pdf", pdfFileName: "Paquete_15_pares_Oro_Nacional.pdf",
    contents: { "BB-2": 1, "BB-4": 1, "BB-5": 1, "BR-1": 1, "BR-2": 1, "BR-CO1": 1, "BR-CO2": 1, "BR-CO3": 1, "BR-CU4": 1, "BRR-1": 1, "BRR-2": 1, "BRR-3": 1, "BRR-4": 1, "BL-1": 1, "BT-CO1": 1 },
  },
  {
    pairs: 20, basePrice: 5774.14, list: "Lista 4", discount: 22, models: 20, photo: "/rediseno/paquetes/20.jpg",
    pdf: "/rediseno/pdf/paquete-20.pdf", pdfFileName: "Paquete_20_pares_Oro_Nacional.pdf",
    contents: { "BB-2": 1, "BB-4": 1, "BR-F2": 1, "BR-CO1": 1, "BR-CO2": 1, "BR-CO3": 1, "BR-CO4": 1, "BR-CU4": 1, "BR-1": 1, "BR-2": 1, "BR-3": 1, "BR-4": 1, "BRR-1": 1, "BRR-2": 1, "BRR-3": 1, "BRR-4": 1, "BL-1": 1, "BL-2": 1, "BA-1": 1, "BT-CO1": 1 },
  },
  {
    pairs: 30, basePrice: 7396.88, list: "Lista 3", discount: 26, models: 21, photo: "/rediseno/paquetes/30.jpg",
    pdf: "/rediseno/pdf/paquete-30.pdf", pdfFileName: "Paquete_30_pares_Oro_Nacional.pdf",
    contents: { "BB-1": 2, "BB-2": 2, "BR-F2": 1, "BR-CO1": 2, "BR-CO2": 1, "BR-CU4": 1, "BR-D3": 1, "BR-1": 2, "BR-2": 2, "BR-3": 1, "BR-B2": 1, "BR-B3": 1, "BRR-1": 2, "BRR-2": 2, "BRR-3": 2, "BRR-4": 2, "BAB-1": 1, "BH-1": 1, "BL-1": 1, "BA-1": 1, "BT-CO1": 1 },
  },
  {
    pairs: 60, basePrice: 17401.07, list: "Lista 2", discount: 32, models: 43, photo: "/rediseno/paquetes/60.jpg",
    pdf: "/rediseno/pdf/paquete-60.pdf", pdfFileName: "Paquete_60_pares_Oro_Nacional.pdf",
    contents: { "BB-1": 2, "BB-2": 1, "BB-3": 1, "BB-4": 1, "BB-5": 2, "BB-6": 1, "BB-7": 1, "BR-F2": 1, "BR-CO1": 2, "BR-CO2": 2, "BR-CO3": 2, "BR-CO4": 1, "BR-CU4": 1, "BR-D3": 1, "BR-D4": 1, "BR-1": 2, "BR-2": 2, "BR-3": 2, "BR-4": 2, "BR-B2": 1, "BR-B3": 1, "BR-B4": 1, "BRR-1": 2, "BRR-2": 2, "BRR-3": 2, "BRR-4": 2, "BAB-1": 2, "BAB-2": 1, "BAB-3": 2, "BH-1": 2, "BH-2": 1, "BH-3": 1, "BL-1": 2, "BL-2": 1, "BL-3": 1, "BA-1": 1, "BA-2": 1, "BA-3": 1, "BA-M1": 1, "BF-VI2": 1, "BF-CR1": 1, "BT-GL1": 1, "BT-CO1": 1 },
  },
  {
    pairs: 90, basePrice: 23012.71, list: "Lista 1", discount: 37, models: 42, photo: "/rediseno/paquetes/90.jpg",
    pdf: "/rediseno/pdf/paquete-90.pdf", pdfFileName: "Paquete_90_pares_Oro_Nacional.pdf",
    contents: { "BB-1": 3, "BB-2": 3, "BB-4": 2, "BB-5": 2, "BB-6": 1, "BB-7": 1, "BR-F2": 2, "BR-CO1": 3, "BR-CO2": 3, "BR-CO3": 2, "BR-CO4": 2, "BR-CU4": 2, "BR-D3": 2, "BR-D4": 2, "BR-1": 4, "BR-2": 3, "BR-3": 3, "BR-4": 3, "BR-B2": 2, "BR-B3": 2, "BR-B4": 2, "BRR-1": 4, "BRR-2": 4, "BRR-3": 4, "BRR-4": 3, "BAB-1": 3, "BAB-2": 1, "BAB-3": 2, "BH-1": 2, "BH-2": 2, "BH-3": 1, "BL-1": 2, "BL-2": 2, "BL-3": 1, "BA-1": 2, "BA-2": 1, "BA-3": 1, "BA-M1": 1, "BF-VI2": 1, "BF-CR1": 1, "BT-GL1": 1, "BT-CO1": 2 },
  },
];

/**
 * Precios por par de referencia (ONP_OLD del diseño): los que da la calculadora
 * con los parámetros por defecto. Sirven para saber cuánto cambiaron los precios
 * y reescalar los paquetes en la misma proporción.
 */
export const REFERENCE_PAIR_PRICES: Readonly<Record<string, number>> = {
  "BR-1": 333, "BR-CU4": 472, "BR-2": 377, "BB-5": 657, "BF-VI2": 762, "BR-D3": 494, "BA-D3": 795, "BH-1": 429,
  "BR-B3": 453, "BA-M1": 712, "BR-B2": 402, "BA-3": 806, "BAB-1": 456, "BR-4": 501, "BRR-2": 307, "BB-6": 723,
  "BH-2": 538, "BR-F2": 464, "BR-CO1": 405, "BL-3": 645, "BR-CO4": 587, "BB-4": 511, "BF-CR1": 571, "BRR-4": 368,
  "BA-1": 441, "BA-D2": 596, "BR-CO2": 454, "BB-3": 390, "BA-2": 617, "BL-2": 523, "BRR-3": 352, "BAB-3": 768,
  "BR-3": 430, "BL-1": 435, "BRR-1": 293, "BT-CO1": 484, "BR-CO3": 499, "BB-7": 911, "BAB-2": 587, "BH-3": 730,
  "BR-B4": 511, "BR-D4": 589, "BB-1": 333, "BA-D1": 423, "BT-GL1": 675, "BB-2": 358,
};

/**
 * Proporción entre los precios actuales y los de referencia (ONP_RAT del diseño):
 * suma de precios actuales / suma de precios de referencia, sobre los modelos de
 * referencia que tienen precio actual. 1 si no hay datos.
 *
 * @param currentPrice precio por par actual (redondeado) de una clave, o null si no se conoce
 */
export function packagePriceRatio(currentPrice: (code: string) => number | null): number {
  let current = 0;
  let reference = 0;
  for (const [code, refPrice] of Object.entries(REFERENCE_PAIR_PRICES)) {
    const price = currentPrice(code);
    if (price == null || !Number.isFinite(price) || price <= 0) continue;
    current += price;
    reference += refPrice;
  }
  return reference > 0 ? current / reference : 1;
}

/**
 * Precio de un paquete con los parámetros actuales: precio base del diseño × proporción.
 *
 * El diseño, además, vuelve a sumar IVA y Stripe al precio reescalado (onpPkgPrice);
 * aquí no, porque el precio base ya los incluye y la proporción sale de precios finales.
 * Con los parámetros por defecto la proporción es 1 y el precio coincide con el del diseño
 * ($4,619, $5,774, $7,397, $17,401 y $23,013).
 */
export function scalePackagePrice(basePrice: number, ratio: number): number {
  return Math.round(basePrice * ratio);
}

// =============================================
// Paquetes editables en el panel (migración 064, tabla broquel_packages)
// =============================================

/** Pares mínimos y máximos de un paquete listo (migración 067: cualquier tamaño en ese rango). */
export const PACKAGE_MIN_PAIRS = 2;
export const PACKAGE_MAX_PAIRS = 500;
/** Tope de pares de un mismo modelo dentro de un paquete. */
export const PACKAGE_MAX_PAIRS_PER_MODEL = 99;

/** ¿Es un número de pares válido para un paquete (entero de 2 a 500)? */
export function isValidPackagePairs(pairs: unknown): pairs is number {
  return (
    typeof pairs === "number" &&
    Number.isInteger(pairs) &&
    pairs >= PACKAGE_MIN_PAIRS &&
    pairs <= PACKAGE_MAX_PAIRS
  );
}

/** Paquete del diseño de ese tamaño (15, 20, 30, 60 o 90), si lo hay. */
export function designPackage(pairs: number): BroquelPackageDefinition | undefined {
  return BROQUEL_PACKAGES.find((p) => p.pairs === pairs);
}

/** Nombre del PDF fijo o generado de un paquete. */
export const packagePdfFileName = (pairs: number) => `Paquete_${pairs}_pares_Oro_Nacional.pdf`;

/**
 * Paquete tal como lo guarda la tienda. `basePrice` es el precio del diseño
 * (se reescala con la calculadora); null cuando el admin cambió el contenido
 * o el paquete no es del diseño: entonces el precio se calcula con los
 * modelos del paquete (contentsPackagePrice). `photo` null = sin foto (el
 * sitio muestra un recuadro con el número de pares) y `pdf` vacío = sin PDF
 * fijo de respaldo (solo el generado).
 */
export interface StorePackage extends Omit<BroquelPackageDefinition, "basePrice"> {
  basePrice: number | null;
  /** false = «Quitar de la tienda»: no se vende (su descuento sigue sirviendo al paquete personalizado) */
  active: boolean;
  /** Se entrega con caja */
  withBox: boolean;
}

/** Los paquetes del diseño en el formato de la tienda (respaldo sin la migración 064). */
export function defaultStorePackages(): StorePackage[] {
  return BROQUEL_PACKAGES.map((p) => ({ ...p, contents: { ...p.contents }, active: true, withBox: true }));
}

/** ¿El contenido es exactamente el del diseño para ese tamaño? */
export function isDesignContents(pairs: number, contents: Record<string, number>): boolean {
  const def = designPackage(pairs)?.contents;
  if (!def) return false;
  const a = Object.entries(contents).filter(([, n]) => n > 0);
  return a.length === Object.keys(def).length && a.every(([code, n]) => def[code] === n);
}

export type PackageContentsValidation =
  | { ok: true; contents: Record<string, number> }
  | { ok: false; error: string };

/**
 * Valida el contenido de un paquete de cualquier tamaño (2 a 500 pares):
 * claves de modelo conocidas, pares enteros de 1 a 99 por modelo y en total
 * exactamente los pares del paquete.
 */
export function validatePackageContents(
  pairs: number,
  raw: unknown,
  knownCodes?: ReadonlySet<string>
): PackageContentsValidation {
  if (!isValidPackagePairs(pairs)) {
    return { ok: false, error: `El paquete debe ser de ${PACKAGE_MIN_PAIRS} a ${PACKAGE_MAX_PAIRS} pares.` };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Contenido no válido." };
  const contents: Record<string, number> = {};
  let total = 0;
  for (const [code, n] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[A-Z0-9-]{1,20}$/.test(code)) return { ok: false, error: `Clave no válida: ${code}` };
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > PACKAGE_MAX_PAIRS_PER_MODEL) {
      return { ok: false, error: `Pares no válidos en ${code} (de 1 a ${PACKAGE_MAX_PAIRS_PER_MODEL}).` };
    }
    if (n === 0) continue;
    if (knownCodes && !knownCodes.has(code)) return { ok: false, error: `El modelo ${code} no está en el catálogo.` };
    contents[code] = n;
    total += n;
  }
  if (total !== pairs) {
    return { ok: false, error: `El paquete de ${pairs} pares lleva ${total} ${total === 1 ? "par" : "pares"}.` };
  }
  return { ok: true, contents };
}

/**
 * Precio de un paquete con contenido propio: los pares de cada modelo a su
 * precio actual, menos el descuento del paquete, redondeado a pesos (así arma
 * el precio el panel del diseño). null si falta el precio de algún modelo.
 */
export function contentsPackagePrice(
  contents: Record<string, number>,
  discount: number,
  pairPrice: (code: string) => number | null
): number | null {
  let sum = 0;
  for (const [code, n] of Object.entries(contents)) {
    const price = pairPrice(code);
    if (price == null || !Number.isFinite(price) || price <= 0) return null;
    sum += price * n;
  }
  return sum > 0 ? Math.round(sum * (1 - discount / 100)) : null;
}

/** Precio del paquete en la tienda: el del diseño reescalado o, si cambió el contenido, el de sus modelos. */
export function storePackagePrice(
  pkg: Pick<StorePackage, "basePrice" | "contents" | "discount">,
  ratio: number,
  pairPrice: (code: string) => number | null
): number | null {
  return pkg.basePrice != null
    ? scalePackagePrice(pkg.basePrice, ratio)
    : contentsPackagePrice(pkg.contents, pkg.discount, pairPrice);
}
