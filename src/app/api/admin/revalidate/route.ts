import { NextResponse } from "next/server";
import { guardAdmin, revalidateLocalized, CATALOG_PATHS, LEGAL_PATHS } from "@/lib/admin/server";

export const dynamic = "force-dynamic";

const TARGETS: Record<string, string[]> = {
  legal: LEGAL_PATHS,
  catalog: CATALOG_PATHS,
};

/**
 * Regenera páginas públicas después de un cambio hecho desde el panel con el
 * cliente del navegador (p. ej. Ajustes de la tienda). Solo administradores.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const target = typeof body?.target === "string" ? body.target : "";
  const paths = TARGETS[target];
  if (!paths) return NextResponse.json({ error: "Destino no válido" }, { status: 400 });

  revalidateLocalized(paths);
  return NextResponse.json({ success: true });
}
