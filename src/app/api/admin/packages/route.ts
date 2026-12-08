import { NextResponse } from "next/server";
import { guardAdmin, revalidateLocalized, revalidateCatalogPdfs, CATALOG_PATHS } from "@/lib/admin/server";
import { getBroquelPairPrices, readBroquelPackages } from "@/lib/broquel-catalog/server";
import {
  BROQUEL_PACKAGES,
  PACKAGE_SIZES,
  isDesignContents,
  packagePriceRatio,
  validatePackageContents,
} from "@/lib/broquel-catalog/packages";
import type { BroquelCatalogRow } from "@/lib/broquel-catalog/types";
import type { PackageEditorModel, PackageEditorResponse } from "@/lib/admin/types";

export const dynamic = "force-dynamic";

const MISSING_064 = "Falta correr la migración 064 en Supabase para editar los paquetes.";

/**
 * Paquetes listos (también los quitados de la tienda) y los modelos del
 * catálogo con su precio por par, para el editor de Productos › PDFs y
 * paquetes. Solo administradores.
 */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const [pk, modelsRes] = await Promise.all([
    readBroquelPackages(admin),
    admin
      .from("broquel_catalog")
      .select("code, name_es, family_key, status, subcategory_id, photo_path, sort_order")
      .order("sort_order", { ascending: true }),
  ]);
  if (modelsRes.error) {
    console.error("[admin/packages] modelos:", modelsRes.error);
    return NextResponse.json({ error: "No se pudo leer el catálogo" }, { status: 500 });
  }
  const rows = (modelsRes.data ?? []) as Pick<
    BroquelCatalogRow,
    "code" | "name_es" | "family_key" | "status" | "subcategory_id" | "photo_path"
  >[];
  const prices = await getBroquelPairPrices(admin, rows);
  const models: PackageEditorModel[] = rows.map((r) => ({
    code: r.code,
    name: r.name_es,
    family: r.family_key,
    status: r.status,
    photo: r.photo_path ?? null,
    price: prices.get(r.code) ?? null,
  }));
  const body: PackageEditorResponse = {
    has064: pk.hasTable,
    packages: pk.packages,
    models,
    // Proporción para reescalar el precio base del diseño (mismo cálculo que la tienda)
    ratio: prices.size > 0 ? packagePriceRatio((code) => prices.get(code) ?? null) : 1,
  };
  return NextResponse.json(body);
}

/**
 * Guarda un paquete: contenido (modelos y pares), texto de lista, descuento,
 * caja y si se vende. Con `restore: true` vuelve al contenido del diseño.
 * Si el contenido es el del diseño se conserva su precio base; si no, el
 * precio sale de los modelos del paquete.
 */
export async function PUT(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const pairs = Number(body?.pairs);
  const def = BROQUEL_PACKAGES.find((p) => p.pairs === pairs);
  if (!body || !def || !(PACKAGE_SIZES as readonly number[]).includes(pairs)) {
    return NextResponse.json({ error: "Paquete no válido" }, { status: 400 });
  }

  const pk = await readBroquelPackages(admin);
  if (!pk.hasTable) return NextResponse.json({ error: MISSING_064 }, { status: 409 });
  const current = pk.packages.find((p) => p.pairs === pairs) ?? null;

  let contents: Record<string, number>;
  if (body.restore === true) {
    contents = { ...def.contents };
  } else if ("contents" in body) {
    const { data: codes, error } = await admin.from("broquel_catalog").select("code");
    if (error) {
      console.error("[admin/packages] claves:", error);
      return NextResponse.json({ error: "No se pudo leer el catálogo" }, { status: 500 });
    }
    const known = new Set(((codes ?? []) as { code: string }[]).map((c) => c.code));
    const result = validatePackageContents(pairs, body.contents, known);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    contents = result.contents;
  } else {
    contents = current?.contents ?? { ...def.contents };
  }

  const list = body.restore === true ? def.list : "list" in body ? String(body.list ?? "").trim() : (current?.list ?? def.list);
  if (list.length < 1 || list.length > 40) {
    return NextResponse.json({ error: "El texto de lista lleva de 1 a 40 caracteres" }, { status: 400 });
  }
  let discount = body.restore === true ? def.discount : (current?.discount ?? def.discount);
  if ("discount" in body && body.restore !== true) {
    const d = Number(body.discount);
    if (!Number.isFinite(d) || d < 0 || d > 90) {
      return NextResponse.json({ error: "El descuento va de 0 a 90 %" }, { status: 400 });
    }
    discount = Math.round(d * 100) / 100;
  }
  const flag = (key: string, fallback: boolean) => {
    if (!(key in body)) return fallback;
    return body[key] === true;
  };
  for (const key of ["withBox", "active"]) {
    if (key in body && typeof body[key] !== "boolean") {
      return NextResponse.json({ error: "Valor no válido" }, { status: 400 });
    }
  }

  const row = {
    pairs,
    list_label: list,
    discount,
    // Precio del diseño solo con su contenido y su descuento; si no, sale de los modelos
    base_price: isDesignContents(pairs, contents) && discount === def.discount ? def.basePrice : null,
    contents,
    with_box: flag("withBox", current?.withBox ?? true),
    active: flag("active", current?.active ?? true),
    photo_path: current?.photo ?? def.photo,
    pdf_path: current?.pdf ?? def.pdf,
    pdf_file_name: current?.pdfFileName ?? def.pdfFileName,
    sort_order: BROQUEL_PACKAGES.indexOf(def) + 1,
    updated_at: new Date().toISOString(),
  };
  const { error } = await admin.from("broquel_packages").upsert(row, { onConflict: "pairs" });
  if (error) {
    console.error("[admin/packages] guardar:", error);
    return NextResponse.json({ error: "No se pudo guardar el paquete" }, { status: 500 });
  }
  revalidateLocalized(CATALOG_PATHS);
  revalidateCatalogPdfs();

  const next = await readBroquelPackages(admin);
  return NextResponse.json({ has064: next.hasTable, packages: next.packages });
}
