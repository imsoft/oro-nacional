import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { findUsages, getAsset } from "@/lib/media/server";

export const dynamic = "force-dynamic";

/** Dónde se usa un archivo de la biblioteca: GET ?id= */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const asset = await getAsset(guard.admin, id);
  if (!asset) return NextResponse.json({ error: "El archivo no existe" }, { status: 404 });
  const usages = await findUsages(guard.admin, asset.url, asset.path);
  return NextResponse.json({ usages });
}
