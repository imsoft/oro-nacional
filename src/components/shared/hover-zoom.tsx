"use client";

import { useEffect } from "react";

/**
 * Zoom al pasar el mouse por cualquier foto del sitio (el mismo efecto de los
 * «looks» de la portada y las fotos de paquetes): la foto se acerca y el punto
 * de acercamiento sigue al cursor. Solo con mouse; en pantallas táctiles no
 * hace nada.
 *
 * Funciona por delegación: no hay que tocar cada componente. Se salta logos e
 * íconos (fotos chicas), el encabezado y el pie, diálogos, el visor de zoom, el
 * panel y las fotos que ya traen su propio zoom. Para excluir otra, ponle
 * `data-no-zoom` a ella o a un contenedor.
 */

const ZOOM = 2.2;
const MIN_SIZE = 80;
const SKIP = [
  "header",
  "footer",
  "nav",
  "[role='dialog']",
  "[data-no-zoom]",
  ".on-zoom",
  ".on-panel",
  ".zw",
  ".pkph",
].join(",");

type Saved = {
  transform: string;
  origin: string;
  transition: string;
  clip: HTMLElement;
  /** Estilos del contenedor que se cambian durante el zoom, para regresarlos */
  clipStyle: { overflow: string; borderRadius: string };
  /** Posición y tamaño de la foto sin zoom, relativos al contenedor */
  box: { dx: number; dy: number; w: number; h: number };
};

export function HoverZoom() {
  useEffect(() => {
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const saved = new WeakMap<HTMLImageElement, Saved>();
    let current: HTMLImageElement | null = null;
    let frame = 0;
    let last: { x: number; y: number } | null = null;

    const release = (img: HTMLImageElement | null) => {
      if (!img) return;
      const s = saved.get(img);
      if (!s) return;
      img.style.transform = s.transform;
      img.style.transformOrigin = s.origin;
      // La transición se queda un momento para que la foto regrese suave
      window.setTimeout(() => {
        if (current !== img) img.style.transition = s.transition;
      }, 400);
      s.clip.style.overflow = s.clipStyle.overflow;
      s.clip.style.borderRadius = s.clipStyle.borderRadius;
      saved.delete(img);
    };

    /** Contenedor que recorta la foto; si no hay, no se acerca (se saldría de su lugar). */
    const clipFor = (img: HTMLImageElement): { el: HTMLElement; force: boolean } | null => {
      const parent = img.parentElement;
      if (!parent) return null;
      const ov = getComputedStyle(parent);
      if (/(hidden|clip)/.test(ov.overflow + ov.overflowX + ov.overflowY)) return { el: parent, force: false };
      const a = img.getBoundingClientRect();
      const b = parent.getBoundingClientRect();
      const same = Math.abs(a.width - b.width) < 3 && Math.abs(a.height - b.height) < 3 && Math.abs(a.left - b.left) < 3 && Math.abs(a.top - b.top) < 3;
      return same ? { el: parent, force: true } : null;
    };

    const pick = (x: number, y: number): HTMLImageElement | null => {
      // La foto puede estar debajo de un botón transparente (los que abren el visor)
      for (const el of document.elementsFromPoint(x, y)) {
        if (el instanceof HTMLImageElement) return el;
        if (el === document.body) break;
      }
      return null;
    };

    const eligible = (img: HTMLImageElement) => {
      if (img.closest(SKIP)) return false;
      if (/\.svg(\?|$)/i.test(img.currentSrc || img.src)) return false;
      const r = img.getBoundingClientRect();
      return r.width >= MIN_SIZE && r.height >= MIN_SIZE;
    };

    const update = () => {
      frame = 0;
      if (!last) return;
      const { x, y } = last;
      const img = pick(x, y);
      if (img !== current) {
        release(current);
        current = null;
        if (!img || !eligible(img)) return;
        const clip = clipFor(img);
        if (!clip) return;
        const a = img.getBoundingClientRect();
        const b = clip.el.getBoundingClientRect();
        saved.set(img, {
          transform: img.style.transform,
          origin: img.style.transformOrigin,
          transition: img.style.transition,
          clip: clip.el,
          clipStyle: { overflow: clip.el.style.overflow, borderRadius: clip.el.style.borderRadius },
          box: { dx: a.left - b.left, dy: a.top - b.top, w: a.width, h: a.height },
        });
        if (clip.force) clip.el.style.overflow = "hidden";
        // Esquinas redondeadas o en arco de la foto: el contenedor las toma para
        // que la foto acercada conserve su forma (si ocupa todo el contenedor)
        const radius = getComputedStyle(img).borderRadius;
        const fills = Math.abs(a.width - b.width) < 3 && Math.abs(a.height - b.height) < 3;
        if (fills && radius && !/^0px( 0px)*$/.test(radius) && /^0px( 0px)*$/.test(getComputedStyle(clip.el).borderRadius)) {
          clip.el.style.borderRadius = radius;
        }
        current = img;
      }
      if (!current) return;
      const s = saved.get(current);
      if (!s) return;
      // Se mide contra la foto sin zoom (su contenedor no cambia de tamaño)
      const c = s.clip.getBoundingClientRect();
      const px = Math.min(100, Math.max(0, ((x - c.left - s.box.dx) / s.box.w) * 100));
      const py = Math.min(100, Math.max(0, ((y - c.top - s.box.dy) / s.box.h) * 100));
      current.style.transition = reduce.matches ? "none" : "transform .35s ease-out";
      current.style.transformOrigin = `${px.toFixed(1)}% ${py.toFixed(1)}%`;
      current.style.transform = `${s.transform ? `${s.transform} ` : ""}scale(${ZOOM})`;
    };

    const onMove = (e: MouseEvent) => {
      if (!fine.matches) return;
      last = { x: e.clientX, y: e.clientY };
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onOut = (e: MouseEvent) => {
      if (e.relatedTarget) return; // sigue dentro de la página
      last = null;
      release(current);
      current = null;
    };
    const onScroll = () => {
      if (last && !frame) frame = requestAnimationFrame(update);
    };

    document.addEventListener("mousemove", onMove, { passive: true });
    document.addEventListener("mouseout", onOut);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseout", onOut);
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
      release(current);
    };
  }, []);

  return null;
}
