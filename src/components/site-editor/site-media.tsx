"use client";

// Fotos y enlaces editables desde «Editar en la página» (migración 065).
// El layout lee en el servidor lo publicado (o el borrador en el modo edición)
// y lo pasa a SiteMediaProvider. Las vistas cambian <img> por <EditableImage>
// y <a>/<Link> por <EditableLink> con una clave de espacio; sin cambios
// guardados se pinta exactamente lo mismo que antes.
//
// En el modo edición se agregan atributos data-onp-* para que el editor
// (site-editor.tsx) sepa qué espacio es cada foto o enlace y su original.
import {
  createContext,
  useContext,
  useRef,
  useState,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type CSSProperties,
  type ImgHTMLAttributes,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import {
  EMPTY_MEDIA,
  hrefKind,
  objectPositionFor,
  videoSlotFor,
  type ImageValue,
  type SiteMediaValues,
  type VideoValue,
} from "@/lib/site-content/media";
import { videoEmbedUrl } from "@/lib/media/video";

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

/**
 * <img> con foto editable. Acepta las mismas props que <img>. Si el espacio
 * admite video (<espacio>.video, migración 069) y tiene uno guardado, el
 * video se pinta encima con la misma clase y la foto queda como póster.
 */
export function EditableImage({ slot, src, style, alt, ...rest }: ImgProps) {
  const { editing, videos } = useContext(SiteMediaContext);
  const defaultPos = typeof style?.objectPosition === "string" ? style.objectPosition : undefined;
  const current = useSiteImage(slot, src, defaultPos);
  const nextStyle = current.value?.y !== undefined ? { ...style, objectPosition: current.position } : style;
  const editAttrs = editing
    ? { "data-onp-img": slot, "data-onp-src": src, "data-onp-pos": defaultPos ?? "" }
    : undefined;
  const videoSlot = videoSlotFor(slot);
  const video = videoSlot ? videos[videoSlot] : undefined;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img {...rest} {...editAttrs} alt={alt} src={current.src} style={nextStyle} />
      {video && <BackgroundVideo video={video} poster={current.src} className={rest.className} style={nextStyle} />}
    </>
  );
}

// ---------- Video de fondo ----------

/**
 * ¿Se puede reproducir video de fondo? No con movimiento reducido, ni con
 * ahorro de datos (o conexión 2G). En el servidor siempre es no: el video se
 * monta ya en el navegador, así que quien no lo debe cargar ni lo descarga.
 */
function motionAllowed(): boolean {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData) return false;
  if (conn?.effectiveType && /(^|-)2g$/.test(conn.effectiveType)) return false;
  return true;
}

function subscribeMotion(onChange: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", onChange);
  const conn = (navigator as Navigator & { connection?: EventTarget }).connection;
  conn?.addEventListener?.("change", onChange);
  return () => {
    mq.removeEventListener("change", onChange);
    conn?.removeEventListener?.("change", onChange);
  };
}

const useMotionAllowed = () => useSyncExternalStore(subscribeMotion, motionAllowed, () => false);

/**
 * Video encima de una foto: automático, sin sonido, en bucle y en línea
 * (iOS). Botón para pausarlo (WCAG 2.2.2); al pausar un video de YouTube o
 * Vimeo se quita y queda la foto.
 */
function BackgroundVideo({
  video,
  poster,
  className,
  style,
}: {
  video: VideoValue;
  poster: string;
  className?: string;
  style?: CSSProperties;
}) {
  const t = useTranslations("siteVideo");
  const allowed = useMotionAllowed();
  const [paused, setPaused] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  if (!allowed) return null;

  const toggle = () => {
    const el = ref.current;
    if (el) {
      if (paused) void el.play().catch(() => undefined);
      else el.pause();
    }
    setPaused(!paused);
  };

  const button = (
    <button
      type="button"
      className="slot-vid-btn"
      aria-label={paused ? t("play") : t("pause")}
      onClick={toggle}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        {paused ? <path d="M7 4.5v15l12.5-7.5z" /> : <path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z" />}
      </svg>
    </button>
  );

  if (video.provider === "file") {
    return (
      <>
        <video
          ref={ref}
          className={`slot-video${className ? ` ${className}` : ""}`}
          style={style}
          src={video.src}
          poster={poster}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          disablePictureInPicture
          aria-hidden="true"
          tabIndex={-1}
        />
        {button}
      </>
    );
  }

  const src = videoEmbedUrl(video, { background: true });
  if (!src) return null;
  return (
    <>
      {!paused && (
        <div className={`slot-embed${className ? ` ${className}` : ""}`} style={style} aria-hidden="true">
          <iframe
            src={src}
            title={t("title")}
            tabIndex={-1}
            allow="autoplay; encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      )}
      {button}
    </>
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
