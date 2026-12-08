"use client";

// Fotos y enlaces editables desde «Editar en la página» (migración 065).
// El layout lee en el servidor lo publicado (o el borrador en el modo edición)
// y lo pasa a SiteMediaProvider. Las vistas cambian <img> por <EditableImage>
// y <a>/<Link> por <EditableLink> con una clave de espacio; sin cambios
// guardados se pinta exactamente lo mismo que antes.
//
// En el modo edición se agregan atributos data-onp-* para que el editor
// (site-editor.tsx) sepa qué espacio es cada foto o enlace y su original.
import { createContext, useContext, type AnchorHTMLAttributes, type ImgHTMLAttributes, type ReactNode } from "react";
import { Link } from "@/i18n/routing";
import { EMPTY_MEDIA, hrefKind, objectPositionFor, type ImageValue, type SiteMediaValues } from "@/lib/site-content/media";

interface SiteMediaContextValue extends SiteMediaValues {
  editing: boolean;
}

const SiteMediaContext = createContext<SiteMediaContextValue>({ ...EMPTY_MEDIA, editing: false });

export function SiteMediaProvider({
  media,
  editing,
  children,
}: {
  media: SiteMediaValues;
  editing: boolean;
  children: ReactNode;
}) {
  return <SiteMediaContext.Provider value={{ ...media, editing }}>{children}</SiteMediaContext.Provider>;
}

/** ¿Modo edición? (para mostrar accesos que solo ve el admin) */
export const useSiteEditing = () => useContext(SiteMediaContext).editing;

/**
 * Foto de un espacio: la guardada o la original. `position` es el
 * object-position original; si se eligió otro encuadre se cambia la vertical.
 */
export function useSiteImage(slot: string, src: string, position?: string): { src: string; position?: string; value?: ImageValue } {
  const { images } = useContext(SiteMediaContext);
  const value = images[slot];
  if (!value) return { src, position };
  return { src: value.src, position: objectPositionFor(position, value.y), value };
}

/** Función para saber la foto vigente de varios espacios (p. ej. dentro de un map). */
export function useSiteImageSrc(): (slot: string, src: string) => string {
  const { images } = useContext(SiteMediaContext);
  return (slot, src) => images[slot]?.src ?? src;
}

/** Enlace de un espacio: el guardado o el original. */
export function useSiteLink(slot: string, href: string): string {
  return useContext(SiteMediaContext).links[slot]?.href ?? href;
}

type ImgProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  slot: string;
  src: string;
};

/** <img> con foto editable. Acepta las mismas props que <img>. */
export function EditableImage({ slot, src, style, alt, ...rest }: ImgProps) {
  const { editing } = useContext(SiteMediaContext);
  const defaultPos = typeof style?.objectPosition === "string" ? style.objectPosition : undefined;
  const current = useSiteImage(slot, src, defaultPos);
  const nextStyle = current.value?.y !== undefined ? { ...style, objectPosition: current.position } : style;
  const editAttrs = editing
    ? { "data-onp-img": slot, "data-onp-src": src, "data-onp-pos": defaultPos ?? "" }
    : undefined;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img {...rest} {...editAttrs} alt={alt} src={current.src} style={nextStyle} />
  );
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  slot: string;
  href: string;
  children: ReactNode;
};

/**
 * Enlace editable. Las rutas del sitio usan el Link con idioma; las anclas y
 * los externos, <a>. Si el enlace guardado cambia de tipo (p. ej. de ruta a
 * externo) se ajustan target y rel.
 */
export function EditableLink({ slot, href, target, rel, children, ...rest }: LinkProps) {
  const { editing } = useContext(SiteMediaContext);
  const current = useSiteLink(slot, href);
  const kind = hrefKind(current);
  const sameKind = kind === hrefKind(href);
  const external = kind === "external" && !/^(mailto|tel):/i.test(current);
  const nextTarget = sameKind ? target : external ? "_blank" : undefined;
  const nextRel = sameKind ? rel : external ? "noopener noreferrer" : undefined;
  const editAttrs = editing ? { "data-onp-link": slot, "data-onp-href": href } : undefined;

  if (kind === "internal") {
    return (
      <Link {...rest} {...editAttrs} href={current} target={nextTarget} rel={nextRel}>
        {children}
      </Link>
    );
  }
  return (
    <a {...rest} {...editAttrs} href={current} target={nextTarget} rel={nextRel}>
      {children}
    </a>
  );
}
