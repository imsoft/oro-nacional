"use client";

// Piezas del panel para las pantallas de la tienda anterior (blog, portada,
// productos por talla, calculadoras, links de pago, mensajes, usuarios):
// encabezados, campos, tablas, diálogos y estados vacíos con el lenguaje de
// Panel.dc.html. Estilos en src/styles/on-panel-kit.css (clases pn-).
import type { CSSProperties, ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";

/**
 * Los diálogos se montan dentro de la raíz .on-panel (y no en <body>) para que
 * les apliquen los estilos del panel (.btn, .in, .lbl...).
 */
const panelRoot = () =>
  typeof document === "undefined" ? undefined : (document.querySelector<HTMLElement>(".on-panel") ?? undefined);

/** Encabezado de una pantalla: subtítulo, descripción y acciones a la derecha. */
export function PanelHead({
  title,
  sub,
  actions,
  back,
}: {
  title?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  /** Enlace o botón para volver, arriba del título */
  back?: ReactNode;
}) {
  return (
    <div className="pn-head">
      <div className="pn-head-t">
        {back && <div className="pn-back">{back}</div>}
        {title && <h2>{title}</h2>}
        {sub && <p className="sub">{sub}</p>}
      </div>
      {actions && <div className="pn-head-a">{actions}</div>}
    </div>
  );
}

/** Tarjeta con título opcional. */
export function PanelCard({
  title,
  sub,
  actions,
  children,
  className = "",
  style,
  id,
}: {
  title?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  id?: string;
}) {
  return (
    <section className={`card ${className}`} style={style} id={id}>
      {(title || actions) && (
        <div className="pn-card-h">
          <div style={{ minWidth: 0 }}>
            {title && <h2>{title}</h2>}
            {sub && <p className="sub">{sub}</p>}
          </div>
          {actions && <div className="pn-head-a">{actions}</div>}
        </div>
      )}
      {!title && sub && <p className="sub">{sub}</p>}
      {children}
    </section>
  );
}

/** Campo con etiqueta visible, ayuda y error (role="alert"). */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
  className = "",
  style,
  required,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  required?: boolean;
}) {
  return (
    <div className={`fld ${className}`} style={style}>
      <label className="lbl" htmlFor={htmlFor}>
        {label}
        {required && (
          <span className="pn-req" aria-hidden="true">
            {" "}
            *
          </span>
        )}
      </label>
      {children}
      {hint && !error && <p className="pn-hint">{hint}</p>}
      {error && (
        <p className="pn-err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Estado vacío dentro de una tarjeta o tabla. */
export function EmptyState({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="pn-empty pn-emptybox">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action && <div style={{ marginTop: 10 }}>{action}</div>}
    </div>
  );
}

/** Indicador de carga pequeño (dentro de botones o tarjetas). */
export function Spinner({ size = 14 }: { size?: number }) {
  return <span className="pn-spin" style={{ width: size, height: size }} aria-hidden="true" />;
}

/** Cifra resumida (total, publicados...). */
export function StatTile({ label, value, tone }: { label: ReactNode; value: ReactNode; tone?: "ok" | "warn" | "bad" | "gold" }) {
  return (
    <div className={`pv pn-stat${tone ? ` t-${tone}` : ""}`}>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

/** Pestañas dentro de una pantalla (no navegan: cambian el contenido). */
export function PanelTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  idBase = "pn-tab",
}: {
  tabs: { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  idBase?: string;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`${idBase}-${t.id}`}
          aria-selected={value === t.id}
          aria-controls={`${idBase}-${t.id}-panel`}
          className={`tb${value === t.id ? " on" : ""}`}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Panel de una pestaña de PanelTabs (mismo idBase). */
export function PanelTabPanel({ id, idBase = "pn-tab", children }: { id: string; idBase?: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`${idBase}-${id}-panel`} aria-labelledby={`${idBase}-${id}`}>
      {children}
    </div>
  );
}

/** Diálogo del panel (Radix): foco atrapado, Esc cierra, título accesible. */
export function PanelDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal container={panelRoot()}>
        <DialogPrimitive.Overlay className="pn-ovl" />
        <DialogPrimitive.Content
          className={`pn-dlg pn-dlg-${size}`}
          {...(description ? {} : { "aria-describedby": undefined })}
        >
          <div className="pn-dlg-h">
            <div style={{ minWidth: 0 }}>
              <DialogPrimitive.Title className="pn-dlg-t">{title}</DialogPrimitive.Title>
              {description && <DialogPrimitive.Description className="sub">{description}</DialogPrimitive.Description>}
            </div>
            <DialogPrimitive.Close className="pn-x" aria-label="Cerrar">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </DialogPrimitive.Close>
          </div>
          <div className="pn-dlg-b">{children}</div>
          {footer && <div className="pn-dlg-f">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * Confirmación (borrar, cancelar...). onConfirm no cierra solo el diálogo:
 * la pantalla decide cuándo cerrarlo, igual que antes con AlertDialog.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirmLabel,
  cancelLabel = "Cancelar",
  onConfirm,
  busy = false,
  busyLabel,
  tone = "danger",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  children?: ReactNode;
  confirmLabel: ReactNode;
  cancelLabel?: ReactNode;
  onConfirm: () => void;
  busy?: boolean;
  busyLabel?: ReactNode;
  tone?: "danger" | "primary";
}) {
  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialogPrimitive.Portal container={panelRoot()}>
        <AlertDialogPrimitive.Overlay className="pn-ovl" />
        <AlertDialogPrimitive.Content className="pn-dlg pn-dlg-sm">
          <div className="pn-dlg-h">
            <AlertDialogPrimitive.Title className="pn-dlg-t">{title}</AlertDialogPrimitive.Title>
          </div>
          <AlertDialogPrimitive.Description asChild>
            <div className="pn-dlg-b">{children}</div>
          </AlertDialogPrimitive.Description>
          <div className="pn-dlg-f">
            <AlertDialogPrimitive.Cancel className="btn btn-line" disabled={busy}>
              {cancelLabel}
            </AlertDialogPrimitive.Cancel>
            <button
              type="button"
              className={`btn ${tone === "danger" ? "btn-danger" : "btn-pri"}`}
              onClick={onConfirm}
              disabled={busy}
            >
              {busy && <Spinner />}
              {busy && busyLabel ? busyLabel : confirmLabel}
            </button>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}

/** Sección plegable (reemplaza al acordeón de shadcn) con <details>. */
export function Disclosure({
  title,
  children,
  defaultOpen,
  meta,
}: {
  title: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  meta?: ReactNode;
}) {
  return (
    <details className="pn-acc" open={defaultOpen}>
      <summary>
        <span className="pn-acc-t">{title}</span>
        {meta && <span className="pn-acc-m">{meta}</span>}
        <svg className="pn-acc-i" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <div className="pn-acc-b">{children}</div>
    </details>
  );
}
