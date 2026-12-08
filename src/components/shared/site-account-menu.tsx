"use client";

import { useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/routing";
import { useAuthStore } from "@/stores/auth-store";
import { Chevron } from "./site-nav";
import { enterEditMode } from "@/lib/site-content/client";

function UserIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.2-4 4.3-6 8-6s6.8 2 8 6" />
    </svg>
  );
}

/**
 * Acceso a la cuenta en el encabezado.
 *
 * - Admin: el menú «Administración» del diseño (<details class="usr">), con el
 *   correo de la sesión, el enlace al panel y «Cerrar sesión».
 * - Cliente con sesión: mismo menú, pero con un disparador discreto
 *   («Mi cuenta», estilo .hbtn) y sus enlaces de perfil, pedidos y favoritos.
 * - Visitante: enlace discreto «Iniciar sesión».
 *
 * El diseño solo muestra el caso admin; los otros dos son equivalentes mínimos.
 */
export function SiteAccountMenu() {
  const t = useTranslations("site.account");
  const pathname = usePathname();
  const locale = useLocale();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const user = useAuthStore((s) => s.user);
  const isAdmin = useAuthStore((s) => s.hasCheckedSession && s.isAdmin);
  // Hasta verificar la sesión se muestra como visitante, para que el HTML del
  // servidor y el del cliente coincidan.
  const isAuthenticated = useAuthStore((s) => s.hasCheckedSession && s.isAuthenticated);
  const logout = useAuthStore((s) => s.logout);

  // Cerrar el menú al navegar, al hacer clic fuera o con Escape
  useEffect(() => {
    if (detailsRef.current) detailsRef.current.open = false;
  }, [pathname]);

  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const el = detailsRef.current;
      if (el?.open && !el.contains(e.target as Node)) el.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      const el = detailsRef.current;
      if (e.key === "Escape" && el?.open) {
        el.open = false;
        el.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!isAuthenticated) {
    return (
      <Link href="/login" className="hbtn hbtn-sm">
        <UserIcon />
        <span>{t("login")}</span>
      </Link>
    );
  }

  const close = () => {
    if (detailsRef.current) detailsRef.current.open = false;
  };

  return (
    <details className="usr" ref={detailsRef}>
      {isAdmin ? (
        <summary className="usr-chip" aria-label={t("adminMenu")}>
          <span>{t("adminChip")}</span>
          <Chevron />
        </summary>
      ) : (
        <summary className="hbtn hbtn-sm" aria-label={t("accountMenu")}>
          <UserIcon />
          <span>{t("accountChip")}</span>
          <Chevron />
        </summary>
      )}
      <div className="usr-menu">
        <div className="usr-head">
          <div className="usr-eb">{t("signedIn")}</div>
          <div className="usr-m">{user?.email}</div>
        </div>
        {isAdmin ? (
          <>
            <Link className="usr-it" href="/admin" onClick={close}>
              <span>{t("adminPanel")}</span>
              <span className="usr-ar" aria-hidden="true">→</span>
            </Link>
            {/* «Editar en la página»: abre esta misma página en el modo edición */}
            <button
              type="button"
              className="usr-it"
              onClick={() => {
                close();
                void enterEditMode(pathname, locale).catch(() => undefined);
              }}
            >
              <span>{t("editPage")}</span>
              <span className="usr-ar" aria-hidden="true">✎</span>
            </button>
          </>
        ) : (
          <>
            <Link className="usr-it" href="/profile" onClick={close}>
              <span>{t("profile")}</span>
              <span className="usr-ar" aria-hidden="true">→</span>
            </Link>
            <Link className="usr-it" href="/my-orders" onClick={close}>
              <span>{t("orders")}</span>
              <span className="usr-ar" aria-hidden="true">→</span>
            </Link>
            <Link className="usr-it" href="/favorites" onClick={close}>
              <span>{t("favorites")}</span>
              <span className="usr-ar" aria-hidden="true">→</span>
            </Link>
          </>
        )}
        <button
          type="button"
          className="usr-it"
          onClick={() => {
            close();
            void logout();
          }}
        >
          <span>{t("logout")}</span>
        </button>
      </div>
    </details>
  );
}
