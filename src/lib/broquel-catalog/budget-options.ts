// «3 opciones por presupuesto» del panel (función _pkGen de Panel.dc.html).
// Arma tres mezclas distintas de modelos para un paquete de N pares cuyo total,
// con el descuento del paquete, ronde el presupuesto (±5 %).
// Sin dependencias: lo usa la ruta /api/admin/catalog/opciones con los precios del servidor.

/** Modelo que puede entrar en una opción. */
export interface BudgetPoolModel {
  code: string;
  /** Precio por par (MXN) */
  price: number;
  family: string;
  /** Pares que puede aportar como máximo (existencia o tope por modelo) */
  cap: number;
}

export interface BudgetOption {
  /** Familias con más pares, separadas por « · » */
  title: string;
  /** clave → pares */
  contents: Record<string, number>;
}

export type BudgetResult =
  | { ok: true; options: BudgetOption[]; range: { lo: number; hi: number } }
  | { ok: false; error: string; range?: { lo: number; hi: number } };

/** Pares máximos de un mismo modelo en una opción (como en el diseño). */
export const BUDGET_MAX_PER_MODEL = 3;

/** Generador pseudoaleatorio con semilla (mulberry32): mismo presupuesto, mismas opciones. */
function seeded(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Candidate {
  q: Record<string, number>;
  err: number;
  sig: string;
  ov: number;
  nm: number;
  n3: number;
  ok: boolean;
}

/**
 * @param pairs pares del paquete (15, 20, 30, 60 o 90)
 * @param budget presupuesto del paquete en MXN, ya con descuento
 * @param discount descuento del paquete (%)
 * @param pool modelos disponibles con precio y existencia
 * @param familyName nombre visible de una familia
 */
export function buildBudgetOptions(
  pairs: number,
  budget: number,
  discount: number,
  pool: BudgetPoolModel[],
  familyName: (key: string) => string
): BudgetResult {
  const n = pairs;
  const capOf = (p: BudgetPoolModel) => Math.max(0, Math.min(BUDGET_MAX_PER_MODEL, p.cap));
  const f = 1 - discount / 100;
  const T = budget / f; // total sin descuento que hay que alcanzar
  const asc = pool.slice().sort((a, b) => a.price - b.price);
  const desc = asc.slice().reverse();
  const fill = (arr: BudgetPoolModel[]) => {
    let left = n;
    let t = 0;
    for (let i = 0; i < arr.length && left > 0; i++) {
      const k = Math.min(capOf(arr[i]), left);
      t += k * arr[i].price;
      left -= k;
    }
    return left > 0 ? null : t;
  };
  const lo = fill(asc);
  const hi = fill(desc);
  if (lo === null || hi === null) {
    return { ok: false, error: `No hay suficientes modelos con existencia para armar ${n} pares.` };
  }
  const range = { lo: Math.round(lo * f), hi: Math.round(hi * f) };
  if (budget < range.lo * 0.95 || budget > range.hi * 1.05) {
    return {
      ok: false,
      error:
        budget < range.lo
          ? `El presupuesto es muy bajo para ${n} pares.`
          : "El presupuesto es muy alto: con los modelos que hay no se alcanza.",
      range,
    };
  }

  const byC = new Map(pool.map((p) => [p.code, p]));
  const seed = n * 1000003 + Math.round(budget) * 7919;
  const used: Record<string, number> = {};
  const sigs = new Set<string>();
  const out: BudgetOption[] = [];
  const tol = T * 0.04;
  const maxE = T * 0.05;
  // Todas las familias deben aparecer si caben, y Figuras 3D (BD) con varios modelos
  const famN: Record<string, number> = {};
  pool.forEach((p) => {
    famN[p.family] = (famN[p.family] || 0) + 1;
  });
  const need3 = Math.min(famN.BD || 0, n >= 90 ? 5 : n >= 60 ? 4 : n >= 30 ? 3 : n >= 20 ? 2 : 1);
  const minFam = (k: string) => (k === "BD" ? need3 : 0);

  for (let o = 0; o < 3; o++) {
    let best = null as Candidate | null;
    for (let prot = 1; prot >= 0 && !best; prot--) {
      for (let lvl = 1; lvl <= 3; lvl++) {
        const capE = (p: BudgetPoolModel) => Math.min(lvl, capOf(p));
        for (let att = 0; att < 10; att++) {
          const rnd = seeded(seed + o * 977 + lvl * 4001 + att * 131);
          const key: Record<string, number> = {};
          pool.forEach((p) => {
            key[p.code] = (used[p.code] || 0) * 10 + rnd();
          });
          const byFam: Record<string, BudgetPoolModel[]> = {};
          pool.forEach((p) => {
            if (capE(p) > 0) (byFam[p.family] = byFam[p.family] || []).push(p);
          });
          const fams = Object.keys(byFam).sort(() => rnd() - 0.5);
          fams.forEach((k) => byFam[k].sort((a, b) => key[a.code] - key[b.code]));
          const q: Record<string, number> = {};
          const ptr: Record<string, number> = {};
          let tot = 0;
          fams.forEach((k) => {
            ptr[k] = 0;
          });
          if (prot) {
            fams.forEach((k) => {
              const m = minFam(k);
              for (let t = 0; t < byFam[k].length && t < m && tot < n; t++) {
                q[byFam[k][t].code] = 1;
                tot++;
              }
            });
          }
          const fmod = (k: string) => Object.keys(q).filter((c) => byC.get(c)!.family === k).length;
          // Reparte pares familia por familia hasta completar el paquete
          for (let g = 0; g < 2000 && tot < n; g++) {
            let moved = false;
            for (let fi = 0; fi < fams.length && tot < n; fi++) {
              const k = fams[fi];
              const L = byFam[k];
              for (let t = 0; t < L.length; t++) {
                const p = L[(ptr[k] + t) % L.length];
                if ((q[p.code] || 0) < capE(p)) {
                  q[p.code] = (q[p.code] || 0) + 1;
                  tot++;
                  ptr[k] = (ptr[k] + t + 1) % L.length;
                  moved = true;
                  break;
                }
              }
            }
            if (!moved) break;
          }
          if (tot < n) continue;
          let sum = Object.keys(q).reduce((t, c) => t + q[c] * byC.get(c)!.price, 0);
          // 1) Acercar el total al presupuesto cambiando un par por otro
          for (let it = 0; it < 9000 && Math.abs(T - sum) > tol * 0.6; it++) {
            const diff = T - sum;
            const h = Object.keys(q);
            const a = byC.get(h[Math.floor(rnd() * h.length)])!;
            if (prot && q[a.code] === 1 && fmod(a.family) <= minFam(a.family)) continue;
            let b = pool[Math.floor(rnd() * pool.length)];
            const b2 = pool[Math.floor(rnd() * pool.length)];
            if (((q[b2.code] || 0) === 0 ? 0 : 1) + (used[b2.code] || 0) < ((q[b.code] || 0) === 0 ? 0 : 1) + (used[b.code] || 0)) {
              b = b2;
            }
            if (b.code === a.code || (q[b.code] || 0) >= capE(b)) continue;
            if (Math.abs(diff - (b.price - a.price)) < Math.abs(diff)) {
              q[a.code]--;
              if (!q[a.code]) delete q[a.code];
              q[b.code] = (q[b.code] || 0) + 1;
              sum += b.price - a.price;
            }
          }
          // 2) Más variedad: cambiar pares repetidos por modelos que aún no están
          for (let it = 0; it < 4000; it++) {
            const rep = Object.keys(q).filter((c) => q[c] > 1);
            if (!rep.length) break;
            rep.sort((x, y) => q[y] - q[x]);
            const a = byC.get(rep[Math.floor(rnd() * Math.min(rep.length, 3))])!;
            const b = pool[Math.floor(rnd() * pool.length)];
            if (q[b.code] || (used[b.code] || 0) > 1) continue;
            const ns = sum + b.price - a.price;
            if (Math.abs(T - ns) > tol * 0.9 && Math.abs(T - ns) > Math.abs(T - sum)) continue;
            q[a.code]--;
            q[b.code] = 1;
            sum = ns;
          }
          const sig = Object.keys(q)
            .sort()
            .map((c) => `${c}:${q[c]}`)
            .join(",");
          const err = Math.abs(T - sum);
          if (sigs.has(sig) || err > maxE) continue;
          const ks = Object.keys(q);
          const cand: Candidate = {
            q: { ...q },
            err,
            sig,
            ov: ks.filter((c) => used[c]).length,
            nm: ks.length,
            n3: ks.filter((c) => q[c] === 3).length,
            ok: err <= tol,
          };
          const sc = (x: Candidate) => {
            const ks2 = Object.keys(x.q);
            const nb = ks2.filter((c) => byC.get(c)!.family === "BD").length;
            const nf = new Set(ks2.map((c) => byC.get(c)!.family)).size;
            return x.nm - 0.5 * x.ov - 2 * x.n3 - 0.3 * ks2.filter((c) => x.q[c] === 2).length + 0.8 * nf - 4 * Math.max(0, need3 - nb);
          };
          const better = (x: Candidate, y: Candidate) =>
            x.ok !== y.ok ? x.ok : sc(x) !== sc(y) ? sc(x) > sc(y) : x.err < y.err;
          if (!best || better(cand, best)) best = cand;
        }
        if (best && best.ok) break;
      }
    }
    if (!best) {
      return { ok: false, error: "No se pudieron armar 3 opciones distintas. Prueba con otro presupuesto.", range };
    }
    const chosen = best;
    sigs.add(chosen.sig);
    const fp: Record<string, number> = {};
    Object.keys(chosen.q).forEach((c) => {
      used[c] = (used[c] || 0) + 1;
      const fam = byC.get(c)!.family;
      fp[fam] = (fp[fam] || 0) + chosen.q[c];
    });
    const title = Object.keys(fp)
      .sort((a, b) => fp[b] - fp[a])
      .slice(0, 3)
      .map(familyName)
      .join(" · ");
    out.push({ title, contents: chosen.q });
  }
  return { ok: true, options: out, range };
}
