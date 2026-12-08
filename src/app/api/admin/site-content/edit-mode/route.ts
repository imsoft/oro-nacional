import { NextResponse } from "next/server";
import { draftMode } from "next/headers";
import { guardAdmin } from "@/lib/admin/server";

export const dynamic = "force-dynamic";

/**
 * Entra o sale del modo «Editar en la página» (Draft Mode de Next).
 * Entrar requiere sesión de admin (se verifica aquí, en el servidor); la
 * cookie de Draft Mode no se puede adivinar (cambia en cada compilación).
 * Salir no requiere sesión: solo borra la cookie.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const enabled = body?.enabled === true;
  const draft = await draftMode();

  if (!enabled) {
    draft.disable();
    return NextResponse.json({ enabled: false });
  }

  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  draft.enable();
  return NextResponse.json({ enabled: true });
}
