"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/routing";
import { useCartCount } from "@/hooks/use-cart-count";
import {
  CartIcon,
  SiteNavLinks,
  SITE_LOGO_HEIGHT,
  SITE_LOGO_SRC,
  SITE_LOGO_WIDTH,
} from "./site-nav";
import { SiteLocaleMenu } from "./site-locale-menu";
import { SiteAccountMenu } from "./site-account-menu";

/**
 * Barra de avisos + encabezado del rediseño 2026 (Main.dc.html) y el
 * encabezado fijo que aparece al desplazarse (script _sticky del diseño).
 *
 * Se mantiene el nombre y la exportación por defecto para que todas las
 * páginas públicas que ya importan Navbar reciban el nuevo diseño.
 */
const Navbar = () => {
  const t = useTranslations("site");
  const pathname = usePathname();
  const cartCount = useCartCount();
  const headerRef = useRef<HTMLElement>(null);
  const [stuck, setStuck] = useState(false);

  // El encabezado fijo se muestra cuando el encabezado salió por arriba
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      setStuck(!entry.isIntersecting && entry.boundingClientRect.bottom < 0);
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const goTop = (e: React.MouseEvent) => {
    if (pathname !== "/") return;
    e.preventDefault();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };

  const cartLabel = t("cartWithCount", { count: cartCount });
  // En el diseño la barra fija no repite «Carrito» dentro del catálogo
  const stickyCart = !pathname.startsWith("/catalog");

  return (
    <>
      <div className="on-site">
        <div className="ann">{t("announcement")}</div>
        <header ref={headerRef} className="wrap hdr">
          <Link href="/" aria-label={t("homeAria")} className="hdr-logo" onClick={goTop}>
            <Image
              src={SITE_LOGO_SRC}
              alt={t("logoAlt")}
              width={SITE_LOGO_WIDTH}
              height={SITE_LOGO_HEIGHT}
              priority
            />
          </Link>
          <SiteNavLinks label={t("mainNav")} />
          <div className="hdr-actions">
            <SiteLocaleMenu />
            <Link href="/cart" aria-label={cartLabel} className="cartl cartb">
              <CartIcon />
              {t("cart")}
              {cartCount > 0 && (
                <span className="cbadge" aria-hidden="true">{cartCount}</span>
              )}
            </Link>
            <SiteAccountMenu />
          </div>
        </header>
      </div>

      <div
        className={`on-site stk${stuck ? " is-on" : ""}`}
        inert={!stuck}
      >
        <div className="stk-in">
          <Link href="/" aria-label={t("homeAria")} className="stk-logo" onClick={goTop}>
            <Image
              src={SITE_LOGO_SRC}
              alt={t("logoAlt")}
              width={SITE_LOGO_WIDTH}
              height={SITE_LOGO_HEIGHT}
            />
          </Link>
          <SiteNavLinks label={t("stickyNav")} />
          {stickyCart && (
            <Link href="/cart" aria-label={cartLabel} className="stk-cart">
              {t("cart")}
              {cartCount > 0 && (
                <span className="cbadge" aria-hidden="true">{cartCount}</span>
              )}
            </Link>
          )}
        </div>
      </div>
    </>
  );
};

export default Navbar;
