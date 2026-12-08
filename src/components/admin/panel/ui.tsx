"use client";

// Piezas pequeñas del panel con las clases de Panel.dc.html (on-panel.css).
import type { ReactNode } from "react";

export function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

export type PillTone = "ok" | "warn" | "bad" | "info" | "mute" | "org" | "teal" | "pink" | "vio";

export function Pill({ tone, children }: { tone: PillTone; children: ReactNode }) {
  return <span className={`pill p-${tone}`}>{children}</span>;
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="sw"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <i />
    </button>
  );
}

export function PanelLoading({ text = "Cargando…" }: { text?: string }) {
  return (
    <div className="pn-loading" role="status">
      <span
        className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-[#C5AB78] border-t-transparent"
        aria-hidden="true"
      />
      {text}
    </div>
  );
}

export function PanelError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="pn-alert bad" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="btn btn-line btn-sm" onClick={onRetry}>
          Reintentar
        </button>
      )}
    </div>
  );
}

export const money = (value: number | null | undefined, currency = "MXN") =>
  value == null || !Number.isFinite(value)
    ? "—"
    : new Intl.NumberFormat("es-MX", {
        style: "currency",
        currency,
        maximumFractionDigits: 2,
        minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
      }).format(value);

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "2-digit" });

/** Avisa al menú que recargue sus contadores (pedidos, prospectos, existencias). */
export function refreshPanelBadges() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("admin:badges"));
}
