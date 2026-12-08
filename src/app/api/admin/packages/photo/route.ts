import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { isValidPackagePairs } from "@/lib/broquel-catalog/packages";
import { readStoredPackages, revalidatePackages } from "@/lib/broquel-catalog/packages-admin";
import { readBroquelPackages } from "@/lib/broquel-catalog/server";
import type { PackageWriteResponse } from "@/lib/admin/types";
import { publicUrlOf, statObject } from "@/lib/media/server";
import { MEDIA_BUCKET } from "@/lib/media/library";

export const dynamic = "force-dynamic";

/**
 * Asigna a un paquete una foto ya subida (JSON: { pairs, path }).
 * El navegador la sube directo a Storage con URL firmada
 * (src/lib/media/upload-client.ts, carpeta broqueles/), ya convertida a JPG o
 * PNG para los PDF; así no pasa por esta función (Vercel corta los cuerpos en
 * ~4.5 MB). photo_path guarda la URL pública; el sitio y los PDF la usan tal cual.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const input = await request.json().catch(() => null);
  const pairs = Number(input?.pairs);
  const path = typeof input?.path === "string" ? input.path : "";
  if (!isValidPackagePairs(pairs)) return NextResponse.json({ error: "Paquete no válido" }, { status: 400 });
  if (!/^broqueles\/[A-Za-z0-9_.-]+\.(jpe?g|png|webp)$/i.test(path) || path.includes("..")) {
    return NextResponse.json({ error: "Falta la foto" }, { status: 400 });
  }
  if (!(await statObject(admin, path))) {
    return NextResponse.json({ error: "La foto no se subió completa. Intenta de nuevo." }, { status: 400 });
  }

  const stored = await readStoredPackages(admin);
  if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: stored.status });
  if (!stored.packages.some((p) => p.pairs === pairs)) {
    return NextResponse.json({ error: "El paquete no existe" }, { status: 404 });
  }

  const url = publicUrlOf(admin, MEDIA_BUCKET, path);

  const { error } = await admin
    .from("broquel_packages")
    .update({ photo_path: url, updated_at: new Date().toISOString() })
    .eq("pairs", pairs);
  if (error) {
    console.error("[admin/packages] foto (guardar):", error);
    return NextResponse.json({ error: "No se pudo guardar la foto" }, { status: 500 });
  }

  revalidatePackages([pairs]);
  const next = await readBroquelPackages(admin);
  const body: PackageWriteResponse = { has064: next.hasTable, packages: next.packages };
  return NextResponse.json(body);
}
