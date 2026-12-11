"use client";

// «Pausar ventas en línea» (Configuración, migración 075). El layout lo lee en
// el servidor (getCachedSalesPaused) y lo pasa aquí. Los administradores no
// ven la pausa: pueden armar y pagar pedidos para probar (el servidor también
// los deja pasar). A los demás se les muestra «Sin existencia».
import { createContext, useContext, type ReactNode } from "react";
import { useAuthStore } from "@/stores/auth-store";

const SalesStatusContext = createContext(false);

export function SalesStatusProvider({ paused, children }: { paused: boolean; children: ReactNode }) {
  return <SalesStatusContext.Provider value={paused}>{children}</SalesStatusContext.Provider>;
}

/** true si las ventas están en pausa para quien navega (nunca para un administrador). */
export function useSalesPaused(): boolean {
  const paused = useContext(SalesStatusContext);
  const isAdmin = useAuthStore((s) => s.isAdmin);
  return paused && !isAdmin;
}

/** true si la pausa está activa, aunque quien navega sea administrador (para avisarle). */
export function useSalesPausedGlobal(): boolean {
  return useContext(SalesStatusContext);
}
