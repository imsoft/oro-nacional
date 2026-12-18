"use client";

// Pestaña «PDFs del sitio» de Productos: cada PDF que el sitio ofrece para
// descargar (catálogo digital, próximos modelos y uno por paquete), dónde lo
// ve el cliente y, por idioma, si sale el automático o uno subido aquí.
// El PDF propio se sube directo a Storage con URL firmada y la ruta pública
// /api/catalogo/pdf/[locale]/[doc] lo manda en lugar del automático.
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase/client";
import { adminFetch, errorText } from "@/lib/admin/client";
import type { BroquelPackage } from "@/lib/broquel-catalog/types";
import {
  catalogPdfUrl,
  type CatalogPdfLocale,
} from "@/lib/broquel-catalog/pdfs";
import {
  PDF_MAX_BYTES,
  formatBytes,
  type CatalogPdfUpload,
  type CatalogPdfUploadsResponse,
} from "@/lib/broquel-catalog/pdf-uploads";
import { Pill } from "@/components/admin/panel/ui";
import { ConfirmDialog, Spinner } from "@/components/admin/panel/kit";

type Target = CatalogPdfLocale | "both";

interface DocInfo {
  doc: string;
  title: string;
  /** Qué trae el PDF automático */
  auto: string;
  /** Dónde lo encuentra el cliente en el sitio */
  where: string[];
  /** Texto del botón que ve el cliente */
  button: string;
  /** Paquete que ya no se vende: solo se puede quitar su PDF */
  orphan?: boolean;
}

const LOCALES: [CatalogPdfLocale, string][] = [
  ["es", "Español"],
  ["en", "Inglés"],
];

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

const CATALOG_DOCS: DocInfo[] = [
  {
    doc: "catalogo-digital",
    title: "Catálogo digital",
    auto: "Todos los modelos en existencia y de temporada, con foto, precio por par, descuentos y paquetes.",
    where: [
      "Inicio › sección «Descargas», botón dorado «Catálogo digital»",
      "Catálogo › pestaña «Disponibles», enlace «Ver catálogo digital (PDF)»",
      "Menú y pie de página, si tienen el enlace «Catálogo digital» (Contenido › Menú)",
    ],
    button: "Catálogo digital (PDF)",
  },
  {
    doc: "proximos",
    title: "Próximos modelos",
    auto: "Los modelos marcados como «Próximo», con foto y sin precio.",
    where: [
      "Inicio › sección «Descargas», tarjeta de próximos modelos",
      "Catálogo › pestaña «Próximos modelos», enlace «Ver nuevos modelos (PDF)»",
    ],
    button: "Ver nuevos modelos (PDF)",
  },
];

const packageDoc = (p: BroquelPackage): DocInfo => ({
  doc: `paquete-${p.pairs}`,
  title: `Paquete de ${p.pairs} pares`,
  auto: `Los ${p.models} modelos del paquete por familia, con sus pares, el ${p.discount}% de descuento y el precio del día.`,
  where: [
    "Inicio › «Paquetes listos», enlace «Ver PDF» de la tarjeta del paquete",
    "Inicio › sección «Descargas», tarjeta del paquete",
    "Catálogo › tarjeta del paquete, enlace «Ver PDF»",
  ],
  button: "Ver PDF",
});

/** Sube el PDF a Storage con URL firmada y lo asigna al documento. */
async function uploadPdf(file: File, doc: string, locales: CatalogPdfLocale[]) {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!isPdf) throw new Error("Elige un archivo PDF.");
  if (file.size > PDF_MAX_BYTES)
    throw new Error(
      `El PDF pesa ${formatBytes(file.size)}; el máximo es 25 MB. Comprímelo e intenta de nuevo.`,
    );
  const signed = await adminFetch<{
    bucket: string;
    path: string;
    token: string;
  }>("/api/admin/catalog-pdfs/sign", {
    method: "POST",
    body: JSON.stringify({
      doc,
      name: file.name,
      contentType: "application/pdf",
      size: file.size,
    }),
  });
  const { error } = await supabase.storage
    .from(signed.bucket)
    .uploadToSignedUrl(signed.path, signed.token, file, {
      contentType: "application/pdf",
      cacheControl: "3600",
    });
  if (error) {
    console.error("[pdfs] subir:", error);
    throw new Error(
      "No se pudo subir el PDF. Revisa tu conexión e intenta de nuevo.",
    );
  }
  await adminFetch("/api/admin/catalog-pdfs", {
    method: "POST",
    body: JSON.stringify({
      doc,
      locales,
      path: signed.path,
      fileName: file.name,
    }),
  });
}

function DocCard({
  info,
  uploads,
  ready,
  busy,
  onUpload,
  onRevert,
}: {
  info: DocInfo;
  uploads: Partial<Record<CatalogPdfLocale, CatalogPdfUpload>>;
  ready: boolean;
  busy: string | null;
  onUpload: (doc: string, target: Target, file: File) => void;
  onRevert: (info: DocInfo, locale: CatalogPdfLocale) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<Target>("both");
  const nOwn = LOCALES.filter(([l]) => uploads[l]).length;
  const working = busy?.startsWith(`${info.doc}:`) ?? false;

  const pick = (t: Target) => {
    target.current = t;
    input.current?.click();
  };

  return (
    <div className="card pn-pdfcard pn-pdfu">
      <div className="pn-bar">
        <strong style={{ fontSize: 15 }}>{info.title}</strong>
        {nOwn === 0 ? (
          <Pill tone="teal">Automático</Pill>
        ) : nOwn === 2 ? (
          <Pill tone="ok">PDF propio</Pill>
        ) : (
          <Pill tone="warn">PDF propio en un idioma</Pill>
        )}
      </div>
      {info.auto && (
        <span className="pn-muted" style={{ fontSize: 12.5 }}>
          El automático trae: {info.auto}
        </span>
      )}

      {info.orphan ? (
        <p className="pn-note">
          Este paquete ya no se vende, así que su PDF no aparece en el sitio.
        </p>
      ) : (
        <div className="pn-pdfu-where">
          <span className="pn-pdfu-k">Dónde lo ve el cliente</span>
          <ul>
            {info.where.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          <span className="pn-pdfu-demo" aria-hidden="true">
            <span>{info.button}</span>
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M7 17 17 7M8 7h9v9" />
            </svg>
          </span>
          <span className="pn-muted" style={{ fontSize: 12 }}>
            Al tocarlo se abre el PDF en una pestaña nueva, en el idioma en que
            esté viendo el sitio.
          </span>
        </div>
      )}

      <div className="pn-pdfu-rows">
        {LOCALES.map(([locale, label]) => {
          const up = uploads[locale];
          if (info.orphan && !up) return null;
          return (
            <div key={locale} className="pn-pdfu-row">
              <div className="pn-pdfu-info">
                <span className="pn-pdfu-lang">{label}</span>
                {up ? (
                  <span
                    className="pn-pdfu-file"
                    title={up.file_name ?? undefined}
                  >
                    <strong>{up.file_name || "PDF subido"}</strong>
                    <span className="pn-muted">
                      {[
                        formatBytes(up.size_bytes),
                        `subido el ${fmtDate(up.uploaded_at)}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                ) : (
                  <span className="pn-muted">
                    Automático: se arma solo con el catálogo y los precios del
                    día
                  </span>
                )}
              </div>
              <div className="pn-pdfa">
                <a
                  className="btn btn-line btn-sm"
                  href={up ? up.url : catalogPdfUrl(info.doc, locale)}
                  target="_blank"
                  rel="noopener"
                  aria-label={`Ver ${info.title} en ${label.toLowerCase()}`}
                >
                  Ver
                </a>
                {!info.orphan && (
                  <button
                    type="button"
                    className="btn btn-line btn-sm"
                    onClick={() => pick(locale)}
                    disabled={!ready || working}
                    aria-label={`${up ? "Reemplazar" : "Subir"} PDF de ${info.title} en ${label.toLowerCase()}`}
                  >
                    {busy === `${info.doc}:${locale}` && <Spinner size={12} />}
                    {up ? "Reemplazar" : "Subir PDF"}
                  </button>
                )}
                {up && (
                  <button
                    type="button"
                    className="btn btn-line btn-sm"
                    onClick={() => onRevert(info, locale)}
                    disabled={working}
                  >
                    {info.orphan ? "Quitar" : "Volver al automático"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {!info.orphan && (
        <div className="pn-bar" style={{ justifyContent: "flex-start" }}>
          <button
            type="button"
            className="btn btn-pri btn-sm"
            onClick={() => pick("both")}
            disabled={!ready || working}
          >
            {busy === `${info.doc}:both` && <Spinner size={12} />}
            {busy === `${info.doc}:both`
              ? "Subiendo…"
              : "Subir un PDF para los dos idiomas"}
          </button>
          <span className="pn-muted" style={{ fontSize: 12 }}>
            Úsalo si tu PDF sirve igual en español e inglés.
          </span>
        </div>
      )}

      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onUpload(info.doc, target.current, file);
        }}
      />
    </div>
  );
}

export function PdfUploadsTab({ version = 0 }: { version?: number }) {
  const [data, setData] = useState<CatalogPdfUploadsResponse | null>(null);
  const [packages, setPackages] = useState<BroquelPackage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [revert, setRevert] = useState<{
    info: DocInfo;
    locale: CatalogPdfLocale;
  } | null>(null);

  const load = useCallback(() => {
    Promise.all([
      adminFetch<CatalogPdfUploadsResponse>("/api/admin/catalog-pdfs"),
      adminFetch<{ packages: BroquelPackage[] }>("/api/admin/catalog/opciones"),
    ])
      .then(([uploads, pk]) => {
        setError(null);
        setData(uploads);
        setPackages(pk.packages);
      })
      .catch((e) => setError(errorText(e)));
  }, []);

  useEffect(() => {
    load();
  }, [load, version]);

  const upload = async (doc: string, target: Target, file: File) => {
    setBusy(`${doc}:${target}`);
    try {
      await uploadPdf(file, doc, target === "both" ? ["es", "en"] : [target]);
      toast.success(
        target === "both"
          ? "PDF publicado en español e inglés"
          : `PDF publicado en ${target === "es" ? "español" : "inglés"}`,
        { description: "Ya es el que descargan los clientes en el sitio." },
      );
      load();
    } catch (e) {
      toast.error("No se pudo subir el PDF", { description: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const confirmRevert = async () => {
    if (!revert) return;
    setBusy(`${revert.info.doc}:revert`);
    try {
      await adminFetch("/api/admin/catalog-pdfs", {
        method: "DELETE",
        body: JSON.stringify({ doc: revert.info.doc, locale: revert.locale }),
      });
      toast.success("Listo: vuelve a salir el PDF automático");
      setRevert(null);
      load();
    } catch (e) {
      toast.error("No se pudo quitar el PDF", { description: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const byDoc = new Map<
    string,
    Partial<Record<CatalogPdfLocale, CatalogPdfUpload>>
  >();
  for (const u of data?.uploads ?? [])
    byDoc.set(u.doc, { ...byDoc.get(u.doc), [u.locale]: u });
  const ready = data?.ready ?? false;

  // Paquetes que ya no están en la tienda pero conservan un PDF subido
  const pkgDocs = (packages ?? []).map(packageDoc);
  const orphanDocs = Array.from(byDoc.keys()).filter(
    (d) => d.startsWith("paquete-") && !pkgDocs.some((p) => p.doc === d),
  );

  const card = (info: DocInfo) => (
    <DocCard
      key={info.doc}
      info={info}
      uploads={byDoc.get(info.doc) ?? {}}
      ready={ready}
      busy={busy}
      onUpload={upload}
      onRevert={(i, locale) => setRevert({ info: i, locale })}
    />
  );

  return (
    <div className="pn-stack">
      <div className="card pn-pdfintro">
        <div>
          <h2>PDFs que descargan los clientes</h2>
          <p>
            El sitio arma estos PDF <strong>solos</strong> con los modelos,
            fotos y precios del día. Si prefieres entregar uno diseñado por
            ustedes, súbelo aquí: <strong>reemplaza al automático</strong> en el
            mismo botón y en el mismo lugar del sitio, sin cambiar nada más.
            Puedes subir uno distinto para español y para inglés.
          </p>
        </div>
        <ul className="pn-pdfintro-tips">
          <li>Solo archivos PDF, de hasta 25 MB.</li>
          <li>
            Un PDF propio no se actualiza solo: si cambian precios o modelos,
            súbelo de nuevo.
          </li>
          <li>
            «Volver al automático» quita tu archivo y el sitio vuelve a armar el
            PDF.
          </li>
        </ul>
      </div>

      {error && (
        <div className="pn-alert bad" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-line btn-sm" onClick={load}>
            Reintentar
          </button>
        </div>
      )}
      {data && !ready && (
        <div className="pn-alert" role="alert">
          <span>
            Para subir PDFs propios falta correr la migración{" "}
            <strong>076_pdfs_y_fotos_oreja.sql</strong> en el SQL Editor de
            Supabase. Mientras tanto el sitio sigue usando los PDF automáticos.
          </span>
        </div>
      )}
      {!data && !error && (
        <p className="pn-muted" style={{ margin: 0 }}>
          Cargando PDFs…
        </p>
      )}

      {data && (
        <>
          <h3 className="pn-pdfu-h">Catálogos</h3>
          <div className="pn-pdfgrid">{CATALOG_DOCS.map(card)}</div>

          <h3 className="pn-pdfu-h">Paquetes listos</h3>
          {pkgDocs.length === 0 ? (
            <p className="pn-muted" style={{ margin: 0 }}>
              No hay paquetes en la tienda.
            </p>
          ) : (
            <div className="pn-pdfgrid">{pkgDocs.map(card)}</div>
          )}

          {orphanDocs.length > 0 && (
            <>
              <h3 className="pn-pdfu-h">
                Paquetes que ya no están en la tienda
              </h3>
              <p className="pn-note">
                Estos PDF no se muestran en el sitio porque el paquete ya no se
                vende. Puedes quitarlos.
              </p>
              <div className="pn-pdfgrid">
                {orphanDocs.map((d) =>
                  card({
                    doc: d,
                    title: `Paquete de ${d.slice(8)} pares`,
                    auto: "",
                    where: [],
                    button: "",
                    orphan: true,
                  }),
                )}
              </div>
            </>
          )}
        </>
      )}

      <ConfirmDialog
        open={!!revert}
        onOpenChange={(o) => !o && setRevert(null)}
        title="¿Volver al PDF automático?"
        confirmLabel="Volver al automático"
        busy={!!busy?.endsWith(":revert")}
        busyLabel="Quitando…"
        onConfirm={confirmRevert}
      >
        {revert && (
          <p style={{ margin: 0 }}>
            Se quitará tu PDF de «{revert.info.title}» en{" "}
            {revert.locale === "es" ? "español" : "inglés"} y el sitio volverá a
            armarlo solo con el catálogo del día. El archivo subido se borra.
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
