// Carrito del catálogo de broqueles (rediseño 2026).
//
// Replica el estado del diseño (Catalogo.dc.html, on_cart_v2):
// - qty:  pares por clave de modelo del pedido personalizado (pedido libre o paquete a medida)
// - pack: tamaño del paquete personalizado elegido (0 = pedido libre; si no, los pares de un paquete de la tienda)
// - pkgs: paquetes listos en el pedido, por clave de variante ('15', '20'... o '15:1' para opciones)
//
// Solo guarda cantidades. Los precios los resuelve el servidor (catálogo y cobro);
// así un precio viejo en el navegador nunca llega al total.
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

/**
 * Tamaño del paquete personalizado: 0 = pedido libre; si no, los pares de uno
 * de los paquetes de la tienda (los ofrece el catálogo con customPackSizes; el
 * servidor vuelve a comprobar que exista antes de aplicar su descuento).
 */
export type CustomPackSize = number;

/** Tope de pares de un paquete (igual que PACKAGE_MAX_PAIRS de broquel-catalog/packages). */
const MAX_PACK_PAIRS = 500;

/** Tope de pares por modelo en el campo numérico (igual que el diseño). */
export const MAX_PAIRS_PER_MODEL = 999;

interface BroquelCartState {
  qty: Record<string, number>;
  pack: CustomPackSize;
  pkgs: Record<string, number>;
  /** Panel lateral abierto (no se guarda) */
  open: boolean;

  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
  setPack: (pack: CustomPackSize) => void;
  /** Fija los pares de un modelo respetando el tope del paquete personalizado. */
  setPairs: (code: string, pairs: number) => void;
  addPair: (code: string) => void;
  removePair: (code: string) => void;
  addPackage: (key: string) => void;
  removePackage: (key: string) => void;
  clear: () => void;
  /**
   * Quita del carrito los modelos y paquetes que ya no están a la venta
   * (ocultos, pasados a próximos o borrados), para que no ocupen lugar. Si se
   * pasan los tamaños de paquete personalizado vigentes y el elegido ya no
   * está, vuelve a pedido libre.
   */
  prune: (
    validCodes: ReadonlySet<string>,
    validPackages: ReadonlySet<string>,
    validPackSizes?: ReadonlySet<number>
  ) => void;
}

const sumPairs = (qty: Record<string, number>) =>
  Object.values(qty).reduce((a, n) => a + n, 0);

const isPackSize = (n: unknown): n is CustomPackSize =>
  typeof n === "number" && Number.isInteger(n) && (n === 0 || (n >= 2 && n <= MAX_PACK_PAIRS));

export const useBroquelCartStore = create<BroquelCartState>()(
  persist(
    (set, get) => ({
      qty: {},
      pack: 0,
      pkgs: {},
      open: false,

      setOpen: (open) => set({ open }),
      toggleOpen: () => set((s) => ({ open: !s.open })),
      setPack: (pack) => set({ pack }),

      setPairs: (code, pairs) =>
        set((s) => {
          const current = s.qty[code] || 0;
          const cap = s.pack || Infinity;
          let n = Math.floor(Number.isFinite(pairs) ? pairs : 0);
          n = Math.max(0, Math.min(n, MAX_PAIRS_PER_MODEL));
          // Con paquete personalizado no se pasa del tamaño elegido. Solo limita al
          // subir: si ya se pasó (cambió a un paquete menor), «−» quita de uno en uno.
          if (n > current) {
            const room = cap - (sumPairs(s.qty) - current);
            if (n > room) n = Math.max(current, room);
          }
          const qty = { ...s.qty };
          if (n <= 0) delete qty[code];
          else qty[code] = n;
          return { qty };
        }),

      addPair: (code) => {
        const s = get();
        const cap = s.pack || Infinity;
        if (sumPairs(s.qty) >= cap) return;
        get().setPairs(code, (s.qty[code] || 0) + 1);
      },

      removePair: (code) => get().setPairs(code, (get().qty[code] || 0) - 1),

      addPackage: (key) =>
        set((s) => ({ pkgs: { ...s.pkgs, [key]: (s.pkgs[key] || 0) + 1 } })),

      removePackage: (key) =>
        set((s) => {
          const pkgs = { ...s.pkgs };
          if ((pkgs[key] || 0) <= 1) delete pkgs[key];
          else pkgs[key] -= 1;
          return { pkgs };
        }),

      clear: () => set({ qty: {}, pkgs: {}, pack: 0 }),

      prune: (validCodes, validPackages, validPackSizes) =>
        set((s) => {
          const qtyKeys = Object.keys(s.qty).filter((k) => !validCodes.has(k));
          const pkgKeys = Object.keys(s.pkgs).filter((k) => !validPackages.has(k));
          const packGone = !!validPackSizes && s.pack !== 0 && !validPackSizes.has(s.pack);
          if (qtyKeys.length === 0 && pkgKeys.length === 0 && !packGone) return s;
          const qty = { ...s.qty };
          const pkgs = { ...s.pkgs };
          qtyKeys.forEach((k) => delete qty[k]);
          pkgKeys.forEach((k) => delete pkgs[k]);
          return { qty, pkgs, ...(packGone ? { pack: 0 } : {}) };
        }),
    }),
    {
      name: "on-broquel-cart",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ qty: s.qty, pack: s.pack, pkgs: s.pkgs }),
      // Datos guardados dañados o de otra versión: se limpian a valores válidos
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<BroquelCartState>;
        const clean = (o: unknown) =>
          Object.fromEntries(
            Object.entries((o && typeof o === "object" ? o : {}) as Record<string, unknown>)
              .filter(([, v]) => typeof v === "number" && Number.isFinite(v) && v > 0)
              .map(([k, v]) => [k, Math.floor(v as number)])
          );
        return {
          ...current,
          qty: clean(p.qty),
          pkgs: clean(p.pkgs),
          pack: isPackSize(p.pack) ? p.pack : 0,
        };
      },
    }
  )
);

/** Pares del pedido personalizado. */
export const selectCustomPairs = (s: Pick<BroquelCartState, "qty">) => sumPairs(s.qty);

/**
 * Pares de los paquetes listos. La clave de variante empieza con los pares
 * del paquete ('15' o '15:1').
 */
export const selectPackagePairs = (s: Pick<BroquelCartState, "pkgs">) =>
  Object.entries(s.pkgs).reduce((a, [key, cnt]) => a + (parseInt(key, 10) || 0) * cnt, 0);
