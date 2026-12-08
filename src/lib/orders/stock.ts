// Inventario del catálogo de broqueles al cobrarse un pedido — SOLO servidor.
// La resta la hace la función apply_broquel_order_stock (migración 064) en una
// sola transacción y una sola vez por pedido. Sin la 064 no se descuenta nada.

import type { SupabaseClient } from '@supabase/supabase-js';
import { CATALOG_PATHS, revalidateCatalogPdfs, revalidateLocalized } from '@/lib/admin/server';

if (typeof window !== 'undefined') {
  throw new Error('orders/stock solo puede usarse en el servidor');
}

export interface StockChange {
  code: string;
  stock: number;
  /** Se ocultó por agotarse («Desactivar solo los modelos que se agoten») */
  hidden: boolean;
}

/**
 * Descuenta los pares de un pedido de broqueles ya pagado. Idempotente: la
 * pueden llamar el webhook, la página de confirmación y el panel (transferencia
 * confirmada) sin descontar dos veces. Si algún modelo se ocultó, regenera
 * /catalog y el inicio en es y en. Nunca lanza: un error se registra y el
 * cobro sigue su curso.
 */
export async function applyBroquelOrderStock(admin: SupabaseClient, orderId: string): Promise<StockChange[]> {
  try {
    const { data, error } = await admin.rpc('apply_broquel_order_stock', { p_order_id: orderId });
    if (error) {
      // Sin la migración 064 la función no existe: no hay inventario que mover
      console.warn('[Stock] No se descontó la existencia (¿falta la migración 064?):', error.message);
      return [];
    }
    const changes: StockChange[] = ((data ?? []) as Array<{ r_code: string; r_stock: number; r_hidden: boolean }>).map(
      (r) => ({ code: r.r_code, stock: Number(r.r_stock), hidden: !!r.r_hidden })
    );
    const hidden = changes.filter((c) => c.hidden);
    if (hidden.length > 0) {
      console.log('[Stock] Modelos ocultos por agotarse:', hidden.map((c) => c.code).join(', '));
      try {
        revalidateLocalized(CATALOG_PATHS);
        revalidateCatalogPdfs();
      } catch (error) {
        console.warn('[Stock] No se pudo regenerar el catálogo:', error);
      }
    }
    return changes;
  } catch (error) {
    console.error('[Stock] Error al descontar la existencia:', error);
    return [];
  }
}
