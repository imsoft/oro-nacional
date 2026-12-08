import { NextResponse } from "next/server";
import { guardAdmin, revalidateLocalized, revalidateCatalogPdfs, CATALOG_PATHS } from "@/lib/admin/server";
import { getBroquelPairPrices } from "@/lib/broquel-catalog/server";
import type { BroquelCatalogRow, BroquelFamilyRow } from "@/lib/broquel-catalog/types";
import type { AdminCatalogModel, AdminCatalogResponse, UnlinkedBroquelSubcategory } from "@/lib/admin/types";
import { CATALOG_STATUSES } from "@/lib/admin/types";

export const dynamic = "force-dynamic";

/** Id de la categoría interna "Broquel" (los modelos son sus subcategorías). */
async function broquelCategoryId(admin: Parameters<typeof getBroquelPairPrices>[0]) {
  const { data } = await admin
    .from("internal_categories")
    .select("id, name")
    .order("created_at", { ascending: true });
  const row = (data ?? []).find((c: { name: string | null }) =>
    ["broquel", "broqueles"].includes((c.name ?? "").trim().toLowerCase())
  );
  return (row?.id as string | undefined) ?? null;
}

/**
 * Catálogo completo para el panel: familias, todos los modelos (también los
 * ocultos) con inventario, precio SIA y precio por par, y las subcategorías de
 * Broquel que aún no tienen ficha en el catálogo. Solo administradores.
 */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const [familiesRes, modelsRes, categoryId] = await Promise.all([
    admin.from("broquel_families").select("*").order("sort_disponibles", { ascending: true }),
    admin.from("broquel_catalog").select("*").order("sort_order", { ascending: true }),
    broquelCategoryId(admin),
  ]);

  if (familiesRes.error || modelsRes.error) {
    console.error("[admin/catalog] lectura:", familiesRes.error ?? modelsRes.error);
    return NextResponse.json(
      { error: "No se pudo leer el catálogo. ¿Ya se corrieron las migraciones 060 y 061?" },
      { status: 500 }
    );
  }

  const rows = (modelsRes.data ?? []) as (BroquelCatalogRow & { sia_price: number | string | null })[];
  const prices = await getBroquelPairPrices(admin, rows);
  const models: AdminCatalogModel[] = rows.map((row) => ({
    ...row,
    price_per_pair: prices.get(row.code) ?? null,
  }));

  let unlinked: UnlinkedBroquelSubcategory[] = [];
  if (categoryId) {
    const { data: subs } = await admin
      .from("internal_subcategories")
      .select("id, name, special_code")
      .eq("internal_category_id", categoryId)
      .order("name", { ascending: true });
    const linked = new Set(rows.map((r) => r.subcategory_id));
    unlinked = ((subs ?? []) as UnlinkedBroquelSubcategory[]).filter((s) => !linked.has(s.id));
  }

  const body: AdminCatalogResponse = {
    families: (familiesRes.data ?? []) as BroquelFamilyRow[],
    models,
    unlinked,
  };
  return NextResponse.json(body);
}

/**
 * Agrega al catálogo una subcategoría de Broquel que ya tiene costos
 * (se crea en Categorías internas / calculadora Broquel).
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const body = await request.json().catch(() => null);
  const subcategoryId = typeof body?.subcategory_id === "string" ? body.subcategory_id : "";
  const familyKey = typeof body?.family_key === "string" ? body.family_key.trim() : "";
  const nameEs = typeof body?.name_es === "string" ? body.name_es.trim().slice(0, 120) : "";
  const status = CATALOG_STATUSES.includes(body?.status) ? body.status : "oculto";

  if (!subcategoryId || !familyKey || !nameEs) {
    return NextResponse.json({ error: "Faltan la subcategoría, la familia o el nombre" }, { status: 400 });
  }

  const categoryId = await broquelCategoryId(admin);
  const { data: sub } = await admin
    .from("internal_subcategories")
    .select("id, special_code, internal_category_id")
    .eq("id", subcategoryId)
    .maybeSingle();
  if (!sub || !categoryId || sub.internal_category_id !== categoryId) {
    return NextResponse.json({ error: "La subcategoría no es de Broquel" }, { status: 400 });
  }
  const code = String(sub.special_code ?? "").trim().toUpperCase();
  if (!code) {
    return NextResponse.json(
      { error: "La subcategoría no tiene clave (código especial). Agrégala en Categorías internas." },
      { status: 400 }
    );
  }

  const { data: last } = await admin
    .from("broquel_catalog")
    .select("sort_order")
    .eq("family_key", familyKey)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await admin.from("broquel_catalog").insert({
    subcategory_id: subcategoryId,
    code,
    name_es: nameEs,
    family_key: familyKey,
    status,
    sort_order: (Number(last?.sort_order) || 0) + 1,
  });
  if (error) {
    console.error("[admin/catalog] alta:", error);
    const duplicated = error.code === "23505";
    return NextResponse.json(
      { error: duplicated ? `La clave ${code} ya está en el catálogo` : "No se pudo agregar el modelo" },
      { status: duplicated ? 409 : 500 }
    );
  }

  if (status !== "oculto") {
    revalidateLocalized(CATALOG_PATHS);
    revalidateCatalogPdfs();
  }
  return NextResponse.json({ success: true, code });
}
