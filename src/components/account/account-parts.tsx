"use client";

import type { InputHTMLAttributes, ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { Link } from "@/i18n/routing";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";

/**
 * Piezas comunes de las pantallas de cuenta (estilos en
 * src/styles/on-account.css). Solo presentación: la lógica de cada página
 * (Supabase Auth, validaciones y redirecciones) vive en la página.
 */

/** Encabezado del sitio + contenido con el lenguaje del rediseño + pie. */
export function AccountPage({
  children,
  width = "narrow",
}: {
  children: ReactNode;
  width?: "narrow" | "mid" | "wide";
}) {
  return (
    <>
      <Navbar />
      <main className="on-site on-account">
        <div className={`wrap acc-main${width === "wide" ? "" : ` ${width}`}`}>{children}</div>
      </main>
      <Footer />
    </>
  );
}

/** Eyebrow, título (h1) y entrada, con enlace opcional para volver. */
export function AccountHead({
  eyebrow,
  title,
  lead,
  back,
}: {
  eyebrow?: string;
  title: ReactNode;
  lead?: ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <header className="acc-head">
      {back && (
        <Link href={back.href} className="acc-back">
          <ArrowLeft size={16} aria-hidden="true" />
          {back.label}
        </Link>
      )}
      {eyebrow && <div className="eyebrow">{eyebrow}</div>}
      <h1>{title}</h1>
      {lead && <p className="acc-lead">{lead}</p>}
    </header>
  );
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & { id: string };

/** Campo con etiqueta visible (Contacto.dc.html: .fld). */
export function Field({
  label,
  hint,
  children,
  ...input
}: InputProps & { label: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  const hintId = hint ? `${input.id}-hint` : undefined;
  return (
    <div className="fld">
      <label htmlFor={input.id}>{label}</label>
      <input aria-describedby={hintId} {...input} />
      {hint && (
        <p id={hintId} className="acc-hint">
          {hint}
        </p>
      )}
      {children}
    </div>
  );
}

/**
 * Campo de contraseña. Si se pasa `onToggle`, muestra el botón para ver u
 * ocultar el texto (con nombre accesible).
 */
export function PasswordField({
  label,
  hint,
  visible,
  onToggle,
  toggleIcon,
  children,
  ...input
}: Omit<InputProps, "type"> & {
  label: ReactNode;
  hint?: ReactNode;
  visible: boolean;
  onToggle?: () => void;
  /** Icono alternativo para el botón (p. ej. confirmación correcta). */
  toggleIcon?: ReactNode;
  children?: ReactNode;
}) {
  const t = useTranslations("auth");
  const hintId = hint ? `${input.id}-hint` : undefined;
  return (
    <div className="fld">
      <label htmlFor={input.id}>{label}</label>
      <div className="acc-pw">
        <input type={visible ? "text" : "password"} aria-describedby={hintId} {...input} />
        {onToggle && (
          <button
            type="button"
            className="acc-eye"
            onClick={onToggle}
            disabled={input.disabled}
            aria-label={visible ? t("hidePassword") : t("showPassword")}
            aria-pressed={visible}
            aria-controls={input.id}
          >
            {toggleIcon ?? (visible ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />)}
          </button>
        )}
      </div>
      {hint && (
        <p id={hintId} className="acc-hint">
          {hint}
        </p>
      )}
      {children}
    </div>
  );
}

/** Aviso de error (role="alert"), de éxito o informativo (role="status"). */
export function Notice({ tone, children }: { tone: "ok" | "bad" | "info"; children: ReactNode }) {
  return (
    <div className={`acc-alert ${tone}`} role={tone === "bad" ? "alert" : "status"}>
      {children}
    </div>
  );
}
