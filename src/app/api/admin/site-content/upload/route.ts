import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { SITE_IMAGE_LIBRARY } from "@/lib/site-content/media";
import { listAssets } from "@/lib/media/server";

export const dynamic = "force-dynamic";

/**
 * Fotos para «O elige una del sitio»: las del diseño y las subidas a la
 * biblioteca (o a las carpetas del panel si falta la migración 069), las más
 * recientes primero.
 *
 * Las subidas ya no pasan por aquí: el navegador sube directo a Storage con
 * URL firmada (src/lib/media/upload-client.ts), porque Vercel corta los
 * cuerpos de petición en ~4.5 MB.
 */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  let uploaded: string[] = [];
  try {
    const list = await listAssets(guard.admin, { kind: "image", limit: 60 });
    uploaded = list.assets.map((a) => a.url);
  } catch {
    uploaded = [];
  }
  return NextResponse.json({ uploaded, site: SITE_IMAGE_LIBRARY });
}

export async function POST() {
  return NextResponse.json(
    { error: "Las fotos ahora se suben directo a Storage. Recarga la página e intenta de nuevo." },
    { status: 410 }
  );
}
