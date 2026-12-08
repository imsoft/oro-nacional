"use client";

import { useSyncExternalStore } from "react";
import {
  selectCustomPairs,
  selectPackagePairs,
  useBroquelCartStore,
} from "@/stores/broquel-cart-store";

/**
 * Pares en el carrito (paquetes listos + pedido personalizado), como el
 * contador del diseño. Vale 0 hasta que el store se rehidrata desde
 * localStorage: así el HTML del servidor y el primer render del cliente
 * coinciden.
 */
export function useCartCount(): number {
  const hydrated = useSyncExternalStore(
    (onChange) => useBroquelCartStore.persist.onFinishHydration(onChange),
    () => useBroquelCartStore.persist.hasHydrated(),
    () => false
  );
  const count = useBroquelCartStore((s) => selectCustomPairs(s) + selectPackagePairs(s));
  return hydrated ? count : 0;
}
