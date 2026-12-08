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
// - «Secciones ▾» oculta secciones; «Publicar cambios» y «Descartar» aplican
//   a todo lo pendiente, en los dos idiomas.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useMessages } from "next-intl";
import { useRouter as useNextRouter } from "next/navigation";
import { Link, usePathname } from "@/i18n/routing";
import { useAuthStore } from "@/stores/auth-store";
import { adminFetch, errorText } from "@/lib/admin/client";
import { exitEditMode, localizedHref } from "@/lib/site-content/client";
import {
  decodeIndex,
  flattenKeys,
  getMessageAt,
  MARK_END,
  MARK_LENGTH,
  MARK_START,
  type Messages,
} from "@/lib/site-content/messages";
import { analyzeMessage, validateEdit } from "@/lib/site-content/icu";
import { normalizeSections, PAGE_SECTIONS, pageForPath, type StoredSections } from "@/lib/site-content/sections";
import type { SiteContentState } from "@/lib/site-content/types";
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

  const openEditor = useCallback(
    (mark: Mark) => {
      const previous = selRef.current;
      if (previous) {
        restorePreview();
        previous.mark.el.removeAttribute("data-onp-sel");
      }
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
      });
      setTimeout(() => taRef.current?.focus(), 30);
    },
    [textInfo, restorePreview]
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
    if (value !== null && value === sel.initial) {
      closeEditor(true);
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
      const mark = markAt(ev, target);
      if (mark) {
        openEditor(mark);
        return;
      }
      if (selRef.current) closeEditor(true);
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
  }, [active, editable, openEditor, closeEditor, say]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (selRef.current) closeEditor(true);
      setSecOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [closeEditor]);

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
    setSecOpen(false);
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

      {toast && (
        <div className="onp-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
