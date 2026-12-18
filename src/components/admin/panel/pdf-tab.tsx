"use client";

// Pestaña «Paquetes y cotización» de Productos (Panel.dc.html): los PDF que se arman
// solos con el catálogo del día (catálogo digital, próximos y un PDF por
// paquete) y las «3 opciones por presupuesto» con cotización en PDF.
// Precios, descuentos y opciones se calculan en el servidor (/api/admin/catalog/opciones).
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { adminFetch, adminFetchFile, errorText } from "@/lib/admin/client";
import type { AdminCatalogModel } from "@/lib/admin/types";
import type { BroquelFamilyRow, BroquelPackage } from "@/lib/broquel-catalog/types";
import { catalogPdfUrl } from "@/lib/broquel-catalog/pdfs";
import { Pill, money } from "@/components/admin/panel/ui";

interface PackagesResponse {
  packages: BroquelPackage[];
  pricesAvailable: boolean;
  inventoryInUse: boolean;
  poolSize: number;
}

interface BudgetOption {
  title: string;
  contents: Record<string, number>;
  pairs: number;
  models: number;
  total: number;
}

interface BudgetResponse {
  pairs: number;
  budget: number;
  discount: number;
  storePrice: number;
  range: { lo: number; hi: number };
  options: BudgetOption[];
}

const TINT = ["#F1EBDB", "#EFE9DA", "#F4EFE3", "#EDE6D6", "#F2ECDD", "#EAE3D2"];
const mxn = (n: number) => `$${Math.round(n).toLocaleString("es-MX")}`;

function Thumb({ model, code, i, size = 34 }: { model?: AdminCatalogModel; code: string; i: number; size?: number }) {
  return (
    <span className="pn-tile" style={{ width: size, height: size, background: TINT[i % TINT.length] }} title={code}>
      {model?.photo_path ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={model.photo_path} alt="" loading="lazy" />
      ) : (
        code.slice(0, 3)
      )}
    </span>
  );
}

/** Enlaces a un PDF generado: ver (español), inglés y descargar. */
function PdfLinks({ doc, name }: { doc: string; name: string }) {
  return (
    <div className="pn-pdfa">
      <a className="btn btn-line btn-sm" href={catalogPdfUrl(doc, "es")} target="_blank" rel="noopener" aria-label={`Ver PDF: ${name}`}>
        Ver PDF
      </a>
      <a className="btn btn-line btn-sm" href={catalogPdfUrl(doc, "en")} target="_blank" rel="noopener" aria-label={`Ver PDF en inglés: ${name}`}>
        En inglés
      </a>
      <a className="btn btn-line btn-sm" href={catalogPdfUrl(doc, "es")} download aria-label={`Descargar PDF: ${name}`}>
        Descargar
      </a>
    </div>
  );
}

/** Descarga un Blob con un nombre de archivo. */
function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function PdfTab({
  models,
  families,
  version = 0,
}: {
  models: AdminCatalogModel[];
  families: BroquelFamilyRow[];
  /** Cambia cuando el editor de paquetes crea, borra o guarda uno: se vuelven a leer */
  version?: number;
}) {
  const [info, setInfo] = useState<PackagesResponse | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [sel, setSel] = useState<number>(15);
  const [budgetText, setBudgetText] = useState<Record<number, string>>({});
  const [result, setResult] = useState<Record<number, BudgetResponse>>({});
  const [msg, setMsg] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [lang, setLang] = useState<"es" | "en">("es");

  const loadInfo = useCallback(() => {
    adminFetch<PackagesResponse>("/api/admin/catalog/opciones")
      .then((res) => {
        setInfoError(null);
        setInfo(res);
        // Si el paquete elegido ya no está (borrado o quitado de la tienda), el primero
        setSel((cur) => (res.packages.length && !res.packages.some((p) => p.pairs === cur) ? res.packages[0].pairs : cur));
      })
      .catch((e) => setInfoError(errorText(e)));
  }, []);

  useEffect(() => {
    loadInfo();
  }, [loadInfo, version]);

  const byCode = useMemo(() => new Map(models.map((m) => [m.code, m])), [models]);
  const familySort = useMemo(() => new Map(families.map((f) => [f.key, f.sort_disponibles])), [families]);
  const sortModels = (list: AdminCatalogModel[]) =>
    [...list].sort(
      (a, b) => (familySort.get(a.family_key) ?? 999) - (familySort.get(b.family_key) ?? 999) || a.sort_order - b.sort_order
    );
  const disponibles = sortModels(models.filter((m) => m.status === "disponible"));
  const temporada = disponibles.filter((m) => m.season_label).length;
  const proximos = sortModels(models.filter((m) => m.status === "proximo"));

  const autoCats = [
    {
      doc: "catalogo-digital",
      title: "Catálogo digital 2026",
      desc: `${disponibles.length - temporada} en existencia · ${temporada} de temporada · con precio por par, descuentos y paquetes`,
      list: disponibles,
    },
    {
      doc: "proximos",
      title: "Próximos modelos 2026",
      desc: `${proximos.length} marcados como próximos · sin precio`,
      list: proximos,
    },
  ];

  const regenerate = async () => {
    setBusy("regen");
    try {
      await adminFetch("/api/admin/revalidate", { method: "POST", body: JSON.stringify({ target: "pdfs" }) });
      toast.success("PDFs actualizados con el catálogo y los precios de este momento");
    } catch (e) {
      toast.error("No se pudieron regenerar los PDFs", { description: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const pkg = info?.packages.find((p) => p.pairs === sel) ?? null;
  const contents = pkg ? Object.entries(pkg.contents) : [];
  const res = result[sel] ?? null;
  const bText = budgetText[sel] ?? (pkg ? String(pkg.price) : "");

  const generate = async () => {
    if (!pkg) return;
    const budget = Math.round(Number(bText.replace(/[^\d.]/g, "")));
    if (!(budget > 0)) {
      setMsg((m) => ({ ...m, [sel]: "Escribe un presupuesto mayor a $0." }));
      return;
    }
    setBusy("gen");
    setMsg((m) => ({ ...m, [sel]: "" }));
    try {
      const r = await adminFetch<BudgetResponse>("/api/admin/catalog/opciones", {
        method: "POST",
        body: JSON.stringify({ pairs: pkg.pairs, budget }),
      });
      setResult((prev) => ({ ...prev, [sel]: r }));
      setBudgetText((prev) => ({ ...prev, [sel]: String(budget) }));
      toast.success(`3 opciones listas para el paquete de ${pkg.pairs} pares`);
    } catch (e) {
      setResult((prev) => {
        const next = { ...prev };
        delete next[sel];
        return next;
      });
      setMsg((m) => ({ ...m, [sel]: errorText(e) }));
    } finally {
      setBusy(null);
    }
  };

  const downloadQuote = async (options: BudgetOption[], key: string) => {
    if (!res) return;
    setBusy(key);
    try {
      const { blob, fileName } = await adminFetchFile("/api/admin/catalog/opciones/pdf", {
        method: "POST",
        body: JSON.stringify({
          pairs: res.pairs,
          budget: res.budget,
          locale: lang,
          options: options.map((o) => ({ title: o.title, contents: o.contents })),
        }),
      });
      saveBlob(blob, fileName ?? `Cotizacion_paquete_${res.pairs}_pares_Oro_Nacional.pdf`);
    } catch (e) {
      toast.error("No se pudo generar el PDF", { description: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="pn-stack">
      <div className="pn-bar">
        <p style={{ margin: 0, color: "#4A433A", maxWidth: 640 }}>
          Los PDF se arman solos con la clasificación de cada modelo, sus fotos y los precios del día. Se actualizan al
          guardar un cambio en el catálogo y, por los precios del oro, cada hora. Para usar un PDF diseñado por ustedes,
          súbelo en la pestaña «PDFs del sitio».
        </p>
        <button type="button" className="btn btn-line btn-sm" onClick={regenerate} disabled={busy === "regen"}>
          {busy === "regen" ? "Actualizando…" : "Actualizar PDFs ahora"}
        </button>
      </div>

      <div className="pn-pdfgrid">
        {autoCats.map((a) => (
          <div key={a.doc} className="card pn-pdfcard">
            <div className="pn-bar">
              <strong>{a.title}</strong>
              <Pill tone="teal">Se arma solo</Pill>
            </div>
            <span className="pn-muted" style={{ fontSize: 12.5 }}>
              {a.desc}
            </span>
            <div className="pn-thumbs">
              {a.list.slice(0, 14).map((m, i) => (
                <Thumb key={m.code} model={m} code={m.code} i={i} />
              ))}
              {a.list.length > 14 && <span className="pn-muted" style={{ fontSize: 12 }}>+{a.list.length - 14} más</span>}
              {a.list.length === 0 && <span className="pn-muted" style={{ fontSize: 12 }}>Sin modelos por ahora</span>}
            </div>
            <PdfLinks doc={a.doc} name={a.title} />
          </div>
        ))}
      </div>

      <div className="card pn-pdfcard">
        <div className="pn-bar">
          <h2>PDF de cada paquete</h2>
          <div className="pn-chips" role="group" aria-label="Paquete">
            {(info?.packages ?? []).map((p) => (
              <button
                key={p.pairs}
                type="button"
                className="chipk"
                aria-pressed={p.pairs === sel}
                onClick={() => setSel(p.pairs)}
              >
                {p.pairs} pares · {p.models} modelos
              </button>
            ))}
          </div>
        </div>
        {infoError && (
          <div className="pn-alert bad" role="alert">
            <span>{infoError}</span>
            <button type="button" className="btn btn-line btn-sm" onClick={loadInfo}>
              Reintentar
            </button>
          </div>
        )}
        {!info && !infoError && <p className="pn-muted" style={{ margin: 0 }}>Cargando paquetes…</p>}
        {pkg && (
          <>
            <div className="pn-bar">
              <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: 13 }}>
                <strong>Paquete de {pkg.pairs} pares</strong>
                <span className="pn-muted">
                  {pkg.list} · {pkg.discount}% de descuento · {info?.pricesAvailable ? `${money(pkg.price)} en la tienda` : "precio sin calcular"}
                </span>
                <Pill tone="ok">{contents.reduce((s, [, q]) => s + q, 0)} de {pkg.pairs} pares</Pill>
              </span>
              <PdfLinks doc={`paquete-${pkg.pairs}`} name={`Paquete de ${pkg.pairs} pares`} />
            </div>
            <div className="pn-pkprev">
              {contents.map(([code, q], i) => (
                <div key={code} className="pn-pkitem">
                  <Thumb model={byCode.get(code)} code={code} i={i} size={56} />
                  <strong>{code}</strong>
                  {q > 1 && <span>× {q}</span>}
                </div>
              ))}
            </div>
            <p className="pn-note">
              Así sale el PDF del paquete: modelos por familia con sus pares, descuento y precio del día. El
              contenido, la foto y el descuento se cambian arriba, en «Paquetes de pares»; ahí también se crean y se
              borran paquetes.
            </p>
          </>
        )}
      </div>

      {pkg && (
        <div className="card pn-pdfcard">
          <div className="pn-bar" style={{ alignItems: "flex-end" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 240, flex: "1 1 300px" }}>
              <h2>3 opciones por presupuesto · Paquete de {pkg.pairs} pares</h2>
              <span className="pn-muted" style={{ fontSize: 12.5 }}>
                Paquete en la tienda: {mxn(pkg.price)} · se buscan mezclas a ±5% con {pkg.discount}% de descuento
                {info?.inventoryInUse ? " · solo modelos con existencia" : ""}
              </span>
            </div>
            <div className="pn-budget">
              <div className="fld" style={{ width: 200 }}>
                <label className="lbl" htmlFor="pkb-in">
                  Presupuesto del paquete ($)
                </label>
                <input
                  id="pkb-in"
                  className="in"
                  type="text"
                  inputMode="decimal"
                  value={bText}
                  onChange={(e) => setBudgetText((prev) => ({ ...prev, [sel]: e.target.value }))}
                  onKeyDown={(e) => e.key === "Enter" && generate()}
                  aria-describedby={msg[sel] ? "pkb-msg" : undefined}
                />
              </div>
              <button type="button" className="btn btn-pri btn-sm" onClick={generate} disabled={busy === "gen"}>
                {busy === "gen" ? "Generando…" : "Generar 3 opciones"}
              </button>
              <button
                type="button"
                className="btn btn-line btn-sm"
                onClick={() => {
                  setBudgetText((prev) => ({ ...prev, [sel]: String(pkg.price) }));
                  setMsg((m) => ({ ...m, [sel]: "" }));
                }}
              >
                Precio actual
              </button>
            </div>
          </div>
          {msg[sel] && (
            <p id="pkb-msg" role="alert" style={{ margin: 0, fontSize: 12.5, color: "#7B2420" }}>
              {msg[sel]}
            </p>
          )}
          {res && (
            <>
              <div className="pn-opts">
                {res.options.map((o, i) => {
                  const dif = res.budget ? ((o.total - res.budget) / res.budget) * 100 : 0;
                  const d = Math.round(dif * 10) / 10;
                  return (
                    <div key={i} className="pn-opt">
                      <div className="pn-opt-h">
                        <strong>Opción {i + 1}</strong>
                        <span>{mxn(o.total)}</span>
                      </div>
                      <span className="pn-muted" style={{ fontSize: 12 }}>
                        {o.title}
                      </span>
                      <span style={{ fontSize: 12, color: "#7E6637", fontWeight: 600 }}>
                        {o.pairs} pares · {o.models} modelos · {d > 0 ? "+" : ""}
                        {d.toFixed(1)}% vs. presupuesto
                      </span>
                      <div className="pn-thumbs">
                        {Object.keys(o.contents)
                          .slice(0, 8)
                          .map((code, j) => (
                            <Thumb key={code} model={byCode.get(code)} code={code} i={j} />
                          ))}
                        {o.models > 8 && <span className="pn-muted" style={{ fontSize: 12 }}>+{o.models - 8}</span>}
                      </div>
                      <button
                        type="button"
                        className="btn btn-line btn-sm"
                        style={{ alignSelf: "flex-start" }}
                        onClick={() => downloadQuote([o], `opt-${i}`)}
                        disabled={busy === `opt-${i}`}
                        aria-label={`Descargar PDF de la opción ${i + 1}`}
                      >
                        {busy === `opt-${i}` ? "Preparando…" : "PDF de esta opción"}
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="pn-bar">
                <span className="pn-muted" style={{ fontSize: 12.5 }}>
                  Con los modelos y precios de hoy este paquete queda entre {mxn(res.range.lo)} y {mxn(res.range.hi)}.
                </span>
                <div className="pn-budget">
                  <div className="fld" style={{ width: 130 }}>
                    <label className="lbl" htmlFor="pkb-lang">
                      Idioma del PDF
                    </label>
                    <select id="pkb-lang" className="in" value={lang} onChange={(e) => setLang(e.target.value === "en" ? "en" : "es")}>
                      <option value="es">Español</option>
                      <option value="en">Inglés</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    className="btn btn-pri btn-sm"
                    onClick={() => downloadQuote(res.options, "all")}
                    disabled={busy === "all"}
                  >
                    {busy === "all" ? "Preparando…" : "Descargar cotización (3 opciones)"}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
