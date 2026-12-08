import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { isValidPackagePairs } from "@/lib/broquel-catalog/packages";
import { readStoredPackages, revalidatePackages } from "@/lib/broquel-catalog/packages-admin";
import { readBroquelPackages } from "@/lib/broquel-catalog/server";
import type { PackageWriteResponse } from "@/lib/admin/types";

export const dynamic = "force-dynamic";

/** Mismo bucket y carpeta que las fotos de los modelos (catalog/[code]/photo). */
const BUCKET = "product-images";
const MAX_BYTES = 6 * 1024 * 1024;
/** El navegador convierte a JPG o PNG lo demás (toPdfFriendlyImage); WebP se acepta si no pudo. */
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Sube la foto de la caja de un paquete (form: pairs, file). photo_path
 * guarda la URL pública de Storage; el sitio y los PDF la usan tal cual.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const pairs = Number(form?.get("pairs"));
  if (!isValidPackagePairs(pairs)) return NextResponse.json({ error: "Paquete no válido" }, { status: 400 });
  if (!(file instanceof File)) return NextResponse.json({ error: "Falta la foto" }, { status: 400 });
  const ext = TYPES[file.type];
  if (!ext) return NextResponse.json({ error: "La foto debe ser JPG, PNG o WebP" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "La foto pesa más de 6 MB" }, { status: 400 });

  const stored = await readStoredPackages(admin);
  if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: stored.status });
  if (!stored.packages.some((p) => p.pairs === pairs)) {
    return NextResponse.json({ error: "El paquete no existe" }, { status: 404 });
  }

  const path = `broqueles/paquete-${pairs}-${Date.now()}.${ext}`;
  const { error: uploadError } = await admin.storage
    .from(BUCKET)
    .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
  if (uploadError) {
    console.error("[admin/packages] foto:", uploadError);
    return NextResponse.json({ error: "No se pudo subir la foto" }, { status: 500 });
  }
  const { data: pub } = admin.storage.from(BUCKET).getPublicUrl(path);

  const { error } = await admin
    .from("broquel_packages")
    .update({ photo_path: pub.publicUrl, updated_at: new Date().toISOString() })
    .eq("pairs", pairs);
  if (error) {
    console.error("[admin/packages] foto (guardar):", error);
    await admin.storage.from(BUCKET).remove([path]);
    return NextResponse.json({ error: "No se pudo guardar la foto" }, { status: 500 });
  }

  revalidatePackages([pairs]);
  const next = await readBroquelPackages(admin);
  const body: PackageWriteResponse = { has064: next.hasTable, packages: next.packages };
  return NextResponse.json(body);
}
