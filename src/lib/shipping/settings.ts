// Configuración de envíos con Envia.com (migración 074, tabla shipping_settings).
// Sin dependencias de servidor: la usan el panel (formulario), el servidor
// (cotización, guías) y scripts/test-envia.mjs. Nada secreto vive aquí: el
// token de Envia y el secreto del webhook van en variables de entorno o en
// admin_private_settings.

/** Cómo se cobra el envío en la tienda. */
export type ShippingMode = "fijo" | "envia";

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
    mode: r.mode === "envia" ? "envia" : "fijo",
    carriers: carriers.length > 0 ? carriers : [...DEFAULT_CARRIERS],
    allowBranch: r.allowBranch === true,
    marginFixed: Math.round(num(r.marginFixed, 0, 5000, 0) * 100) / 100,
    marginPercent: Math.round(num(r.marginPercent, 0, 200, 0) * 100) / 100,
    insure: r.insure === true,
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
    origin: row.origin,
    pkg: row.package,
    pickupFrom: row.pickup_from,
    pickupTo: row.pickup_to,
  });
}

/** Configuración → columnas de shipping_settings. */
export function configToRow(config: ShippingConfig): Record<string, unknown> {
  return {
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
