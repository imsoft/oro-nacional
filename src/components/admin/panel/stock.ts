import type { PillTone } from "./ui";

/**
 * Estado de existencia de un modelo. Con mínimo 0 no hay aviso: si además no
 * tiene existencia se considera «Sin capturar» (el inventario arranca en 0).
 * La misma regla usa /api/admin/badges para el contador del menú.
 */
export function stockState(m: { stock: number; stock_min: number }): {
  key: "bien" | "bajo" | "agotado" | "sin";
  label: string;
  tone: PillTone;
} {
  if (m.stock_min > 0 && m.stock === 0) return { key: "agotado", label: "Agotado", tone: "bad" };
  if (m.stock_min > 0 && m.stock <= m.stock_min) return { key: "bajo", label: "Bajo", tone: "warn" };
  if (m.stock_min === 0 && m.stock === 0) return { key: "sin", label: "Sin capturar", tone: "mute" };
  return { key: "bien", label: "Bien", tone: "ok" };
}
