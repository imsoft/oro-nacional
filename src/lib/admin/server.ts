// Utilidades de las rutas de API del panel (SOLO servidor).
// Cada ruta de /api/admin/* verifica aquí, en el servidor, que quien llama
// tenga sesión de administrador antes de usar el cliente con service role.
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/payment-links/server";
import { routing } from "@/i18n/routing";
import { CATALOG_PDF_ROOT, allCatalogPdfPaths } from "@/lib/broquel-catalog/pdfs";

if (typeof window !== "undefined") {
  throw new Error("lib/admin/server solo puede usarse en el servidor");
}

type AdminGuard =
  | { ok: true; admin: SupabaseClient; user: { id: string; email: string | null } }
  | { ok: false; response: NextResponse };

/**
 * Comprueba el token (Authorization: Bearer) y el rol admin en profiles.
 * Devuelve el cliente con service role o la respuesta de error (401/503).
 */
export async function guardAdmin(request: Request): Promise<AdminGuard> {
  const admin = createAdminClient();
  if (!admin) {
    return { ok: false, response: NextResponse.json({ error: "Servicio no disponible" }, { status: 503 }) };
  }
  const user = await requireAdmin(admin, request.headers.get("authorization"));
  if (!user) {
    return { ok: false, response: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
  }
  return { ok: true, admin, user };
}

/**
 * Revalida páginas públicas en todos los idiomas. Las rutas viven bajo
 * /[locale] (el proxy reescribe /catalog a /es/catalog), así que se revalida
 * la ruta de destino de cada idioma.
 */
export function revalidateLocalized(paths: string[]) {
  for (const path of paths) {
    const suffix = path === "/" ? "" : path;
    for (const locale of routing.locales) {
      revalidatePath(`/${locale}${suffix}`);
    }
  }
}

/** Páginas que muestran el catálogo de broqueles. */
export const CATALOG_PATHS = ["/", "/catalog"];

/**
 * Regenera los PDF del catálogo (catálogo digital, próximos y paquetes, en es
 * y en) en el siguiente pedido. Se llama junto con CATALOG_PATHS cuando cambia
 * algo visible del catálogo.
 *
 * La carpeta completa (`/api/catalogo/pdf`, tipo "layout") cubre los paquetes
 * de cualquier tamaño, también los creados o borrados en el panel; las rutas
 * exactas de `packageSizes` y de los del diseño se marcan además una por una.
 */
export function revalidateCatalogPdfs(packageSizes: readonly number[] = []) {
  revalidatePath(CATALOG_PDF_ROOT, "layout");
  for (const path of allCatalogPdfPaths(packageSizes)) revalidatePath(path);
}

/** Páginas que muestran los datos legales de la empresa. */
export const LEGAL_PATHS = ["/privacy", "/terms"];
