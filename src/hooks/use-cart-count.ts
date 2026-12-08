"use client";

import { useSyncExternalStore } from "react";
import { useCartStore } from "@/stores/cart-store";

/**
 * Número de piezas en el carrito, en 0 hasta que el store se rehidrata desde
 * localStorage: así el HTML del servidor y el primer render del cliente
 * coinciden.
 */
export function useCartCount(): number {
  const hydrated = useSyncExternalStore(
    (onChange) => useCartStore.persist.onFinishHydration(onChange),
    () => useCartStore.persist.hasHydrated(),
    () => false
  );
  const count = useCartStore((state) => state.getItemCount());
  return hydrated ? count : 0;
}
