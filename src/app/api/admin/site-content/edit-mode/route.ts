import { NextResponse } from "next/server";
import { cookies, draftMode } from "next/headers";
import { guardAdmin } from "@/lib/admin/server";
import {
  EDIT_SESSION_COOKIE,
  createEditSessionValue,
  editSessionCookieOptions,
} from "@/lib/site-content/edit-session";

export const dynamic = "force-dynamic";

/**
 * Entra o sale del modo «Editar en la página».
 * Entrar requiere sesión de admin (Bearer, se verifica aquí en el servidor) y
 * pone dos cookies: la de Draft Mode de Next y una sesión de edición firmada
 * (id del admin, 8 h). Para ver borradores hacen falta las dos: la de Draft
 * Mode sola es igual para todos y no basta (ver site-content/edit-session.ts).
 * Salir no requiere sesión: borra ambas cookies.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const enabled = body?.enabled === true;
  const draft = await draftMode();
  const store = await cookies();

  if (!enabled) {
    draft.disable();
    store.set(EDIT_SESSION_COOKIE, "", { ...editSessionCookieOptions, maxAge: 0 });
    return NextResponse.json({ enabled: false });
  }

  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;

  const session = createEditSessionValue(guard.user.id);
  if (!session) {
    return NextResponse.json({ error: "El modo edición no está configurado en el servidor" }, { status: 503 });
  }
  store.set(EDIT_SESSION_COOKIE, session, editSessionCookieOptions);
  draft.enable();
  return NextResponse.json({ enabled: true });
}
