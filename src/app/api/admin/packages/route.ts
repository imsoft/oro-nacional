import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { getBroquelPairPrices, getPairDiscountTiers, readBroquelPackages } from "@/lib/broquel-catalog/server";
import {
  PACKAGE_MAX_PAIRS,
  PACKAGE_MIN_PAIRS,
  designPackage,
  isValidPackagePairs,
  packagePdfFileName,
  packagePriceRatio,
  validatePackageContents,
  type StorePackage,
} from "@/lib/broquel-catalog/packages";
import { packageRow, readStoredPackages, revalidatePackages } from "@/lib/broquel-catalog/packages-admin";
import type { BroquelCatalogRow } from "@/lib/broquel-catalog/types";
import type { PackageEditorModel, PackageEditorResponse, PackageWriteResponse } from "@/lib/admin/types";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

/**
 * Paquetes listos (también los quitados de la tienda) y los modelos del
 * catálogo con su precio por par, para el editor de Productos › PDFs y
 * paquetes. Solo administradores.
 */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const [pk, modelsRes, tiers] = await Promise.all([
    readBroquelPackages(admin),
    admin
      .from("broquel_catalog")
      .select("code, name_es, family_key, status, subcategory_id, photo_path, sort_order")
      .order("sort_order", { ascending: true }),
    getPairDiscountTiers(admin),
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
    tiers,
  };
  return NextResponse.json(body);
}

/** Claves de modelo que existen en el catálogo (para validar el contenido). */
async function knownCodes(admin: SupabaseClient): Promise<Set<string> | null> {
  const { data, error } = await admin.from("broquel_catalog").select("code");
  if (error) {
    console.error("[admin/packages] claves:", error);
    return null;
  }
  return new Set(((data ?? []) as { code: string }[]).map((c) => c.code));
}

/** Texto de lista: de 1 a 40 caracteres. */
function parseList(raw: unknown): string | null {
  const list = String(raw ?? "").trim();
  return list.length >= 1 && list.length <= 40 ? list : null;
}

/** Descuento de 0 a 90 %, con hasta 2 decimales. */
function parseDiscount(raw: unknown): number | null {
  const d = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(d) && d >= 0 && d <= 90 ? Math.round(d * 100) / 100 : null;
}

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function respond(admin: SupabaseClient, extra: Partial<PackageWriteResponse> = {}) {
  const next = await readBroquelPackages(admin);
  const body: PackageWriteResponse = { has064: next.hasTable, packages: next.packages, ...extra };
  return NextResponse.json(body);
}

/**
 * Crea un paquete de cualquier tamaño (2 a 500 pares, sin repetir): contenido
 * (sus modelos deben sumar los pares), texto de lista, descuento, caja y si se
 * vende. Un paquete nuevo no tiene precio de diseño: su precio es la suma de
 * sus modelos menos el descuento (lo calcula el servidor al vender).
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return fail("Solicitud no válida");
  const pairs = Number(body.pairs);
  if (!isValidPackagePairs(pairs)) {
    return fail(`El paquete debe ser de ${PACKAGE_MIN_PAIRS} a ${PACKAGE_MAX_PAIRS} pares (número entero).`);
  }
  const list = parseList(body.list);
  if (!list) return fail("El texto de lista lleva de 1 a 40 caracteres");
  const discount = parseDiscount(body.discount);
  if (discount == null) return fail("El descuento va de 0 a 90 %");
  for (const key of ["withBox", "active"]) {
    if (key in body && typeof body[key] !== "boolean") return fail("Valor no válido");
  }

  const known = await knownCodes(admin);
  if (!known) return fail("No se pudo leer el catálogo", 500);
  const result = validatePackageContents(pairs, body.contents, known);
  if (!result.ok) return fail(result.error);

  const stored = await readStoredPackages(admin);
  if (!stored.ok) return fail(stored.error, stored.status);
  if (stored.packages.some((p) => p.pairs === pairs)) {
    return fail(`Ya hay un paquete de ${pairs} pares.`, 409);
  }

  const def = designPackage(pairs);
  const pkg: Omit<StorePackage, "models" | "basePrice"> = {
    pairs,
    list,
    discount,
    contents: result.contents,
    withBox: body.withBox !== false,
    active: body.active !== false,
    // Un tamaño del diseño que se vuelve a crear recupera su foto y su PDF fijo
    photo: def?.photo ?? null,
    pdf: def?.pdf ?? "",
    pdfFileName: def?.pdfFileName ?? packagePdfFileName(pairs),
  };
  const { error } = await admin.from("broquel_packages").insert(packageRow(pkg));
  if (error) {
    if (error.code === "23505") return fail(`Ya hay un paquete de ${pairs} pares.`, 409);
    if (error.code === "23514") {
      return fail("La base todavía no acepta ese tamaño: falta correr la migración 067 en Supabase.", 409);
    }
    console.error("[admin/packages] crear:", error);
    return fail("No se pudo crear el paquete", 500);
  }
  revalidatePackages([pairs], true);
  return respond(admin);
}

/**
 * Guarda un paquete existente: contenido (modelos y pares), texto de lista,
 * descuento, caja, si se vende y quitar la foto (`photo: null`). Con
 * `restore: true` un paquete del diseño vuelve a su contenido, lista y
 * descuento. Si el contenido y el descuento son los del diseño se conserva su
 * precio base; si no, el precio sale de los modelos del paquete.
 */
export async function PUT(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const pairs = Number(body?.pairs);
  if (!body || !isValidPackagePairs(pairs)) return fail("Paquete no válido");

  const stored = await readStoredPackages(admin);
  if (!stored.ok) return fail(stored.error, stored.status);
  const current = stored.packages.find((p) => p.pairs === pairs);
  if (!current) return fail("El paquete no existe", 404);
  const def = designPackage(pairs);
  const restore = body.restore === true;
  if (restore && !def) return fail("Este paquete no es del diseño: no hay contenido original al cual volver");

  let contents = current.contents;
  if (restore && def) {
    contents = { ...def.contents };
  } else if ("contents" in body) {
    const known = await knownCodes(admin);
    if (!known) return fail("No se pudo leer el catálogo", 500);
    const result = validatePackageContents(pairs, body.contents, known);
    if (!result.ok) return fail(result.error);
    contents = result.contents;
  }

  let list = current.list;
  if (restore && def) list = def.list;
  else if ("list" in body) {
    const parsed = parseList(body.list);
    if (!parsed) return fail("El texto de lista lleva de 1 a 40 caracteres");
    list = parsed;
  }

  let discount = current.discount;
  if (restore && def) discount = def.discount;
  else if ("discount" in body) {
    const parsed = parseDiscount(body.discount);
    if (parsed == null) return fail("El descuento va de 0 a 90 %");
    discount = parsed;
  }

  for (const key of ["withBox", "active"]) {
    if (key in body && typeof body[key] !== "boolean") return fail("Valor no válido");
  }
  if ("photo" in body && body.photo !== null) return fail("Para cambiar la foto usa «Subir foto»");

  const active = "active" in body ? body.active === true : current.active;
  const row = packageRow({
    ...current,
    contents,
    list,
    discount,
    withBox: "withBox" in body ? body.withBox === true : current.withBox,
    active,
    // Quitar la foto: los del diseño vuelven a la de su caja; los demás quedan sin foto
    photo: "photo" in body ? null : current.photo === def?.photo ? null : current.photo,
  });
  const { error } = await admin.from("broquel_packages").update(row).eq("pairs", pairs);
  if (error) {
    console.error("[admin/packages] guardar:", error);
    return fail("No se pudo guardar el paquete", 500);
  }
  revalidatePackages([pairs], active !== current.active);
  return respond(admin);
}

/**
 * Borra un paquete (?pairs=N). Si algún pedido lo trae no se borra: se quita
 * de la tienda (así sus existencias se siguen descontando al pagarse y el
 * historial conserva su contenido) y se avisa. Tampoco se borra el último
 * paquete que queda: sin filas la tienda volvería a los 5 del diseño.
 */
export async function DELETE(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const pairs = Number(new URL(request.url).searchParams.get("pairs"));
  if (!isValidPackagePairs(pairs)) return fail("Paquete no válido");

  const stored = await readStoredPackages(admin);
  if (!stored.ok) return fail(stored.error, stored.status);
  const current = stored.packages.find((p) => p.pairs === pairs);
  if (!current) return fail("El paquete no existe", 404);

  const { count, error: countError } = await admin
    .from("order_items")
    .select("id", { count: "exact", head: true })
    .eq("line_kind", "paquete")
    .eq("package_pairs", pairs);
  // Sin la 062 no existen las columnas y tampoco puede haber pedidos de paquetes
  if (countError && countError.code !== "42703") {
    console.error("[admin/packages] pedidos del paquete:", countError);
    return fail("No se pudo revisar si hay pedidos con este paquete", 500);
  }
  const orders = countError ? 0 : (count ?? 0);
  const last = stored.packages.length <= 1;

  if (orders > 0 || last) {
    const message =
      orders > 0
        ? `El paquete de ${pairs} pares está en ${orders} ${orders === 1 ? "pedido" : "pedidos"}: no se borra, se quitó de la tienda.`
        : `Es el único paquete: no se borra, se quitó de la tienda.`;
    if (current.active) {
      const { error } = await admin
        .from("broquel_packages")
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq("pairs", pairs);
      if (error) {
        console.error("[admin/packages] quitar de la tienda:", error);
        return fail("No se pudo quitar el paquete de la tienda", 500);
      }
      revalidatePackages([pairs], true);
    }
    return respond(admin, { deactivated: true, message });
  }

  const { error } = await admin.from("broquel_packages").delete().eq("pairs", pairs);
  if (error) {
    console.error("[admin/packages] borrar:", error);
    return fail("No se pudo borrar el paquete", 500);
  }
  revalidatePackages([pairs], true);
  return respond(admin, { deleted: true, message: `Paquete de ${pairs} pares borrado.` });
}
