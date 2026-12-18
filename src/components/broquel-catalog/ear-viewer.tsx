"use client";

import type { CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { BroquelModel, BroquelViewerShape } from "@/lib/broquel-catalog/types";

/** Foto de la oreja artificial (6 cm de alto) del diseño. */
export const EAR_PHOTO = "/rediseno/catalogo/oreja.jpg";

/** Degradados del oro y la piedra; se pintan una sola vez en la página. */
export function EarGradients() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <radialGradient id="gGold" cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor="#FFF4CC" />
          <stop offset=".35" stopColor="#E3C777" />
          <stop offset=".75" stopColor="#B8923F" />
          <stop offset="1" stopColor="#876722" />
        </radialGradient>
        <radialGradient id="gStone" cx="40%" cy="35%" r="75%">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset=".6" stopColor="#E9EEF3" />
          <stop offset="1" stopColor="#B9C3CD" />
        </radialGradient>
      </defs>
    </svg>
  );
}

function StudShape({ shape }: { shape: Exclude<BroquelViewerShape, "foto"> }) {
  switch (shape) {
    case "bola":
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="48" fill="url(#gGold)" />
          <ellipse cx="36" cy="30" rx="13" ry="9" fill="#fff" opacity=".42" />
        </svg>
      );
    case "bisel":
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="48" fill="url(#gGold)" />
          <circle cx="50" cy="50" r="35" fill="#A8873F" />
          <circle cx="50" cy="50" r="32" fill="url(#gStone)" />
          <path d="M50 20v60M20 50h60M29 29l42 42M71 29 29 71" stroke="#fff" strokeOpacity=".55" strokeWidth="1.6" />
        </svg>
      );
    case "hongo":
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="48" fill="url(#gGold)" />
          <g stroke="#fff" strokeOpacity=".3" strokeWidth="2.4">
            <path d="M50 4v92M4 50h92M17 17l66 66M83 17 17 83" />
          </g>
          <circle cx="50" cy="50" r="9" fill="#fff" opacity=".22" />
        </svg>
      );
    case "corazon":
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <path d="M50 92C8 63 2 38 17 21 30 8 46 13 50 28 54 13 70 8 83 21 98 38 92 63 50 92Z" fill="url(#gGold)" />
          <path d="M50 82C19 60 15 41 25 29 34 20 46 23 50 34 54 23 66 20 75 29 85 41 81 60 50 82Z" fill="url(#gStone)" />
          <path d="M50 34v46M25 29l25 14 25-14M20 52l30-9 30 9" stroke="#fff" strokeOpacity=".55" strokeWidth="1.4" fill="none" />
        </svg>
      );
    case "arracada":
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="46" fill="none" stroke="url(#gGold)" strokeWidth="7" />
          <circle cx="50" cy="50" r="42.6" fill="none" stroke="#fff" strokeOpacity=".3" strokeWidth="1.4" />
        </svg>
      );
  }
}

/** Medida en texto: 2,5 mm en español; 2.5 mm en inglés. */
export function mmText(mm: number, locale: string): string {
  const n = locale === "es" ? String(mm).replace(".", ",") : String(mm);
  return `${n} mm`;
}

/**
 * Posición y tamaño del broquel sobre la foto (studStyle del diseño): el ancho
 * de la foto equivale a 2.1 % por milímetro; el lóbulo está en 35 % / 80.1 %.
 */
function studStyle(model: BroquelModel, shape: BroquelViewerShape, mm: number): CSSProperties {
  if (shape === "foto" && model.face) {
    const { width: w, height: h } = model.face;
    return {
      left: "35%",
      top: "72%",
      width: `${(mm * (w / Math.max(w, h)) * 2.1).toFixed(2)}%`,
      aspectRatio: `${w} / ${h}`,
      transform: "translate(-50%, -50%)",
    };
  }
  const hoop = shape === "arracada";
  return {
    left: "35%",
    top: hoop ? `${(80.1 + (mm * 2.1 * (600 / 880)) / 2 - 1.5).toFixed(2)}%` : "80.1%",
    width: `${(mm * 2.1).toFixed(2)}%`,
    aspectRatio: "1",
    transform: "translate(-50%, -50%)",
  };
}

interface EarViewerProps {
  model: BroquelModel;
  shape: BroquelViewerShape;
  /** Medida en número (#) en lugar de milímetros */
  numbered: boolean;
}

/** Columna «En la oreja» de una familia (aside.earc del diseño). */
export function EarViewer({ model, shape, numbered }: EarViewerProps) {
  const t = useTranslations("bcat.ear");
  const locale = useLocale();
  const mm = model.measureMm ?? 0;
  // Sin medida (solo pasa con foto real) la etiqueta lleva solo la clave
  const label =
    model.measureMm == null
      ? null
      : numbered
        ? `#${mm} · ≈ ${mmText(mm, locale)}`
        : `${model.measureApprox ? t("approx") + " " : ""}${mmText(mm, locale)}`;

  return (
    <aside className="earc" aria-label={t("aria")} data-no-zoom={model.earPhoto ? undefined : true}>
      <div className="earc-t">{t("title")}</div>
      <div className={`ear-box${model.earPhoto ? " ear-real" : ""}`}>
        {model.earPhoto ? (
          // Foto real del modelo en la oreja (Productos › Fotos en oreja)
          // eslint-disable-next-line @next/next/no-img-element
          <img src={model.earPhoto} alt={t("realAlt", { code: model.code })} />
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={EAR_PHOTO} alt={t("photoAlt")} data-nozoom="1" />
            <div className="stud" style={studStyle(model, shape, mm)}>
              {shape === "foto" ? (
                model.face?.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={model.face.photo} alt="" />
                ) : null
              ) : (
                <StudShape shape={shape} />
              )}
            </div>
            <div className="ear-cm" aria-hidden="true">
              <span>1 cm</span>
              <i />
            </div>
          </>
        )}
        <div className="ear-lab">
          <span>{model.code}</span>
          {label && ` · ${label}`}
        </div>
      </div>
    </aside>
  );
}
