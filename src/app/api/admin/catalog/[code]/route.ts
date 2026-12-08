import { NextResponse } from "next/server";
import { guardAdmin, revalidateLocalized, revalidateCatalogPdfs, CATALOG_PATHS } from "@/lib/admin/server";
import { getStoreRules } from "@/lib/admin/store-rules";
import { CATALOG_STATUSES, type CatalogModelPatch } from "@/lib/admin/types";

export const dynamic = "force-dynamic";

const text = (value: unknown, max: number): string | null => {
  if (value == null) return null;
  if (typeof value !== "string") throw new Error("texto");
  const trimmed = value.trim().slice(0, max);
  return trimmed || null;
};

const int = (value: unknown, min: number, max: number): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error("número");
  return Math.min(max, Math.max(min, Math.round(n)));
};

/**
 * Valida y copia solo los campos permitidos. Fotos, clave y subcategoría no se
 * cambian aquí (las fotos tienen su propia ruta; la clave sale de la subcategoría).
 */
function parsePatch(body: Record<string, unknown>): CatalogModelPatch {
  const patch: CatalogModelPatch = {};
  if ("name_es" in body) {
    const name = text(body.name_es, 120);
    if (!name) throw new Error("El nombre en español no puede quedar vacío");
    patch.name_es = name;
  }
  if ("name_en" in body) patch.name_en = text(body.name_en, 120);
  if ("family_key" in body) {
    const family = text(body.family_key, 20);
    if (!family) throw new Error("Elige una familia");
    patch.family_key = family;
  }
  if ("status" in body) {
    if (!CATALOG_STATUSES.includes(body.status as never)) throw new Error("Estado no válido");
    patch.status = body.status as CatalogModelPatch["status"];
  }
  if ("season_label" in body) patch.season_label = text(body.season_label, 60);
  if ("measure_label" in body) patch.measure_label = text(body.measure_label, 40);
  if ("measure_mm" in body) {
    patch.measure_mm =
      body.measure_mm == null || body.measure_mm === ""
        ? null
        : Math.round(Math.min(100, Math.max(0, Number(body.measure_mm))) * 100) / 100;
    if (patch.measure_mm != null && !Number.isFinite(patch.measure_mm)) throw new Error("Medida no válida");
  }
  if ("measure_approx" in body) patch.measure_approx = body.measure_approx === true;
  if ("tags" in body) {
    if (!Array.isArray(body.tags)) throw new Error("Etiquetas no válidas");
    patch.tags = Array.from(
      new Set(
        body.tags
          .filter((t): t is string => typeof t === "string")
          .map((t) => t.trim().slice(0, 40))
          .filter(Boolean)
      )
    ).slice(0, 20);
  }
  if ("sort_order" in body) patch.sort_order = int(body.sort_order, -100000, 100000);
  if ("stock" in body) patch.stock = int(body.stock, 0, 1000000);
  if ("stock_min" in body) patch.stock_min = int(body.stock_min, 0, 1000000);
  return patch;
}

/** Cambia un modelo del catálogo. Solo administradores. */
export async function PATCH(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;
  const { code } = await params;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Datos no válidos" }, { status: 400 });
  }

  let patch: CatalogModelPatch;
  try {
    patch = parsePatch(body as Record<string, unknown>);
  } catch (error) {
    const message = error instanceof Error && error.message.length > 8 ? error.message : "Datos no válidos";
    return NextResponse.json({ error: message }, { status: 400 });
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "No hay cambios" }, { status: 400 });
  }
  const modelCode = decodeURIComponent(code);

  // «Desactivar solo los modelos que se agoten» (migración 064): al capturar
  // 0 pares el modelo disponible se oculta, y el que se ocultó solo por
  // agotarse vuelve a disponible al capturar existencia. Un cambio manual de
  // estado manda sobre la regla.
  const row: CatalogModelPatch & { sold_out_hidden_at?: string | null } = { ...patch };
  if ("stock" in patch || "status" in patch) {
    const rules = await getStoreRules(admin);
    if (rules.has064) {
      const { data: current } = await admin
        .from("broquel_catalog")
        .select("stock, status, sold_out_hidden_at")
        .eq("code", modelCode)
        .maybeSingle();
      if (current && "status" in patch) {
        row.sold_out_hidden_at = null;
      } else if (current && rules.autoHideSoldOut && typeof patch.stock === "number") {
        if (patch.stock === 0 && current.stock > 0 && current.status === "disponible") {
          row.status = "oculto";
          row.sold_out_hidden_at = new Date().toISOString();
        } else if (patch.stock > 0 && current.status === "oculto" && current.sold_out_hidden_at) {
          row.status = "disponible";
          row.sold_out_hidden_at = null;
        }
      }
    }
  }

  const { data, error } = await admin
    .from("broquel_catalog")
    .update(row)
    .eq("code", modelCode)
    .select("*")
    .maybeSingle();

  if (error || !data) {
    console.error("[admin/catalog] cambio:", error);
    return NextResponse.json(
      { error: error?.code === "23503" ? "La familia no existe" : "No se pudo guardar el modelo" },
      { status: error ? 500 : 404 }
    );
  }

  // Inventario y mínimo no se ven en el sitio; lo demás sí
  const onlyPrivate = Object.keys(row).every((k) => k === "stock" || k === "stock_min");
  if (!onlyPrivate) {
    revalidateLocalized(CATALOG_PATHS);
    revalidateCatalogPdfs();
  }

  return NextResponse.json({ success: true, model: data });
}

/** Bucket de las fotos que se suben desde el panel (ver ./photo/route.ts). */
const PHOTO_BUCKET = "product-images";
const PHOTO_MARKER = `/storage/v1/object/public/${PHOTO_BUCKET}/`;

/**
 * Ruta dentro del bucket de una foto subida desde el panel. Las fotos de la
 * siembra (/rediseno/...) son archivos estáticos del sitio y no se tocan.
 */
function storagePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const at = url.indexOf(PHOTO_MARKER);
  if (at < 0) return null;
  const path = decodeURIComponent(url.slice(at + PHOTO_MARKER.length).split("?")[0]);
  return path.startsWith("broqueles/") ? path : null;
}

/**
 * Borra un modelo del catálogo. Solo administradores.
 *
 * Solo se permite si el modelo no aparece en ningún pedido (líneas de modelo
 * o de paquete personalizado: order_items.model_code) ni en el contenido de un
 * paquete listo (broquel_packages.contents, del que también se descuenta el
 * inventario de los pedidos de paquete). Si aparece, responde 409 y sugiere
 * ocultarlo (descontinuado).
 *
 * Se borra la ficha de broquel_catalog y sus fotos subidas al Storage. La
 * subcategoría interna con sus costos se conserva: vuelve a la lista de
 * «Agregar modelo» por si se quiere dar de alta otra vez.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;
  const modelCode = decodeURIComponent((await params).code);

  const { data: model, error: readError } = await admin
    .from("broquel_catalog")
    .select("id, code, photo_path, photo_full_path, face_photo_path")
    .eq("code", modelCode)
    .maybeSingle();
  if (readError) {
    console.error("[admin/catalog] borrar (lectura):", readError);
    return NextResponse.json({ error: "No se pudo leer el modelo" }, { status: 500 });
  }
  if (!model) return NextResponse.json({ error: "El modelo no existe" }, { status: 404 });

  // ¿Aparece en algún pedido? (también product_sku, que guarda la clave en las líneas de modelo)
  const [byCode, bySku, packagesRes] = await Promise.all([
    admin.from("order_items").select("order_id", { count: "exact", head: true }).eq("model_code", modelCode),
    admin
      .from("order_items")
      .select("order_id", { count: "exact", head: true })
      .eq("line_kind", "modelo")
      .eq("product_sku", modelCode),
    admin.from("broquel_packages").select("pairs, contents"),
  ]);
  if (byCode.error || bySku.error) {
    console.error("[admin/catalog] borrar (pedidos):", byCode.error ?? bySku.error);
    return NextResponse.json({ error: "No se pudo comprobar si el modelo está en pedidos" }, { status: 500 });
  }
  // Sin la migración 064 la tabla de paquetes no existe (42P01): no hay paquetes que revisar
  if (packagesRes.error && packagesRes.error.code !== "42P01") {
    console.error("[admin/catalog] borrar (paquetes):", packagesRes.error);
    return NextResponse.json({ error: "No se pudo comprobar los paquetes" }, { status: 500 });
  }

  const inOrders = Math.max(byCode.count ?? 0, bySku.count ?? 0);
  if (inOrders > 0) {
    return NextResponse.json(
      {
        error: `${modelCode} aparece en ${inOrders === 1 ? "1 línea de pedido" : `${inOrders} líneas de pedido`} y no se puede borrar. Márcalo como «Oculto» (descontinuado) para quitarlo del catálogo sin perder el historial.`,
      },
      { status: 409 }
    );
  }
  const packages = ((packagesRes.data ?? []) as { pairs: number; contents: Record<string, unknown> | null }[])
    .filter((p) => p.contents && Object.prototype.hasOwnProperty.call(p.contents, modelCode))
    .map((p) => p.pairs)
    .sort((a, b) => a - b);
  if (packages.length > 0) {
    return NextResponse.json(
      {
        error: `${modelCode} forma parte del paquete de ${packages.join(", ")} pares (los pedidos de paquete lo usan para descontar inventario) y no se puede borrar. Quítalo del paquete o márcalo como «Oculto» (descontinuado).`,
      },
      { status: 409 }
    );
  }

  const { error } = await admin.from("broquel_catalog").delete().eq("id", model.id);
  if (error) {
    console.error("[admin/catalog] borrar:", error);
    return NextResponse.json({ error: "No se pudo borrar el modelo" }, { status: 500 });
  }

  // Fotos del Storage (si falla, el modelo ya se borró: solo queda el archivo huérfano)
  const paths = Array.from(
    new Set([model.photo_path, model.photo_full_path, model.face_photo_path].map(storagePath).filter((p): p is string => !!p))
  );
  if (paths.length > 0) {
    const { error: storageError } = await admin.storage.from(PHOTO_BUCKET).remove(paths);
    if (storageError) console.error("[admin/catalog] borrar fotos:", storageError, paths);
  }

  revalidateLocalized(CATALOG_PATHS);
  revalidateCatalogPdfs();
  return NextResponse.json({ success: true, code: modelCode });
}
