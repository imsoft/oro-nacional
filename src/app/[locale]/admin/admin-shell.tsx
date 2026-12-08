"use client";

import { useEffect } from "react";
import { useRouter } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { useAuthStore } from "@/stores/auth-store";
import { PanelFrame } from "@/components/admin/panel/panel-frame";

export default function AdminShell({
  children,
  editing = false,
}: {
  children: React.ReactNode;
  /** Modo «Editar en la página» activo (Draft Mode) */
  editing?: boolean;
}) {
  const router = useRouter();
  const t = useTranslations("auth.session");
  // La sesión se verifica una sola vez (al cargar el store) y después se
  // mantiene sincronizada con onAuthStateChange; no se vuelve a verificar en
  // cada navegación para no desmontar todo el panel.
  // Esto solo decide qué se pinta: los datos privados del panel se leen con RLS
  // (is_store_admin) o por rutas /api/admin/* que verifican el rol en el servidor.
  const { isAdmin, isAuthenticated, hasCheckedSession, profileLoadFailed } = useAuthStore();

  // Hay sesión pero el perfil (y por tanto el rol) aún no se pudo cargar:
  // el store reintenta en segundo plano, así que se espera en vez de redirigir.
  const isWaitingForProfile = isAuthenticated && !isAdmin && profileLoadFailed;

  useEffect(() => {
    if (!hasCheckedSession || isWaitingForProfile) return;

    // Si no está autenticado o no es admin, redirigir (conserva el idioma actual)
    if (!isAuthenticated || !isAdmin) {
      router.replace("/login");
    }
  }, [hasCheckedSession, isWaitingForProfile, isAuthenticated, isAdmin, router]);

  // Mostrar loading solo mientras se hace la primera verificación de sesión
  if (!hasCheckedSession || isWaitingForProfile) {
    return (
      <div className="on-panel">
        <div className="pn-loading" role="status" style={{ minHeight: "100vh" }}>
          <span
            className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-[#C5AB78] border-t-transparent"
            aria-hidden="true"
          />
          {t("verifying")}
        </div>
      </div>
    );
  }

  // Si no está autenticado o no es admin, no mostrar nada (será redirigido)
  if (!isAuthenticated || !isAdmin) {
    return null;
  }

  return <PanelFrame editing={editing}>{children}</PanelFrame>;
}
