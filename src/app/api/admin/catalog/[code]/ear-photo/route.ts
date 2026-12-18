import { NextResponse } from "next/server";
import { guardAdmin, revalidateLocalized, CATALOG_PATHS } from "@/lib/admin/server";
import { publicUrlOf, statObject } from "@/lib/media/server";
import { MEDIA_BUCKET } from "@/lib/media/library";

export const dynamic = "force-dynamic";

const MISSING_076 = "Falta correr la migración 076 en el SQL Editor de Supabase.";

/** Postgres: la columna no existe (falta la migración). */
const isMissingColumn = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42703" || /ear_photo_path/.test(error.message ?? ""));

async function save(code: string, value: string | null, admin: Parameters<typeof statObject>[0]) {
  const { data, error } = await admin
    .from("broquel_catalog")
    .update({ ear_photo_path: value })
    .eq("code", code)
    .select("code")
    .maybeSingle();
  if (isMissingColumn(error)) return NextResponse.json({ error: MISSING_076 }, { status: 409 });
  if (error) {
    console.error("[admin/catalog] foto en oreja:", error);
    return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "El modelo no existe" }, { status: 404 });
  revalidateLocalized(CATALOG_PATHS);
  return NextResponse.json({ success: true, ear_photo_path: value });
}

/**
 * Asigna a un modelo su foto en la oreja (Productos › Fotos en oreja).
 * Body JSON: { path: "broqueles/<archivo>.jpg" }. La foto la sube el navegador
 * directo a Storage con URL firmada (uploadMedia); aquí solo se revisa que
 * exista y se guarda su URL pública.
 */
export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const code = decodeURIComponent((await params).code);

  const body = await request.json().catch(() => null);
  const path = typeof body?.path === "string" ? body.path : "";
  if (!/^broqueles\/[A-Za-z0-9_.-]+\.(jpe?g|png|webp)$/i.test(path) || path.includes("..")) {
    return NextResponse.json({ error: "Falta la foto" }, { status: 400 });
  }
  if (!(await statObject(guard.admin, path))) {
    return NextResponse.json({ error: "La foto no se subió completa. Intenta de nuevo." }, { status: 400 });
  }
  return save(code, publicUrlOf(guard.admin, MEDIA_BUCKET, path), guard.admin);
}

/** Quita la foto en oreja: el visor vuelve al dibujo sobre la oreja artificial. */
export async function DELETE(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const code = decodeURIComponent((await params).code);
  return save(code, null, guard.admin);
}
