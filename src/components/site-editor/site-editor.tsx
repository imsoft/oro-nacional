"use client";

// «Editar en la página» (barra MODO EDICIÓN de Main.dc.html y demás pantallas
// del diseño). Solo se carga en el modo edición (Draft Mode, que activa un
// admin desde el panel o el menú del encabezado).
//
// - Encuentra cada texto por las marcas invisibles que pone el servidor en el
//   modo edición (src/lib/site-content/messages.ts) y le pone el borde punteado.
// - Al hacer clic abre el editor de la derecha; el cambio se ve al escribir y
//   «Aceptar» lo guarda como borrador (/api/admin/site-content). La página se
//   vuelve a pintar en el servidor con los borradores, que solo ve el admin.
// - Fotos (<EditableImage>, atributo data-onp-img) y enlaces (<EditableLink>,
//   data-onp-link): al hacer clic se abre el editor de foto (subir una nueva,
//   elegir una del sitio o de la biblioteca, encuadre y texto alternativo) o
//   de enlace. También se ven en la página antes de aceptar (migración 065).
// - Video (migración 069): las fotos que lo admiten (portadas) pueden llevar
//   un video encima: archivo MP4/WebM subido o enlace de YouTube o Vimeo.
// - Las subidas van directo del navegador a Storage con URL firmada
//   (src/lib/media/upload-client.ts) y quedan en la biblioteca de medios.
// - «Secciones ▾» oculta secciones; «Publicar cambios» y «Descartar» aplican
//   a todo lo pendiente (textos, orden, fotos, enlaces, referencias, menú y
//   pie), en los dos idiomas.
// - Menú principal y columnas del pie (data-onp-nav, migración 068): al hacer
//   clic en uno de sus enlaces se abre un aviso con el acceso a Contenido →
//   «Menú y pie», donde se agregan, quitan, ordenan y renombran.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useMessages } from "next-intl";
import { useRouter as useNextRouter } from "next/navigation";
import { Link, usePathname } from "@/i18n/routing";
import { useAuthStore } from "@/stores/auth-store";
import { adminFetch, errorText } from "@/lib/admin/client";
import { uploadMedia } from "@/lib/media/upload-client";
import { parseVideoUrl, videoLabel, videoToUrl } from "@/lib/media/video";
import { MediaPicker } from "@/components/admin/media/media-picker";
import { exitEditMode, localizedHref } from "@/lib/site-content/client";
import {
  decodeIndex,
  flattenKeys,
  getMessageAt,
  MARK_END,
  MARK_LENGTH,
  MARK_START,
  stripMarks,
  type Messages,
} from "@/lib/site-content/messages";
import { analyzeMessage, validateEdit } from "@/lib/site-content/icu";
import { normalizeSections, PAGE_SECTIONS, pageForPath, type StoredSections } from "@/lib/site-content/sections";
import type { SiteContentState } from "@/lib/site-content/types";
import { isNavLocation, NAV_LOCATION_LABELS, type NavLocation } from "@/lib/site-content/nav";
import {
  MEDIA_SLOTS,
  normalizeHref,
  objectPositionFor,
  sameValue,
  videoSlotFor,
  yOf,
  type ImageValue,
  type LinkValue,
  type VideoValue,
} from "@/lib/site-content/media";
import es from "../../../messages/es.json";
import en from "../../../messages/en.json";

const BASE: Record<string, Messages> = { es, en };
const LOCALE_NAME: Record<string, string> = { es: "Español", en: "Inglés" };

/** Páginas de la barra (las del diseño más Envíos, Cuidados y Preguntas). */
const EDIT_PAGES = [
  { label: "Inicio", path: "/", match: ["/"] },
  { label: "Catálogo", path: "/catalog", match: ["/catalog"] },
  { label: "Nosotros", path: "/about", match: ["/about"] },
  { label: "Blog", path: "/blog", match: ["/blog"] },
  { label: "Contacto", path: "/contact", match: ["/contact"] },
  { label: "Legal", path: "/privacy", match: ["/privacy", "/terms"] },
  { label: "Envíos", path: "/shipping", match: ["/shipping"] },
  { label: "Cuidados", path: "/care", match: ["/care"] },
  { label: "Preguntas", path: "/faq", match: ["/faq"] },
];

/** Un texto pintado en la página: clave y posición de sus marcas en el DOM. */
interface Mark {
  key: string;
  el: HTMLElement;
  start: Text;
  startOffset: number;
  end: Text;
  endOffset: number;
}

interface Selection {
  mark: Mark;
  original: string;
  published: string;
  value: string;
  /** Valor al abrir el editor (borrador o publicado) */
  initial: string;
  pending: boolean;
  edited: boolean;
  /** Hay vista previa directa en el texto (sin valores ni etiquetas y en un solo nodo) */
  live: boolean;
  /** El texto está dentro de un enlace editable */
  link: LinkEdit | null;
}

/** Enlace editable que contiene el texto seleccionado (o que se edita solo). */
interface LinkEdit {
  slot: string;
  el: HTMLElement;
  /** Enlace del código */
  original: string;
  /** Al abrir (borrador o publicado) */
  initial: string;
  value: string;
  pending: boolean;
  edited: boolean;
}

/** Foto editable seleccionada. */
interface ImageSel {
  slot: string;
  el: HTMLImageElement;
  /** Foto y posición del código */
  originalSrc: string;
  originalPos: string;
  /** Lo que tenía el elemento al abrir (para Cancelar) */
  beforeSrc: string;
  beforePos: string;
  initial: ImageValue | null;
  value: ImageValue | null;
  pending: boolean;
  edited: boolean;
  /** Texto alternativo editable (clave de messages) */
  altKey: string | null;
  altOriginal: string;
  altInitial: string;
  alt: string;
  /** Espacio de video compañero (migración 069), o null si la foto no admite video */
  videoSlot: string | null;
  videoInitial: VideoValue | null;
  video: VideoValue | null;
  /** Enlace de YouTube o Vimeo que se está escribiendo */
  videoInput: string;
}

/** Nodo de texto que se cambia al escribir y su valor antes de editar. */
interface Preview {
  node: Text;
  before: string;
  prefix: string;
  suffix: string;
}

const SKIP_PARENTS = "[data-onp-ui],script,style,noscript,template,textarea";

/** Recorre el DOM y empareja las marcas de inicio y fin de cada texto. */
function scanMarks(keys: string[]): Mark[] {
  const marks: Mark[] = [];
  const stack: { index: number; node: Text; offset: number }[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const v = node.nodeValue;
      if (!v || (v.indexOf(MARK_START) < 0 && v.indexOf(MARK_END) < 0)) return NodeFilter.FILTER_SKIP;
      return node.parentElement?.closest(SKIP_PARENTS) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const v = node.nodeValue ?? "";
    for (let i = 0; i < v.length; i++) {
      const c = v[i];
      if (c !== MARK_START && c !== MARK_END) continue;
      const index = decodeIndex(v, i + 1);
      if (index < 0) continue;
      if (c === MARK_START) {
        stack.push({ index, node, offset: i + MARK_LENGTH });
      } else {
        // Se descartan inicios sin su fin (texto recortado por el código)
        let open = stack.pop();
        while (open && open.index !== index) open = stack.pop();
        if (open && keys[index]) {
          const range = document.createRange();
          range.setStart(open.node, open.offset);
          range.setEnd(node, i);
          const anc = range.commonAncestorContainer;
          const el = (anc.nodeType === Node.ELEMENT_NODE ? anc : anc.parentElement) as HTMLElement | null;
          if (el && el !== document.body && el.tagName !== "HTML" && !el.closest(SKIP_PARENTS)) {
            marks.push({ key: keys[index], el, start: open.node, startOffset: open.offset, end: node, endOffset: i });
          }
        }
      }
      i += MARK_LENGTH - 1;
    }
  }
  return marks;
}

/** Posición del cursor (nodo de texto y desplazamiento) bajo un punto de la pantalla. */
function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  const r = doc.caretRangeFromPoint?.(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

/** Foto editable bajo un punto (también si la tapa un botón o un degradado). */
function imageAt(x: number, y: number): HTMLImageElement | null {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.closest("[data-onp-ui]")) return null;
    if (el instanceof HTMLImageElement && el.hasAttribute("data-onp-img")) return el;
  }
  return null;
}

/** Clave del texto alternativo de una foto (si viene de messages, lleva marcas). */
function altKeyOf(img: HTMLImageElement, keys: string[]): string | null {
  const alt = img.getAttribute("alt") ?? "";
  if (alt[0] !== MARK_START) return null;
  const index = decodeIndex(alt, 1);
  return index >= 0 ? (keys[index] ?? null) : null;
}

const slotLabel = (slot: string) => MEDIA_SLOTS[slot]?.label ?? slot;

const LINK_HELP = "Ruta del sitio (/catalog), ancla de esta página (#paquetes) o dirección completa (https://…).";

const pendingLabel = (n: number) => (n ? `${n} ${n === 1 ? "cambio sin publicar" : "cambios sin publicar"}` : "Sin cambios");

export default function SiteEditor() {
  const pathname = usePathname();
  const locale = useLocale();
  const messages = useMessages();
  const router = useNextRouter();
  const hasCheckedSession = useAuthStore((s) => s.hasCheckedSession);
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const profileLoadFailed = useAuthStore((s) => s.profileLoadFailed);

  const [state, setState] = useState<SiteContentState | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [secOpen, setSecOpen] = useState(false);
  const marksRef = useRef<Mark[]>([]);
  const selRef = useRef<Selection | null>(null);
  const previewRef = useRef<Preview | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const [img, setImg] = useState<ImageSel | null>(null);
  const [linkOnly, setLinkOnly] = useState<LinkEdit | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [library, setLibrary] = useState<{ site: string[]; uploaded: string[] } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [picker, setPicker] = useState<"image" | "video" | null>(null);
  const [hover, setHover] = useState<{ top: number; left: number } | null>(null);
  // Menú principal o columna del pie elegida (migración 068): se edita en el panel
  const [navBox, setNavBox] = useState<NavLocation | null>(null);
  const imgRef = useRef<ImageSel | null>(null);
  const linkOnlyRef = useRef<LinkEdit | null>(null);

  const isPanel = /^\/admin(\/|$)/.test(pathname);
  const editable = !isPanel && EDIT_PAGES.some((p) => p.match.includes(pathname.replace(/\/+$/, "") || "/"));
  const page = pageForPath(pathname);
  const waitingProfile = isAuthenticated && !isAdmin && profileLoadFailed;
  const allowed = hasCheckedSession && isAdmin;
  const active = allowed && !isPanel;

  // Las claves en el mismo orden en que el servidor puso los índices
  const keys = useMemo(() => flattenKeys(messages), [messages]);

  useEffect(() => {
    selRef.current = sel;
  }, [sel]);
  useEffect(() => {
    imgRef.current = img;
  }, [img]);
  useEffect(() => {
    linkOnlyRef.current = linkOnly;
  }, [linkOnly]);

  const say = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3800);
  }, []);

  const load = useCallback(
    () =>
      adminFetch<SiteContentState>("/api/admin/site-content")
        .then(setState)
        .catch((e) => say(errorText(e))),
    [say]
  );

  // Quien no es admin (p. ej. cerró sesión) sale del modo edición
  useEffect(() => {
    if (hasCheckedSession && !isAdmin && !waitingProfile) {
      void exitEditMode(window.location.pathname + window.location.search);
    }
  }, [hasCheckedSession, isAdmin, waitingProfile]);

  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);

  useEffect(() => {
    if (!active) return;
    document.documentElement.classList.add("onp-edit");
    return () => document.documentElement.classList.remove("onp-edit");
  }, [active]);

  // ---------- Marcas en la página ----------
  const remark = useCallback(() => {
    const marks = editable ? scanMarks(keys) : [];
    marksRef.current = marks;
    const els = new Set(marks.map((m) => m.el));
    document.querySelectorAll("[data-onp-t]").forEach((el) => {
      if (!els.has(el as HTMLElement)) el.removeAttribute("data-onp-t");
    });
    els.forEach((el) => {
      if (!el.hasAttribute("data-onp-t")) el.setAttribute("data-onp-t", "");
    });
    // Si el texto seleccionado se volvió a pintar, se actualiza su posición
    const current = selRef.current;
    if (current && !previewRef.current) {
      const again = marks.find((m) => m.key === current.mark.key && (m.el === current.mark.el || !current.mark.el.isConnected));
      if (again && again !== current.mark) {
        current.mark.el.removeAttribute("data-onp-sel");
        again.el.setAttribute("data-onp-sel", "");
        current.mark = again;
      }
    }
  }, [editable, keys]);

  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(remark, 150);
    };
    remark();
    const mo = new MutationObserver((records) => {
      if (records.every((r) => (r.target as Element).closest?.("[data-onp-ui]") || r.target.parentElement?.closest("[data-onp-ui]"))) return;
      run();
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    const late = setTimeout(remark, 900);
    return () => {
      mo.disconnect();
      if (timer) clearTimeout(timer);
      clearTimeout(late);
      document.querySelectorAll("[data-onp-t]").forEach((el) => el.removeAttribute("data-onp-t"));
    };
  }, [active, remark]);

  // ---------- Editor de texto ----------
  const restorePreview = useCallback(() => {
    const p = previewRef.current;
    if (p && p.node.isConnected) p.node.nodeValue = p.before;
    previewRef.current = null;
  }, []);

  const closeEditor = useCallback((restore: boolean) => {
    const current = selRef.current;
    if (!current) return;
    if (restore) restorePreview();
    else previewRef.current = null;
    current.mark.el.removeAttribute("data-onp-sel");
    setSel(null);
    setError(null);
  }, [restorePreview]);

  const closeEditorRef = useRef(closeEditor);
  useEffect(() => {
    closeEditorRef.current = closeEditor;
  }, [closeEditor]);

  const textInfo = useCallback(
    (key: string) => {
      const original = getMessageAt(BASE[locale] ?? es, key) ?? "";
      const row = state?.texts.find((r) => r.key === key && r.locale === locale);
      const published = row?.published ?? original;
      const pending = !!row?.pending;
      const draft = pending ? (row?.draft ?? original) : published;
      return { original, published, draft, pending, edited: row?.published != null };
    },
    [locale, state]
  );

  /** Foto o enlace guardado de un espacio: valor vigente para el admin y estado. */
  const mediaInfo = useCallback(
    (slot: string) => {
      const row = state?.media.find((r) => r.slot === slot);
      const current = row ? (row.pending ? row.draft : row.published) : null;
      return { current, pending: !!row?.pending, edited: !!row?.published };
    },
    [state]
  );

  // ---------- Fotos y enlaces ----------
  const closeMedia = useCallback((restore: boolean) => {
    const current = imgRef.current;
    if (current) {
      if (restore && current.el.isConnected) {
        current.el.src = current.beforeSrc;
        current.el.style.objectPosition = current.beforePos;
      }
      current.el.removeAttribute("data-onp-sel");
    }
    linkOnlyRef.current?.el.removeAttribute("data-onp-sel");
    imgRef.current = null;
    linkOnlyRef.current = null;
    setImg(null);
    setLinkOnly(null);
    setMediaError(null);
  }, []);

  /** Datos del enlace editable que contiene un elemento, o null. */
  const linkEditFor = useCallback(
    (el: Element): LinkEdit | null => {
      const a = el.closest<HTMLElement>("[data-onp-link]");
      const slot = a?.getAttribute("data-onp-link");
      if (!a || !slot) return null;
      const original = a.getAttribute("data-onp-href") ?? "";
      const info = mediaInfo(slot);
      const initial = (info.current as LinkValue | null)?.href ?? original;
      return { slot, el: a, original, initial, value: initial, pending: info.pending, edited: info.edited };
    },
    [mediaInfo]
  );

  const loadLibrary = useCallback(() => {
    if (library) return;
    adminFetch<{ site: string[]; uploaded: string[] }>("/api/admin/site-content/upload")
      .then(setLibrary)
      .catch(() => setLibrary({ site: [], uploaded: [] }));
  }, [library]);

  const openImage = useCallback(
    (el: HTMLImageElement) => {
      closeEditorRef.current(true);
      closeMedia(true);
      setSecOpen(false);
      const slot = el.getAttribute("data-onp-img") ?? "";
      const info = mediaInfo(slot);
      const altKey = altKeyOf(el, keys);
      const altInfo = altKey ? textInfo(altKey) : null;
      const current = info.current as ImageValue | null;
      const videoSlot = videoSlotFor(slot);
      const videoCurrent = videoSlot ? ((mediaInfo(videoSlot).current as VideoValue | null) ?? null) : null;
      el.setAttribute("data-onp-sel", "");
      const next: ImageSel = {
        slot,
        el,
        originalSrc: el.getAttribute("data-onp-src") ?? el.src,
        originalPos: el.getAttribute("data-onp-pos") ?? "",
        beforeSrc: el.getAttribute("src") ?? "",
        beforePos: el.style.objectPosition,
        initial: current,
        value: current,
        pending: info.pending,
        edited: info.edited,
        altKey,
        altOriginal: altInfo?.original ?? "",
        altInitial: altInfo?.draft ?? "",
        alt: altInfo?.draft ?? "",
        videoSlot,
        videoInitial: videoCurrent,
        video: videoCurrent,
        videoInput: videoCurrent && videoCurrent.provider !== "file" ? videoToUrl(videoCurrent) : "",
      };
      imgRef.current = next;
      setImg(next);
      setMediaError(null);
      loadLibrary();
    },
    [closeMedia, mediaInfo, keys, textInfo, loadLibrary]
  );

  const openLink = useCallback(
    (el: Element) => {
      closeEditorRef.current(true);
      closeMedia(true);
      setSecOpen(false);
      const edit = linkEditFor(el);
      if (!edit) return;
      edit.el.setAttribute("data-onp-sel", "");
      linkOnlyRef.current = edit;
      setLinkOnly(edit);
      setMediaError(null);
    },
    [closeMedia, linkEditFor]
  );

  /** Vista previa de la foto en la página antes de aceptar. */
  const previewImage = (next: ImageValue | null) => {
    const current = imgRef.current;
    if (!current) return;
    const src = next?.src ?? current.originalSrc;
    const pos = objectPositionFor(current.originalPos || undefined, next?.y) ?? current.originalPos;
    if (current.el.isConnected) {
      current.el.src = src;
      current.el.style.objectPosition = pos;
    }
    const updated = { ...current, value: next };
    imgRef.current = updated;
    setImg(updated);
  };

  const pickImage = (src: string) => {
    const current = imgRef.current;
    if (!current) return;
    previewImage({ src, y: current.value?.y ?? yOf(current.originalPos || undefined) });
  };

  /** Texto alternativo vigente de la foto (sin las marcas invisibles del modo edición). */
  const currentAlt = (sel: ImageSel) =>
    stripMarks(sel.alt || sel.el.getAttribute("alt") || "").trim();

  const onUpload = async (file: File | undefined) => {
    const current = imgRef.current;
    if (!file || !current) return;
    if (!file.type.startsWith("image/")) {
      setMediaError("Elige un archivo de imagen (JPG, PNG o WebP).");
      return;
    }
    setUploading(true);
    setMediaError(null);
    try {
      // Directo a Storage (convertida a JPG o PNG) y registrada en la biblioteca
      const alt = currentAlt(current);
      const res = await uploadMedia(file, {
        folder: "sitio",
        allow: ["image"],
        altEs: locale === "es" && alt ? alt : slotLabel(current.slot),
        altEn: locale === "en" ? alt : "",
      });
      setLibrary((lib) => (lib ? { ...lib, uploaded: [res.url, ...lib.uploaded] } : lib));
      pickImage(res.url);
    } catch (e) {
      setMediaError(errorText(e));
    } finally {
      setUploading(false);
    }
  };

  // ---------- Video encima de la foto (migración 069) ----------
  const setVideo = (video: VideoValue | null, videoInput?: string) => {
    const current = imgRef.current;
    if (!current) return;
    const updated = { ...current, video, videoInput: videoInput ?? current.videoInput };
    imgRef.current = updated;
    setImg(updated);
    setMediaError(null);
  };

  const applyVideoLink = () => {
    const current = imgRef.current;
    if (!current) return;
    const parsed = parseVideoUrl(current.videoInput);
    if (!parsed || parsed.provider === "file") {
      setMediaError("El enlace no es de YouTube ni de Vimeo. Copia la dirección del video (por ejemplo https://youtu.be/… o https://vimeo.com/…).");
      return;
    }
    setVideo(parsed, videoToUrl(parsed));
  };

  const onUploadVideo = async (file: File | undefined) => {
    if (!file || !imgRef.current) return;
    setUploading(true);
    setMediaError(null);
    try {
      const res = await uploadMedia(file, { folder: "sitio", allow: ["video"], altEs: slotLabel(imgRef.current.slot) });
      setVideo({ provider: "file", src: res.url }, "");
    } catch (e) {
      setMediaError(errorText(e));
    } finally {
      setUploading(false);
    }
  };

  /** Guarda un enlace como borrador (reset = volver al original). false si no cambió. */
  const saveLink = async (edit: LinkEdit, reset = false): Promise<boolean> => {
    let value: { href: string } | null = null;
    if (!reset) {
      const clean = edit.value.trim();
      if (clean === edit.initial) return false;
      const href = clean ? normalizeHref(clean) : null;
      if (!href) throw new Error(`El enlace no es válido. ${LINK_HELP}`);
      value = href === edit.original ? null : { href };
    }
    await adminFetch("/api/admin/site-content", {
      method: "PUT",
      body: JSON.stringify({ type: "media", slot: edit.slot, value }),
    });
    return true;
  };

  const acceptImage = async (reset = false) => {
    const current = imgRef.current;
    if (!current) return;
    let value = reset ? null : current.value;
    if (value && value.src === current.originalSrc && (value.y === undefined || value.y === yOf(current.originalPos || undefined))) {
      value = null;
    }
    const imageChanged = reset ? current.edited || current.pending : !sameValue(value, current.initial);
    const altChanged = !reset && !!current.altKey && current.alt !== current.altInitial;
    // «Volver a la foto original» también quita el video
    const nextVideo = reset ? null : current.video;
    const videoChanged = !!current.videoSlot && !sameValue(nextVideo, current.videoInitial);
    if (altChanged) {
      const problem = validateEdit(current.altOriginal, current.alt);
      if (problem) {
        setMediaError(problem);
        return;
      }
    }
    if (!imageChanged && !altChanged && !videoChanged) {
      closeMedia(true);
      return;
    }
    setBusy(true);
    try {
      if (imageChanged) {
        await adminFetch("/api/admin/site-content", {
          method: "PUT",
          body: JSON.stringify({ type: "media", slot: current.slot, value }),
        });
      }
      if (videoChanged && current.videoSlot) {
        await adminFetch("/api/admin/site-content", {
          method: "PUT",
          body: JSON.stringify({ type: "media", slot: current.videoSlot, value: nextVideo }),
        });
      }
      if (altChanged && current.altKey) {
        await adminFetch("/api/admin/site-content", {
          method: "PUT",
          body: JSON.stringify({ type: "text", key: current.altKey, locale, value: current.alt }),
        });
      }
      // La vista previa se deja: el servidor pinta lo mismo al refrescar
      if (reset) previewImage(null);
      closeMedia(false);
      say(reset ? "La foto quedó como estaba." : "Cambio aceptado. Falta publicar.");
      await load();
      router.refresh();
    } catch (e) {
      setMediaError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const acceptLinkOnly = async (reset = false) => {
    const current = linkOnlyRef.current;
    if (!current) return;
    setBusy(true);
    try {
      const changed = await saveLink(current, reset);
      closeMedia(false);
      if (changed) {
        say(reset ? "El enlace quedó como estaba." : "Cambio aceptado. Falta publicar.");
        await load();
        router.refresh();
      }
    } catch (e) {
      setMediaError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const openEditor = useCallback(
    (mark: Mark) => {
      const previous = selRef.current;
      if (previous) {
        restorePreview();
        previous.mark.el.removeAttribute("data-onp-sel");
      }
      closeMedia(true);
      setSecOpen(false);
      const info = textInfo(mark.key);
      const shape = analyzeMessage(info.original);
      const simple = shape.args.size === 0 && shape.tags.size === 0 && mark.start === mark.end;
      const before = mark.start.nodeValue ?? "";
      mark.el.setAttribute("data-onp-sel", "");
      previewRef.current = simple
        ? { node: mark.start, before, prefix: before.slice(0, mark.startOffset), suffix: before.slice(mark.endOffset) }
        : null;
      setError(null);
      setSel({
        mark,
        original: info.original,
        published: info.published,
        value: info.draft,
        initial: info.draft,
        pending: info.pending,
        edited: info.edited,
        live: simple,
        link: linkEditFor(mark.el),
      });
      setTimeout(() => taRef.current?.focus(), 30);
    },
    [textInfo, restorePreview, closeMedia, linkEditFor]
  );

  const onInput = (value: string) => {
    if (!sel) return;
    setSel({ ...sel, value });
    const problem = validateEdit(sel.original, value);
    setError(problem);
    const p = previewRef.current;
    if (p && p.node.isConnected) p.node.nodeValue = p.prefix + value + p.suffix;
  };

  const saveText = async (value: string | null, okText: string) => {
    if (!sel) return;
    const link = sel.link;
    const linkChanged = value !== null && !!link && link.value.trim() !== link.initial;
    if (value !== null && value === sel.initial && !linkChanged) {
      closeEditor(true);
      return;
    }
    if (link && linkChanged && value === sel.initial) {
      // Solo cambió el enlace
      setBusy(true);
      try {
        await saveLink(link);
        closeEditor(true);
        say(okText);
        await load();
        router.refresh();
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (value !== null) {
      const problem = validateEdit(sel.original, value);
      if (problem) {
        setError(problem);
        return;
      }
    }
    setBusy(true);
    try {
      if (link && linkChanged) await saveLink(link);
      await adminFetch("/api/admin/site-content", {
        method: "PUT",
        body: JSON.stringify({ type: "text", key: sel.mark.key, locale, value }),
      });
      // La vista previa directa se deja: el servidor pinta lo mismo al refrescar
      if (value === null) restorePreview();
      else previewRef.current = null;
      sel.mark.el.removeAttribute("data-onp-sel");
      setSel(null);
      setError(null);
      say(okText);
      await load();
      router.refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  // ---------- Clics en la página ----------
  useEffect(() => {
    if (!active || !editable) return;
    const markAt = (ev: MouseEvent, target: Element): Mark | null => {
      const marks = marksRef.current;
      const caret = caretAt(ev.clientX, ev.clientY);
      if (caret) {
        const inside = marks.filter((m) => {
          if (!(m.el.contains(target) || target.contains(m.el))) return false;
          try {
            const r = document.createRange();
            r.setStart(m.start, m.startOffset);
            r.setEnd(m.end, m.endOffset);
            return r.isPointInRange(caret.node, caret.offset);
          } catch {
            return false;
          }
        });
        // El más interno (un texto dentro de otro)
        const best = inside.sort((a, b) => (a.el.contains(b.el) && a.el !== b.el ? 1 : -1))[0];
        if (best) return best;
      }
      const el = target.closest("[data-onp-t]");
      return el ? (marks.find((m) => m.el === el) ?? null) : null;
    };
    const onClick = (ev: MouseEvent) => {
      const target = ev.target as Element | null;
      if (!target || !target.closest || target.closest("[data-onp-ui]")) return;
      const link = target.closest("a[href]");
      // Como en el diseño, la página no responde a clics (ni enlaces ni
      // botones de compra); solo los acordeones y preguntas se siguen
      // abriendo para poder editar lo que tienen adentro.
      const toggles = !link && !!target.closest("summary,[aria-expanded]");
      if (!toggles) {
        ev.preventDefault();
        ev.stopPropagation();
      }
      // Enlaces del menú principal y del pie: se cambian juntos en el panel
      const navEl = target.closest("[data-onp-nav]");
      const navLoc = navEl?.getAttribute("data-onp-nav");
      if (isNavLocation(navLoc)) {
        if (selRef.current) closeEditor(true);
        if (imgRef.current || linkOnlyRef.current) closeMedia(true);
        setSecOpen(false);
        setNavBox(navLoc);
        return;
      }
      setNavBox(null);
      const mark = markAt(ev, target);
      if (mark) {
        openEditor(mark);
        return;
      }
      // Enlace editable sin texto marcado (p. ej. su borde) y fotos
      if (target.closest("[data-onp-link]")) {
        openLink(target);
        return;
      }
      const photo = imageAt(ev.clientX, ev.clientY);
      if (photo) {
        openImage(photo);
        return;
      }
      if (selRef.current) closeEditor(true);
      if (imgRef.current || linkOnlyRef.current) closeMedia(true);
      if (link) say("En el modo edición los enlaces no navegan: cambia de página con la barra de arriba.");
    };
    const onSubmit = (ev: Event) => {
      if ((ev.target as Element | null)?.closest?.("[data-onp-ui]")) return;
      ev.preventDefault();
      ev.stopPropagation();
    };
    window.addEventListener("click", onClick, true);
    window.addEventListener("submit", onSubmit, true);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("submit", onSubmit, true);
    };
  }, [active, editable, openEditor, closeEditor, openImage, openLink, closeMedia, say]);

  // «✎ Cambiar foto» sobre la foto bajo el cursor (también si la tapa un botón)
  useEffect(() => {
    if (!active || !editable) return;
    let frame = 0;
    let last: HTMLImageElement | null = null;
    const onMove = (ev: MouseEvent) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const photo = (ev.target as Element | null)?.closest?.("[data-onp-ui]") ? null : imageAt(ev.clientX, ev.clientY);
        if (photo === last) return;
        last = photo;
        if (!photo) {
          setHover(null);
          return;
        }
        const r = photo.getBoundingClientRect();
        setHover({ top: Math.max(r.top, 56) + 8, left: Math.max(r.left, 0) + 8 });
      });
    };
    const clear = () => {
      last = null;
      setHover(null);
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("scroll", clear, { passive: true });
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("scroll", clear);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [active, editable]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Esc con «Elegir de la biblioteca» abierto solo cierra ese diálogo
      if (document.querySelector(".mlib-dlg")) return;
      if (selRef.current) closeEditor(true);
      if (imgRef.current || linkOnlyRef.current) closeMedia(true);
      setSecOpen(false);
      setNavBox(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [closeEditor, closeMedia]);

  // ---------- Secciones ----------
  const pageSections: StoredSections | null = useMemo(() => {
    if (!page) return null;
    const row = state?.sections.find((r) => r.page === page);
    return row ? (row.draft ?? row.published) : normalizeSections(page, null);
  }, [page, state]);

  const toggleSection = async (id: string, visible: boolean) => {
    if (!page || !pageSections) return;
    const hidden = pageSections.hidden.filter((h) => h !== id);
    if (!visible) hidden.push(id);
    setBusy(true);
    try {
      await adminFetch("/api/admin/site-content", {
        method: "PUT",
        body: JSON.stringify({ type: "sections", page, order: pageSections.order, hidden }),
      });
      await load();
      router.refresh();
    } catch (e) {
      say(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  // ---------- Publicar, descartar, salir ----------
  const runAction = async (action: "publish" | "discard") => {
    if (action === "publish" && !state?.pending) {
      say("No hay cambios por publicar.");
      return;
    }
    closeEditor(true);
    closeMedia(true);
    setBusy(true);
    try {
      await adminFetch("/api/admin/site-content", { method: "POST", body: JSON.stringify({ action }) });
      say(action === "publish" ? "Publicado: ya se ve en el sitio." : "Cambios descartados.");
      await load();
      router.refresh();
    } catch (e) {
      say(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  // Al cambiar de página o de idioma se cierra el editor
  const leavePage = () => {
    closeEditor(true);
    closeMedia(true);
    setSecOpen(false);
    setNavBox(null);
  };

  if (!active) return null;

  const pending = state?.pending ?? 0;
  const here = pathname.replace(/\/+$/, "") || "/";
  const otherLocale = locale === "en" ? "es" : "en";
  const shape = sel ? analyzeMessage(sel.original) : null;
  const keepList = shape ? [...[...shape.args].map((a) => `{${a}}`), ...[...shape.tags].map((t) => `<${t}>…</${t}>`)] : [];
  const status = sel
    ? sel.pending
      ? { cls: "warn", text: "Borrador sin publicar" }
      : sel.edited
        ? { cls: "ok", text: "Publicado" }
        : { cls: "mute", text: "Texto original" }
    : null;

  return (
    <div data-onp-ui="1" className="onp-root">
      <div className="onp-bar" role="region" aria-label="Modo edición">
        <span className="onp-dot" aria-hidden="true" />
        <b className="onp-title">MODO EDICIÓN</b>
        <nav className="onp-pages" aria-label="Páginas para editar">
          {EDIT_PAGES.map((p) => {
            const on = p.match.includes(here);
            return (
              <Link
                key={p.path}
                href={p.path}
                className={`onp-pg${on ? " on" : ""}`}
                aria-current={on ? "page" : undefined}
                prefetch={false}
                onClick={leavePage}
              >
                {p.label}
              </Link>
            );
          })}
        </nav>
        <span className="onp-sp" />
        <div className="onp-loc" role="group" aria-label="Idioma que editas">
          {["es", "en"].map((l) =>
            l === locale ? (
              <span key={l} className="onp-lc on" aria-current="true">
                {l.toUpperCase()}
              </span>
            ) : (
              <Link
                key={l}
                href={here}
                locale={otherLocale}
                className="onp-lc"
                aria-label={`Editar en ${LOCALE_NAME[l].toLowerCase()}`}
                prefetch={false}
                onClick={leavePage}
              >
                {l.toUpperCase()}
              </Link>
            )
          )}
        </div>
        <span className="onp-count" role="status">
          {state && !state.available ? "Falta la migración 063" : pendingLabel(pending)}
        </span>
        <button
          type="button"
          className="onp-btn"
          aria-expanded={secOpen}
          aria-controls="onp-secbox"
          onClick={() => {
            if (sel) closeEditor(true);
            setSecOpen((v) => !v);
          }}
        >
          Secciones ▾
        </button>
        <button type="button" className="onp-btn" disabled={busy} onClick={() => void runAction("discard")}>
          Descartar
        </button>
        <button
          type="button"
          className="onp-gold"
          disabled={busy}
          aria-disabled={!pending}
          data-empty={pending ? undefined : ""}
          onClick={() => void runAction("publish")}
        >
          Publicar cambios
        </button>
        <button type="button" className="onp-btn" onClick={() => void exitEditMode(localizedHref("/admin/paginas", locale))}>
          Salir
        </button>
      </div>

      {!editable && (
        <p className="onp-note-bar">Esta página no se edita aquí: elige una de la barra.</p>
      )}

      {secOpen && (
        <div id="onp-secbox" className="onp-box onp-secbox" role="dialog" aria-labelledby="onp-sec-t">
          <div id="onp-sec-t" className="onp-box-t">Secciones de esta página</div>
          {page && pageSections ? (
            <>
              <div className="onp-box-s">Quita la palomita para ocultar una sección en el sitio.</div>
              {pageSections.order.map((id) => {
                const def = PAGE_SECTIONS[page].sections.find((s) => s.id === id);
                if (!def) return null;
                return (
                  <label key={id} className="onp-secrow">
                    <input
                      type="checkbox"
                      checked={def.fixed ? true : !pageSections.hidden.includes(id)}
                      disabled={def.fixed || busy || !state?.available}
                      onChange={(e) => void toggleSection(id, e.target.checked)}
                    />
                    <span>{def.label}</span>
                    {def.fixed && <em>siempre visible</em>}
                  </label>
                );
              })}
              <Link href="/admin/paginas" className="onp-box-a" prefetch={false}>
                Cambiar el orden en el panel →
              </Link>
            </>
          ) : (
            <div className="onp-box-s">Esta página no tiene secciones que se puedan ocultar.</div>
          )}
        </div>
      )}

      {navBox && (
        <div className="onp-box onp-ins" role="dialog" aria-labelledby="onp-nav-t">
          <div className="onp-lbl" id="onp-nav-t">
            Enlaces · {NAV_LOCATION_LABELS[navBox]}
          </div>
          <div className="onp-meta">
            <span className={`onp-pill ${state?.navPending ? "warn" : "mute"}`}>
              {state && !state.navAvailable
                ? "Falta la migración 068"
                : state?.navPending
                  ? "Menú o pie con cambios sin publicar"
                  : "Sin cambios pendientes"}
            </span>
          </div>
          <p className="onp-help">
            {navBox === "header"
              ? "En el panel agregas, quitas, ordenas y renombras (en español e inglés) los enlaces del menú principal, que también se ven en la barra fija y en el celular."
              : "En el panel agregas, quitas, ordenas y renombras (en español e inglés) los enlaces de esta columna del pie. El título de la columna se edita aquí como cualquier texto."}{" "}
            Los cambios se ven aquí al volver y se publican con «Publicar cambios».
          </p>
          <div className="onp-foot">
            <Link
              href={`/admin/menu?lugar=${encodeURIComponent(navBox)}`}
              className="onp-gold onp-grow"
              prefetch={false}
            >
              Editar estos enlaces en el panel →
            </Link>
            <button type="button" className="onp-btn" onClick={() => setNavBox(null)}>
              Cerrar
            </button>
          </div>
        </div>
      )}

      {sel && (
        <div className="onp-box onp-ins" role="dialog" aria-labelledby="onp-ins-t">
          <div className="onp-lbl" id="onp-ins-t">
            Texto · {LOCALE_NAME[locale] ?? locale}
          </div>
          <div className="onp-meta">
            {status && <span className={`onp-pill ${status.cls}`}>{status.text}</span>}
            <code title="Clave del texto">{sel.mark.key}</code>
          </div>
          <label htmlFor="onp-ta" className="onp-sr">
            Texto en {LOCALE_NAME[locale]?.toLowerCase()}
          </label>
          <textarea
            id="onp-ta"
            ref={taRef}
            className="onp-ta"
            value={sel.value}
            rows={sel.original.length > 70 ? 6 : 3}
            aria-invalid={!!error}
            aria-describedby={error ? "onp-err" : "onp-help"}
            onChange={(e) => onInput(e.target.value)}
          />
          {error && (
            <p id="onp-err" className="onp-err" role="alert">
              {error}
            </p>
          )}
          {keepList.length > 0 && (
            <p className="onp-keep">
              Conserva {keepList.join(", ")}: {keepList.length > 1 ? "se llenan solos" : "se llena solo"} en la página.
            </p>
          )}
          <p id="onp-help" className="onp-help">
            {sel.live
              ? "Se ve en la página al escribir. Si este texto se usa en otras partes del sitio, también cambia ahí."
              : "Al aceptar se ve en la página. Si este texto se usa en otras partes del sitio, también cambia ahí."}
          </p>
          {sel.pending && sel.published !== sel.value && (
            <div className="onp-pub">
              <span>Publicado ahora:</span> {sel.published}
            </div>
          )}
          {sel.link && (
            <div className="onp-fld">
              <label htmlFor="onp-href" className="onp-flbl">
                Enlace al que lleva
              </label>
              <input
                id="onp-href"
                className="onp-in"
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={sel.link.value}
                aria-describedby="onp-href-help"
                onChange={(e) => {
                  setSel({ ...sel, link: sel.link ? { ...sel.link, value: e.target.value } : null });
                  // Si el aviso era del enlace, se vuelve a revisar solo el texto
                  setError(validateEdit(sel.original, sel.value));
                }}
              />
              <p id="onp-href-help" className="onp-help">
                {LINK_HELP}
                {sel.link.value.trim() !== sel.link.original && <> Original: <code>{sel.link.original}</code></>}
              </p>
            </div>
          )}
          <div className="onp-foot">
            <button
              type="button"
              className="onp-gold onp-grow"
              disabled={busy || !!error}
              onClick={() => void saveText(sel.value, "Cambio aceptado. Falta publicar.")}
            >
              Aceptar
            </button>
            <button type="button" className="onp-btn" onClick={() => closeEditor(true)}>
              Cancelar
            </button>
            <button
              type="button"
              className="onp-btn onp-reset"
              disabled={busy || (!sel.edited && !sel.pending)}
              onClick={() => void saveText(null, "Quedó como estaba.")}
            >
              Volver al original
            </button>
          </div>
        </div>
      )}

      {img && (
        <div className="onp-box onp-ins onp-imgbox" role="dialog" aria-labelledby="onp-img-t">
          <div className="onp-lbl" id="onp-img-t">
            Foto
          </div>
          <div className="onp-meta">
            <span className={`onp-pill ${img.pending ? "warn" : img.edited ? "ok" : "mute"}`}>
              {img.pending ? "Borrador sin publicar" : img.edited ? "Publicada" : "Foto original"}
            </span>
            <strong className="onp-slot">{slotLabel(img.slot)}</strong>
          </div>
          {state && !state.mediaAvailable ? (
            <p className="onp-err" role="alert">
              Para cambiar fotos falta correr la migración 065_site_media.sql en Supabase.
            </p>
          ) : (
            <>
              <label className="onp-up" htmlFor="onp-file">
                <input
                  id="onp-file"
                  type="file"
                  accept="image/*"
                  disabled={uploading || busy}
                  onChange={(e) => {
                    void onUpload(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                {uploading ? "Subiendo…" : "⬆ Subir una foto nueva"}
              </label>
              <p className="onp-help">JPG, PNG o WebP de hasta 10 MB. Otros formatos se convierten al subirlos.</p>
              <div className="onp-flbl" id="onp-lib-t">
                O elige una del sitio
              </div>
              <div className="onp-lib" role="group" aria-labelledby="onp-lib-t">
                {[...new Set([img.originalSrc, ...(library?.uploaded ?? []), ...(library?.site ?? [])])].map((src) => {
                  const on = (img.value?.src ?? img.originalSrc) === src;
                  return (
                    <button
                      key={src}
                      type="button"
                      aria-pressed={on}
                      aria-label={src === img.originalSrc ? "Usar la foto original" : "Usar esta foto"}
                      onClick={() => pickImage(src)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt="" loading="lazy" />
                    </button>
                  );
                })}
                {!library && <span className="onp-help">Cargando fotos…</span>}
              </div>
              <button type="button" className="onp-btn onp-lib-open" disabled={uploading || busy} onClick={() => setPicker("image")}>
                Elegir de la biblioteca…
              </button>
              <div className="onp-fld">
                <label className="onp-flbl" htmlFor="onp-y">
                  Encuadre vertical
                </label>
                <input
                  id="onp-y"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={img.value?.y ?? yOf(img.originalPos || undefined)}
                  onChange={(e) =>
                    previewImage({ src: img.value?.src ?? img.originalSrc, y: Number(e.target.value) })
                  }
                />
                <div className="onp-range-l" aria-hidden="true">
                  <span>Arriba</span>
                  <span>Abajo</span>
                </div>
              </div>
            </>
          )}
          {img.videoSlot && state?.mediaAvailable && (
            <fieldset className="onp-fld onp-video">
              <legend className="onp-flbl">Video en lugar de la foto (opcional)</legend>
              {!state.videoAvailable ? (
                <p className="onp-help">Para poner video falta correr la migración 069_media_library.sql en Supabase.</p>
              ) : (
                <>
                  <p className="onp-help" aria-live="polite">
                    {img.video ? (
                      <>
                        Video: <strong>{videoLabel(img.video)}</strong>. Se ve al aceptar; la foto queda de fondo mientras carga y para
                        quien prefiere menos movimiento o ahorra datos.
                      </>
                    ) : (
                      "Sin video: se muestra la foto."
                    )}
                  </p>
                  <label htmlFor="onp-vurl" className="onp-flbl">
                    Enlace de YouTube o Vimeo
                  </label>
                  <div className="onp-row">
                    <input
                      id="onp-vurl"
                      className="onp-in"
                      type="url"
                      inputMode="url"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="https://youtu.be/…"
                      value={img.videoInput}
                      onChange={(e) => setImg({ ...img, videoInput: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          applyVideoLink();
                        }
                      }}
                    />
                    <button type="button" className="onp-btn" disabled={!img.videoInput.trim()} onClick={applyVideoLink}>
                      Usar
                    </button>
                  </div>
                  <div className="onp-row">
                    <label className="onp-up onp-up-sm" htmlFor="onp-vfile">
                      <input
                        id="onp-vfile"
                        type="file"
                        accept="video/mp4,video/webm"
                        disabled={uploading || busy}
                        onChange={(e) => {
                          void onUploadVideo(e.target.files?.[0]);
                          e.target.value = "";
                        }}
                      />
                      {uploading ? "Subiendo…" : "⬆ Subir video"}
                    </label>
                    <button type="button" className="onp-btn" disabled={uploading || busy} onClick={() => setPicker("video")}>
                      De la biblioteca…
                    </button>
                    {img.video && (
                      <button type="button" className="onp-btn onp-reset" onClick={() => setVideo(null, "")}>
                        Quitar video
                      </button>
                    )}
                  </div>
                  <p className="onp-help">
                    MP4 o WebM de hasta 50 MB; se reproduce sin sonido y en bucle. Comprímelo antes de subirlo (por ejemplo con
                    HandBrake, a 1080p o menos). Para videos largos usa YouTube o Vimeo.
                  </p>
                </>
              )}
            </fieldset>
          )}
          {img.altKey && (
            <div className="onp-fld">
              <label htmlFor="onp-alt" className="onp-flbl">
                Texto alternativo · {LOCALE_NAME[locale] ?? locale}
              </label>
              <textarea
                id="onp-alt"
                className="onp-ta onp-ta-sm"
                rows={2}
                value={img.alt}
                aria-describedby="onp-alt-help"
                onChange={(e) => setImg({ ...img, alt: e.target.value })}
              />
              <p id="onp-alt-help" className="onp-help">
                Describe la foto para quien no la ve (lectores de pantalla y buscadores).
              </p>
            </div>
          )}
          {mediaError && (
            <p className="onp-err" role="alert">
              {mediaError}
            </p>
          )}
          <p className="onp-help">Ya se ve en la página. Si no te gusta, cancela y queda como estaba.</p>
          <div className="onp-foot">
            <button
              type="button"
              className="onp-gold onp-grow"
              disabled={busy || uploading || (!!state && !state.mediaAvailable && !img.altKey)}
              onClick={() => void acceptImage()}
            >
              Aceptar
            </button>
            <button type="button" className="onp-btn" onClick={() => closeMedia(true)}>
              Cancelar
            </button>
            <button
              type="button"
              className="onp-btn onp-reset"
              disabled={busy || uploading || (!img.edited && !img.pending)}
              onClick={() => void acceptImage(true)}
            >
              Volver a la foto original
            </button>
          </div>
        </div>
      )}

      {linkOnly && (
        <div className="onp-box onp-ins" role="dialog" aria-labelledby="onp-link-t">
          <div className="onp-lbl" id="onp-link-t">
            Enlace
          </div>
          <div className="onp-meta">
            <span className={`onp-pill ${linkOnly.pending ? "warn" : linkOnly.edited ? "ok" : "mute"}`}>
              {linkOnly.pending ? "Borrador sin publicar" : linkOnly.edited ? "Publicado" : "Enlace original"}
            </span>
            <strong className="onp-slot">{slotLabel(linkOnly.slot)}</strong>
          </div>
          <label htmlFor="onp-href2" className="onp-flbl">
            Enlace al que lleva
          </label>
          <input
            id="onp-href2"
            className="onp-in"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={linkOnly.value}
            aria-invalid={!!mediaError}
            aria-describedby={mediaError ? "onp-link-err" : "onp-link-help"}
            onChange={(e) => {
              setLinkOnly({ ...linkOnly, value: e.target.value });
              setMediaError(null);
            }}
          />
          {mediaError && (
            <p id="onp-link-err" className="onp-err" role="alert">
              {mediaError}
            </p>
          )}
          <p id="onp-link-help" className="onp-help">
            {LINK_HELP} Original: <code>{linkOnly.original}</code>
          </p>
          <div className="onp-foot">
            <button
              type="button"
              className="onp-gold onp-grow"
              disabled={busy || (!!state && !state.mediaAvailable)}
              onClick={() => void acceptLinkOnly()}
            >
              Aceptar
            </button>
            <button type="button" className="onp-btn" onClick={() => closeMedia(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="onp-btn onp-reset"
              disabled={busy || (!linkOnly.edited && !linkOnly.pending)}
              onClick={() => void acceptLinkOnly(true)}
            >
              Volver al enlace original
            </button>
          </div>
        </div>
      )}

      {picker && img && (
        <MediaPicker
          open
          kind={picker}
          onClose={() => setPicker(null)}
          onPick={(asset) => {
            if (picker === "image") pickImage(asset.url);
            else setVideo({ provider: "file", src: asset.url }, "");
            setPicker(null);
          }}
        />
      )}

      {hover && !img && (
        <span className="onp-chip" style={{ top: hover.top, left: hover.left }} aria-hidden="true">
          ✎ Cambiar foto
        </span>
      )}

      {toast && (
        <div className="onp-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
