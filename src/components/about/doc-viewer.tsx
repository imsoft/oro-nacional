"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

export interface ViewerDoc {
  title: string;
  /** Imágenes de las páginas, en orden */
  pages: string[];
}

/**
 * Visor de páginas a pantalla completa (pvw del diseño de Nosotros): muestra
 * las páginas de un artículo o una referencia una debajo de otra. Esc o
 * «Cerrar» lo cierran y el foco regresa al botón que lo abrió.
 */
export function DocViewer({ doc, onClose }: { doc: ViewerDoc; onClose: () => void }) {
  const t = useTranslations("aboutPage.viewer");
  const closeRef = useRef<HTMLButtonElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Tab") {
        // El foco alterna entre «Cerrar» y las páginas (que se desplazan con el teclado)
        e.preventDefault();
        (document.activeElement === closeRef.current ? pagesRef.current : closeRef.current)?.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey, true);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [onClose]);

  const total = doc.pages.length;

  return createPortal(
    <div className="on-doc" role="dialog" aria-modal="true" aria-label={doc.title}>
      <div className="on-doc-bar">
        <strong>{doc.title}</strong>
        <button ref={closeRef} type="button" aria-label={t("closeAria", { title: doc.title })} onClick={onClose}>
          {t("close")}
        </button>
      </div>
      <div ref={pagesRef} className="on-doc-pages" tabIndex={0} role="region" aria-label={doc.title}>
        {doc.pages.map((src, i) => (
          <figure key={src}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={t("page", { title: doc.title, n: i + 1 })} loading={i === 0 ? "eager" : "lazy"} />
            {total > 1 && <figcaption>{t("count", { n: i + 1, total })}</figcaption>}
          </figure>
        ))}
      </div>
    </div>,
    document.body
  );
}
