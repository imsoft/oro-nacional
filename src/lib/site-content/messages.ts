// Textos del sitio editables (migración 063): utilidades compartidas entre el
// servidor (src/i18n/request.ts) y el editor en la página (cliente).
//
// Cómo se sabe qué clave pintó cada texto: en el modo edición (Draft Mode de
// Next, solo admins) el servidor envuelve cada texto de messages/*.json con
// marcas invisibles: INICIO + índice de la clave en base 4 + texto + FIN + índice.
// Las marcas viajan por t(), t.rich() y t.raw() igual en componentes de
// servidor y de cliente, así que el editor las encuentra en el DOM y sabe la
// clave exacta sin tocar el código de las páginas. FIN también lleva el índice
// para emparejar bien aunque algún código recorte un texto. Fuera del modo edición no
// se agregan marcas y el HTML queda igual que antes.

export type Messages = Record<string, unknown>;

/** Texto publicado o en borrador por clave ("home.hero.title" → texto). */
export type TextOverrides = Record<string, string>;

// Caracteres invisibles (Unicode «default ignorable»). No se usa U+200B
// porque permite cortar la línea.
export const MARK_START = "⁣";
export const MARK_END = "⁤";
const DIGITS = ["‌", "‍", "⁡", "⁢"];
const DIGIT_COUNT = 6; // 4^6 = 4096 claves
export const MARK_CHARS_RE = /[⁣⁤‌‍⁡⁢]/g;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Lista de claves de texto en el orden del archivo. Los arreglos usan el
 * índice como segmento (shipping.steps.items.0.title).
 */
export function flattenKeys(messages: unknown, prefix = "", out: string[] = []): string[] {
  if (typeof messages === "string") {
    out.push(prefix);
  } else if (Array.isArray(messages)) {
    messages.forEach((item, i) => flattenKeys(item, prefix ? `${prefix}.${i}` : String(i), out));
  } else if (isObject(messages)) {
    for (const k of Object.keys(messages)) flattenKeys(messages[k], prefix ? `${prefix}.${k}` : k, out);
  }
  return out;
}

/** Texto en una ruta, o undefined si no existe o no es texto. */
export function getMessageAt(messages: unknown, key: string): string | undefined {
  let node: unknown = messages;
  for (const part of key.split(".")) {
    if (Array.isArray(node)) node = node[Number(part)];
    else if (isObject(node)) node = node[part];
    else return undefined;
  }
  return typeof node === "string" ? node : undefined;
}

/** Copia de los mensajes con los textos reemplazados (solo claves que ya existen). */
export function applyOverrides<T>(messages: T, overrides: TextOverrides): T {
  const keys = Object.keys(overrides);
  if (keys.length === 0) return messages;
  const copy = structuredClone(messages) as unknown;
  for (const key of keys) {
    const parts = key.split(".");
    let node: unknown = copy;
    for (let i = 0; i < parts.length - 1; i++) {
      if (Array.isArray(node)) node = node[Number(parts[i])];
      else if (isObject(node)) node = node[parts[i]];
      else {
        node = undefined;
        break;
      }
    }
    const last = parts[parts.length - 1];
    if (Array.isArray(node) && typeof node[Number(last)] === "string") node[Number(last)] = overrides[key];
    else if (isObject(node) && typeof node[last] === "string") node[last] = overrides[key];
  }
  return copy as T;
}

function encodeIndex(n: number): string {
  let s = "";
  for (let i = 0; i < DIGIT_COUNT; i++) {
    s = DIGITS[n % 4] + s;
    n = Math.floor(n / 4);
  }
  return s;
}

/** Índice de la clave codificado después de MARK_START o MARK_END, o -1. */
export function decodeIndex(text: string, from: number): number {
  let n = 0;
  for (let i = 0; i < DIGIT_COUNT; i++) {
    const d = DIGITS.indexOf(text[from + i]);
    if (d < 0) return -1;
    n = n * 4 + d;
  }
  return n;
}

export const MARK_LENGTH = 1 + DIGIT_COUNT;

/** Copia de los mensajes con cada texto envuelto en marcas (solo modo edición). */
export function markMessages<T>(messages: T): T {
  let index = 0;
  const walk = (node: unknown): unknown => {
    if (typeof node === "string") {
      const code = encodeIndex(index);
      const marked = MARK_START + code + node + MARK_END + code;
      index++;
      return marked;
    }
    if (Array.isArray(node)) return node.map(walk);
    if (isObject(node)) {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(node)) out[k] = walk(node[k]);
      return out;
    }
    return node;
  };
  return walk(messages) as T;
}

/** Quita las marcas de un texto. */
export const stripMarks = (text: string) => text.replace(MARK_CHARS_RE, "");
