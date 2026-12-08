// Reglas de la tienda guardadas en store_settings (migración 064) — SOLO servidor.
import type { SupabaseClient } from '@supabase/supabase-js';

if (typeof window !== 'undefined') {
  throw new Error('lib/admin/store-rules solo puede usarse en el servidor');
}

export interface StoreRules {
  /** false si la migración 064 no se ha corrido */
  has064: boolean;
  autoHideSoldOut: boolean;
  /** Días para cancelar pedidos con tarjeta sin pagar (0 = nunca) */
  pendingOrderDays: number;
  settingsId: string | null;
}

export async function getStoreRules(admin: SupabaseClient): Promise<StoreRules> {
  // '*' para no romper la consulta si las columnas aún no existen
  const { data, error } = await admin.from('store_settings').select('*').limit(1).maybeSingle();
  if (error) console.error('[Store rules] Lectura:', error.message);
  const row = (data ?? null) as Record<string, unknown> | null;
  const has064 = !!row && 'auto_hide_sold_out' in row;
  return {
    has064,
    autoHideSoldOut: has064 && row?.auto_hide_sold_out === true,
    pendingOrderDays: has064 ? Number(row?.pending_order_days) || 0 : 0,
    settingsId: typeof row?.id === 'string' ? row.id : null,
  };
}

/** Aviso que muestran las rutas del panel cuando falta la 064. */
export const MISSING_064 = 'Falta correr la migración 064 en el SQL Editor de Supabase.';
