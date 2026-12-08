"use client";

import { useSyncExternalStore } from "react";
import { useCartStore } from "@/stores/cart-store";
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
  return (hydrated ? count : 0) + useLegacyCartCount();
}

/**
 * Piezas en el carrito anterior (productos de las páginas viejas). Se suman al
 * contador y el panel del catálogo enlaza a /cart mientras esas páginas existan.
 */
export function useLegacyCartCount(): number {
  const hydrated = useSyncExternalStore(
    (onChange) => useCartStore.persist.onFinishHydration(onChange),
    () => useCartStore.persist.hasHydrated(),
    () => false
  );
  const count = useCartStore((s) => s.getItemCount());
  return hydrated ? count : 0;
}
