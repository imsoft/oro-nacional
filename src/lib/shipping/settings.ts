// Configuración de envíos con Envia.com (migración 074, tabla shipping_settings).
// Sin dependencias de servidor: la usan el panel (formulario), el servidor
// (cotización, guías) y scripts/test-envia.mjs. Nada secreto vive aquí: el
// token de Envia y el secreto del webhook van en variables de entorno o en
// admin_private_settings.

/** Cómo se cobra el envío en la tienda. */
export type ShippingMode = "fijo" | "envia" | "zonas";

/** Paqueterías que Envia cotizó bien en México (prueba real, dic/2026). */
export const ENVIA_CARRIERS: ReadonlyArray<{ id: string; name: string }> = [
  { id: "estafeta", name: "Estafeta" },
  { id: "fedex", name: "FedEx" },
  { id: "dhl", name: "DHL" },
  { id: "paquetexpress", name: "Paquetexpress" },
  { id: "ups", name: "UPS" },
  { id: "sendex", name: "Sendex" },
  { id: "ampm", name: "AMPM" },
  { id: "noventa9Minutos", name: "99 Minutos" },
];

export const DEFAULT_CARRIERS = ["estafeta", "fedex", "dhl", "paquetexpress"];

/** Nombre para mostrar de una paquetería de Envia ("estafeta" → "Estafeta"). */
export function carrierName(id: string | null | undefined): string {
  if (!id) return "";
  const found = ENVIA_CARRIERS.find((c) => c.id.toLowerCase() === id.toLowerCase());
  return found ? found.name : id.charAt(0).toUpperCase() + id.slice(1);
}

/** Estados de México con el código de 2 letras que pide Envia. */
export const MX_STATES: ReadonlyArray<{ code: string; name: string }> = [
  { code: "AG", name: "Aguascalientes" },
  { code: "BC", name: "Baja California" },
  { code: "BS", name: "Baja California Sur" },
  { code: "CM", name: "Campeche" },
  { code: "CS", name: "Chiapas" },
  { code: "CH", name: "Chihuahua" },
  { code: "CX", name: "Ciudad de México" },
  { code: "CO", name: "Coahuila" },
  { code: "CL", name: "Colima" },
  { code: "DG", name: "Durango" },
  { code: "EM", name: "Estado de México" },
  { code: "GT", name: "Guanajuato" },
  { code: "GR", name: "Guerrero" },
  { code: "HG", name: "Hidalgo" },
  { code: "JA", name: "Jalisco" },
  { code: "MI", name: "Michoacán" },
  { code: "MO", name: "Morelos" },
  { code: "NA", name: "Nayarit" },
  { code: "NL", name: "Nuevo León" },
  { code: "OA", name: "Oaxaca" },
  { code: "PU", name: "Puebla" },
  { code: "QT", name: "Querétaro" },
  { code: "QR", name: "Quintana Roo" },
  { code: "SL", name: "San Luis Potosí" },
  { code: "SI", name: "Sinaloa" },
  { code: "SO", name: "Sonora" },
  { code: "TB", name: "Tabasco" },
  { code: "TM", name: "Tamaulipas" },
  { code: "TL", name: "Tlaxcala" },
  { code: "VE", name: "Veracruz" },
  { code: "YU", name: "Yucatán" },
  { code: "ZA", name: "Zacatecas" },
];

/** Dos tarifas según el estado de entrega (modo «zonas», migración 077). */
export interface ShippingZones {
  /** Tarifa (MXN) de los estados de nearStates */
  nearPrice: number;
  /** Tarifa (MXN) del resto del país */
  farPrice: number;
  /** Códigos de 2 letras de la zona cercana; lo que no esté aquí es zona lejana */
  nearStates: string[];
}

/** Mismos valores que la migración 077; se cambian en el panel. */
export const DEFAULT_ZONES: ShippingZones = {
  nearPrice: 600,
  farPrice: 900,
  nearStates: ["JA", "AG", "CL", "GT", "MI", "NA", "ZA"],
};

/** Tope de una tarifa por zona (evita un cero de más). */
export const ZONE_PRICE_MAX = 5000;

// Estado según los 2 primeros dígitos del C. P. (rangos de Correos de México)
const ZIP_RANGES: ReadonlyArray<[number, number, string]> = [
  [1, 16, "CX"], [20, 20, "AG"], [21, 22, "BC"], [23, 23, "BS"], [24, 24, "CM"], [25, 27, "CO"],
  [28, 28, "CL"], [29, 30, "CS"], [31, 33, "CH"], [34, 35, "DG"], [36, 38, "GT"], [39, 41, "GR"],
  [42, 43, "HG"], [44, 49, "JA"], [50, 57, "EM"], [58, 61, "MI"], [62, 62, "MO"], [63, 63, "NA"],
  [64, 67, "NL"], [68, 71, "OA"], [72, 75, "PU"], [76, 76, "QT"], [77, 77, "QR"], [78, 79, "SL"],
  [80, 82, "SI"], [83, 85, "SO"], [86, 86, "TB"], [87, 89, "TM"], [90, 90, "TL"], [91, 96, "VE"],
  [97, 97, "YU"], [98, 99, "ZA"],
];

/** Estado de un C. P. de 5 dígitos; null si ningún estado usa ese prefijo. */
export function stateFromZip(zip: string): { code: string; name: string } | null {
  if (!/^\d{5}$/.test(zip)) return null;
  const prefix = Number(zip.slice(0, 2));
  const code = ZIP_RANGES.find(([from, to]) => prefix >= from && prefix <= to)?.[2];
  return MX_STATES.find((s) => s.code === code) ?? null;
}

/** Zona y tarifa de un C. P.; null si el C. P. no es de ningún estado. */
export function zoneForZip(
  zones: ShippingZones,
  zip: string
): { zone: "cerca" | "lejos"; price: number; stateName: string } | null {
  const state = stateFromZip(zip);
  if (!state) return null;
  const near = zones.nearStates.includes(state.code);
  return { zone: near ? "cerca" : "lejos", price: near ? zones.nearPrice : zones.farPrice, stateName: state.name };
}

const validZonePrice = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= ZONE_PRICE_MAX;

/** ¿Los montos del formulario sirven? El panel lo revisa antes de guardar. */
export function zonePricesValid(raw: unknown): boolean {
  const z = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return validZonePrice(z.nearPrice) && validZonePrice(z.farPrice);
}

export function normalizeZones(raw: unknown): ShippingZones {
  const z = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const price = (v: unknown, fallback: number) => (validZonePrice(v) ? Math.round((v as number) * 100) / 100 : fallback);
  return {
    nearPrice: price(z.nearPrice, DEFAULT_ZONES.nearPrice),
    farPrice: price(z.farPrice, DEFAULT_ZONES.farPrice),
    nearStates: Array.isArray(z.nearStates)
      ? MX_STATES.map((s) => s.code).filter((c) => (z.nearStates as unknown[]).includes(c))
      : [...DEFAULT_ZONES.nearStates],
  };
}

export interface ShippingOrigin {
  name: string;
  phone: string;
  street: string;
  number: string;
  district: string;
  city: string;
  /** Código de 2 letras (JA, CX, NL…) */
  state: string;
  postalCode: string;
}

export interface ShippingPackage {
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  /** Peso extra por pieza (par o producto) del pedido */
  perPieceKg: number;
}

export interface ShippingConfig {
  mode: ShippingMode;
  carriers: string[];
  /** Permitir servicios con entrega o recolección en sucursal (_od / _do) */
  allowBranch: boolean;
  /** Margen fijo en MXN sobre la tarifa de Envia */
  marginFixed: number;
  /** Margen en % sobre la tarifa de Envia */
  marginPercent: number;
  /** Contratar el seguro de Envia (envia_insurance) por el valor del pedido */
  insure: boolean;
  /** Tarifas por zona (solo cuentan en modo «zonas») */
  zones: ShippingZones;
  origin: ShippingOrigin;
  pkg: ShippingPackage;
  /** Horario de recolección, "HH:MM" */
  pickupFrom: string;
  pickupTo: string;
}

export const DEFAULT_ORIGIN: ShippingOrigin = {
  name: "Oro Nacional",
  phone: "3316083664",
  street: "",
  number: "",
  district: "",
  city: "Guadalajara",
  state: "JA",
  postalCode: "",
};

export const DEFAULT_PACKAGE: ShippingPackage = {
  weightKg: 0.3,
  lengthCm: 15,
  widthCm: 10,
  heightCm: 5,
  perPieceKg: 0.01,
};

export const DEFAULT_SHIPPING_CONFIG: ShippingConfig = {
  mode: "fijo",
  carriers: [...DEFAULT_CARRIERS],
  allowBranch: false,
  marginFixed: 0,
  marginPercent: 0,
  insure: false,
  zones: { ...DEFAULT_ZONES, nearStates: [...DEFAULT_ZONES.nearStates] },
  origin: { ...DEFAULT_ORIGIN },
  pkg: { ...DEFAULT_PACKAGE },
  pickupFrom: "09:00",
  pickupTo: "18:00",
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const num = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

/** Código de estado de 2 letras a partir del código o del nombre; "" si no se reconoce. */
export function stateCode(raw: unknown): string {
  const t = text(raw, 60);
  if (!t) return "";
  const up = t.toUpperCase();
  if (MX_STATES.some((s) => s.code === up)) return up;
  if (up === "DF" || up === "CDMX") return "CX";
  const plain = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z ]/g, "")
      .trim();
  const p = plain(t);
  const found = MX_STATES.find((s) => plain(s.name) === p);
  if (found) return found.code;
  if (p === "mexico" || p === "edomex" || p === "estado de mexico") return "EM";
  if (p.includes("distrito federal") || p === "cdmx" || p.includes("ciudad de mexico")) return "CX";
  return "";
}

export function normalizeOrigin(raw: unknown): ShippingOrigin {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    name: text(o.name, 80) || DEFAULT_ORIGIN.name,
    phone: text(o.phone, 20).replace(/\D/g, "").slice(-10) || DEFAULT_ORIGIN.phone,
    street: text(o.street, 120),
    number: text(o.number, 20),
    district: text(o.district, 80),
    city: text(o.city, 80) || DEFAULT_ORIGIN.city,
    state: stateCode(o.state) || DEFAULT_ORIGIN.state,
    postalCode: /^\d{5}$/.test(text(o.postalCode, 5)) ? text(o.postalCode, 5) : "",
  };
}

export function normalizePackage(raw: unknown): ShippingPackage {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    weightKg: num(p.weightKg, 0.05, 70, DEFAULT_PACKAGE.weightKg),
    lengthCm: num(p.lengthCm, 1, 200, DEFAULT_PACKAGE.lengthCm),
    widthCm: num(p.widthCm, 1, 200, DEFAULT_PACKAGE.widthCm),
    heightCm: num(p.heightCm, 1, 200, DEFAULT_PACKAGE.heightCm),
    perPieceKg: num(p.perPieceKg, 0, 1, DEFAULT_PACKAGE.perPieceKg),
  };
}

/**
 * Configuración limpia a partir de la fila de shipping_settings (o del
 * formulario del panel). Lo que falte o no sea válido toma el valor por omisión.
 */
export function normalizeShippingConfig(raw: unknown): ShippingConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const known = new Set(ENVIA_CARRIERS.map((c) => c.id));
  const carriersRaw = Array.isArray(r.carriers) ? r.carriers : DEFAULT_CARRIERS;
  const carriers = [...new Set(carriersRaw.filter((c): c is string => typeof c === "string" && known.has(c)))];
  const pickupFrom = typeof r.pickupFrom === "string" && TIME_RE.test(r.pickupFrom) ? r.pickupFrom : "09:00";
  const pickupTo = typeof r.pickupTo === "string" && TIME_RE.test(r.pickupTo) ? r.pickupTo : "18:00";
  return {
    mode: r.mode === "envia" || r.mode === "zonas" ? r.mode : "fijo",
    carriers: carriers.length > 0 ? carriers : [...DEFAULT_CARRIERS],
    allowBranch: r.allowBranch === true,
    marginFixed: Math.round(num(r.marginFixed, 0, 5000, 0) * 100) / 100,
    marginPercent: Math.round(num(r.marginPercent, 0, 200, 0) * 100) / 100,
    insure: r.insure === true,
    zones: normalizeZones(r.zones),
    origin: normalizeOrigin(r.origin),
    pkg: normalizePackage(r.pkg),
    pickupFrom: pickupFrom < pickupTo ? pickupFrom : "09:00",
    pickupTo: pickupFrom < pickupTo ? pickupTo : "18:00",
  };
}

/** Fila de shipping_settings → configuración. */
export function configFromRow(row: Record<string, unknown> | null | undefined): ShippingConfig {
  if (!row) return normalizeShippingConfig({});
  return normalizeShippingConfig({
    mode: row.mode,
    carriers: row.carriers,
    allowBranch: row.allow_branch,
    marginFixed: row.margin_fixed,
    marginPercent: row.margin_percent,
    insure: row.insure,
    zones: row.zones,
    origin: row.origin,
    pkg: row.package,
    pickupFrom: row.pickup_from,
    pickupTo: row.pickup_to,
  });
}

/** ¿Las guías se compran con seguro? Las tarifas por zona siempre lo incluyen. */
export function insuresShipments(config: Pick<ShippingConfig, "mode" | "insure">): boolean {
  return config.insure || config.mode === "zonas";
}

/** Configuración → columnas de shipping_settings (zones solo existe con la 077). */
export function configToRow(config: ShippingConfig, has077: boolean): Record<string, unknown> {
  return {
    ...(has077 ? { zones: config.zones } : {}),
    mode: config.mode,
    carriers: config.carriers,
    allow_branch: config.allowBranch,
    margin_fixed: config.marginFixed,
    margin_percent: config.marginPercent,
    insure: config.insure,
    origin: config.origin,
    package: config.pkg,
    pickup_from: config.pickupFrom,
    pickup_to: config.pickupTo,
  };
}

/** ¿El origen tiene lo que Envia pide para cotizar y generar guías? */
export function originComplete(o: ShippingOrigin): boolean {
  return !!(o.name && o.phone && o.street && o.number && o.district && o.city && o.state && /^\d{5}$/.test(o.postalCode));
}

/** Peso del paquete para un pedido con `pieces` piezas (kg, 2 decimales). */
export function packageWeight(pkg: ShippingPackage, pieces: number): number {
  const n = Number.isFinite(pieces) && pieces > 0 ? Math.floor(pieces) : 0;
  return Math.round((pkg.weightKg + pkg.perPieceKg * n) * 100) / 100;
}
