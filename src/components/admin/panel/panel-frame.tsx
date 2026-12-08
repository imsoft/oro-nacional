"use client";

// Estructura del panel según Panel.dc.html: menú lateral fijo (en móvil, una
// tira horizontal), barra superior con el título de la sección y pestañas.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, usePathname, useRouter } from "@/i18n/routing";
import { useAuthStore } from "@/stores/auth-store";
import { SITE_LOGO_SRC } from "@/components/shared/site-nav";
import { adminFetch, errorText } from "@/lib/admin/client";
import { enterEditMode, exitEditMode } from "@/lib/site-content/client";
import { toast } from "sonner";
import type { AdminBadges } from "@/lib/admin/types";
import { Icon } from "./ui";
import {
  LEGACY_LINKS,
  PANEL_SECTIONS,
  activeTab,
  isLegacyActive,
  sectionFor,
  titleFor,
  type PanelSectionKey,
} from "./nav";

export function PanelFrame({ children, editing = false }: { children: ReactNode; editing?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const [badges, setBadges] = useState<AdminBadges | null>(null);

  const section = sectionFor(pathname);
  const title = titleFor(pathname);
  const tabHref = section?.tabs ? activeTab(section.tabs, pathname) : null;

  const loadBadges = useCallback(() => {
    adminFetch<AdminBadges>("/api/admin/badges")
      .then(setBadges)
      .catch(() => setBadges(null));
  }, []);

  useEffect(() => {
    loadBadges();
  }, [loadBadges, pathname]);

  useEffect(() => {
    window.addEventListener("admin:badges", loadBadges);
    return () => window.removeEventListener("admin:badges", loadBadges);
  }, [loadBadges]);

  const badgeFor = (key: PanelSectionKey): number => {
    if (!badges) return 0;
    if (key === "pedidos") return badges.ordersToAttend;
    if (key === "clientes") return badges.newLeads;
    if (key === "productos") return badges.lowStock;
    return 0;
  };
  const badgeLabel: Partial<Record<PanelSectionKey, string>> = {
    pedidos: "por atender",
    clientes: "nuevos",
    productos: "con existencia baja",
  };

  const [opening, setOpening] = useState(false);
  const openEditor = async () => {
    setOpening(true);
    try {
      await enterEditMode("/");
    } catch (e) {
      toast.error(errorText(e));
      setOpening(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    router.push("/");
  };

  return (
    <div className="on-panel">
      <div className="adm">
        <aside className="side" aria-label="Menú del panel">
          <Link href="/" className="pn-logo" aria-label="Ver el sitio">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={SITE_LOGO_SRC} alt="Oro Nacional 10K" />
          </Link>
          <button type="button" className="btn btn-gold pn-editpage" onClick={openEditor} disabled={opening}>
            ✎ Editar en la página
          </button>
          <nav className="navl" aria-label="Secciones">
            {PANEL_SECTIONS.map((s) => {
              const on = section?.key === s.key;
              const n = badgeFor(s.key);
              return (
                <Link
                  key={s.key}
                  href={s.href}
                  className={`nv c-${s.key}${on ? " on" : ""}`}
                  aria-current={on ? "page" : undefined}
                >
                  <span className="ic">
                    <Icon d={s.icon} />
                  </span>
                  {s.label}
                  {n > 0 && (
                    <span className="nb" aria-label={`${n} ${badgeLabel[s.key] ?? ""}`}>
                      {n}
                    </span>
                  )}
                </Link>
              );
            })}
            <div className="pn-navsep">Más secciones</div>
            {LEGACY_LINKS.map((l) => {
              const on = isLegacyActive(pathname, l.href);
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  className={`nv pn-mini${on ? " on" : ""}`}
                  aria-current={on ? "page" : undefined}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>
          <div className="pn-sidefoot">
            <Link href="/">Ver el sitio →</Link>
            {user?.email && <span>{user.email}</span>}
            <button type="button" onClick={handleLogout}>
              Cerrar sesión
            </button>
          </div>
        </aside>
        <main className="main">
          <div className="top">
            <h1>{title}</h1>
            <div className="pn-topact">
              {editing && (
                <button type="button" className="btn btn-line btn-sm" onClick={() => void exitEditMode(window.location.pathname)}>
                  Salir de la edición
                </button>
              )}
              <Link href="/catalog" className="btn btn-line btn-sm">
                Ver el catálogo
              </Link>
            </div>
          </div>
          <div className="body">
            {section?.tabs && (
              <nav className="tabs" aria-label={`Pestañas de ${section.label}`}>
                {section.tabs.map((t) => (
                  <Link
                    key={t.href}
                    href={t.href}
                    className={`tb${tabHref === t.href ? " on" : ""}`}
                    aria-current={tabHref === t.href ? "page" : undefined}
                  >
                    {t.label}
                  </Link>
                ))}
              </nav>
            )}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
