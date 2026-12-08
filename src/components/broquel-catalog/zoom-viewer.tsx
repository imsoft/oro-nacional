"use client";

import { useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

export interface ZoomPhoto {
  src: string;
  alt: string;
  caption: string;
}

const MAX_SCALE = 6;

/**
 * Visor de fotos a pantalla completa (_clickZoom del diseño): tocar o hacer
 * clic acerca y aleja, la rueda o el pellizco ajustan el zoom y arrastrar
 * mueve la foto. Esc o «Cerrar» lo cierran; tocar fuera de la foto también.
 */
export function ZoomViewer({ photo, onClose }: { photo: ZoomPhoto; onClose: () => void }) {
  const t = useTranslations("bcat.zoom");
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const S = useRef({ s: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, [number, number]>());
  const pinch = useRef({ d0: 0, s0: 1 });
  const drag = useRef<{ x: number; y: number; sx: number; sy: number } | null>(null);
  const moved = useRef(false);

  const apply = useCallback((anim: boolean) => {
    const im = imgRef.current;
    const stage = stageRef.current;
    if (!im || !stage) return;
    const st = S.current;
    const lx = Math.max(0, (im.offsetWidth * st.s - stage.clientWidth) / 2);
    const ly = Math.max(0, (im.offsetHeight * st.s - stage.clientHeight) / 2);
    st.x = Math.max(-lx, Math.min(lx, st.x));
    st.y = Math.max(-ly, Math.min(ly, st.y));
    im.style.transition = anim ? "transform .2s ease" : "none";
    im.style.transform = `translate(${st.x}px, ${st.y}px) scale(${st.s})`;
    im.style.cursor = st.s > 1 ? "zoom-out" : "zoom-in";
  }, []);

  const zoomAt = useCallback(
    (cx: number, cy: number, target: number, anim: boolean) => {
      const stage = stageRef.current;
      if (!stage) return;
      const r = stage.getBoundingClientRect();
      const px = cx - (r.left + r.width / 2);
      const py = cy - (r.top + r.height / 2);
      const st = S.current;
      const s1 = Math.max(1, Math.min(MAX_SCALE, target));
      const k = s1 / st.s;
      st.x = px - (px - st.x) * k;
      st.y = py - (py - st.y) * k;
      st.s = s1;
      if (s1 === 1) {
        st.x = 0;
        st.y = 0;
      }
      apply(anim);
    },
    [apply]
  );

  const zoomCenter = useCallback(
    (factor: number) => zoomAt(window.innerWidth / 2, window.innerHeight / 2, S.current.s * factor, true),
    [zoomAt]
  );

  const dialogRef = useRef<HTMLDivElement>(null);

  // Teclado, bloqueo del scroll de la página, foco atrapado en el visor y
  // regreso del foco al elemento que lo abrió
  useEffect(() => {
    const prev = document.body.style.overflow;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab" && dialogRef.current) {
        const items = [...dialogRef.current.querySelectorAll<HTMLElement>("button")];
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (!dialogRef.current.contains(active)) {
          e.preventDefault();
          first?.focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first?.focus();
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "+" || e.key === "=") zoomCenter(1.4);
      else if (e.key === "-") zoomCenter(1 / 1.4);
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey, true);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [onClose, zoomCenter]);

  // La rueda necesita un listener no pasivo para poder evitar el scroll
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, S.current.s * (e.deltaY < 0 ? 1.25 : 0.8), false);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const dist = () => {
    const [a, b] = [...pts.current.values()];
    return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
  };
  const mid = (): [number, number] => {
    const [a, b] = [...pts.current.values()];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* sin captura */
    }
    pts.current.set(e.pointerId, [e.clientX, e.clientY]);
    moved.current = false;
    const n = pts.current.size;
    if (n === 2) {
      pinch.current = { d0: dist(), s0: S.current.s };
      drag.current = null;
    } else if (n === 1) {
      drag.current = { x: e.clientX, y: e.clientY, sx: S.current.x, sy: S.current.y };
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.current.size === 2) {
      const d = dist();
      if (pinch.current.d0 > 0) {
        const [mx, my] = mid();
        zoomAt(mx, my, (pinch.current.s0 * d) / pinch.current.d0, false);
      }
      moved.current = true;
      return;
    }
    const dr = drag.current;
    if (!dr) return;
    const dx = e.clientX - dr.x;
    const dy = e.clientY - dr.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) moved.current = true;
    if (S.current.s > 1 && moved.current) {
      S.current.x = dr.sx + dx;
      S.current.y = dr.sy + dy;
      apply(false);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.delete(e.pointerId);
    const n = pts.current.size;
    if (n < 2) pinch.current.d0 = 0;
    if (n === 1) {
      const [p] = [...pts.current.values()];
      drag.current = { x: p[0], y: p[1], sx: S.current.x, sy: S.current.y };
      return;
    }
    if (n === 0) {
      drag.current = null;
      if (moved.current || !imgRef.current) return;
      const r = imgRef.current.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) onClose();
      else zoomAt(e.clientX, e.clientY, S.current.s > 1 ? 1 : 2.8, true);
    }
  };

  return createPortal(
    <div ref={dialogRef} className="on-zoom" role="dialog" aria-modal="true" aria-label={photo.alt || t("aria")}>
      <div className="on-zoom-bar">
        <div className="on-zoom-cap">{photo.caption || photo.alt}</div>
        <div className="on-zoom-btns">
          <button type="button" aria-label={t("out")} onClick={() => zoomCenter(1 / 1.5)}>
            −
          </button>
          <button type="button" aria-label={t("in")} onClick={() => zoomCenter(1.5)}>
            +
          </button>
          <button ref={closeRef} type="button" className="wide" aria-label={t("closeAria")} onClick={onClose}>
            {t("close")}
          </button>
        </div>
      </div>
      <div
        ref={stageRef}
        className="on-zoom-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={imgRef} src={photo.src} alt={photo.alt} draggable={false} />
      </div>
      <div className="on-zoom-hint">{t("hint")}</div>
    </div>,
    document.body
  );
}
