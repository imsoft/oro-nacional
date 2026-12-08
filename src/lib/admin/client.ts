// Llamadas del panel a sus rutas de API (/api/admin/*), con el token de la
// sesión. El rol de administrador se verifica en el servidor en cada ruta.
import { supabase } from "@/lib/supabase/client";

export class AdminApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** fetch con Authorization: Bearer <token>. Lanza AdminApiError si la respuesta no es 2xx. */
export async function adminFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new AdminApiError("Tu sesión expiró. Vuelve a iniciar sesión.", 401);

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, { ...init, headers, cache: "no-store" });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw new AdminApiError(json?.error || "No se pudo completar la acción", response.status);
  }
  return json as T;
}

/**
 * Como adminFetch, pero para respuestas de archivo (p. ej. un PDF): devuelve
 * el Blob y el nombre que manda el servidor en Content-Disposition.
 */
export async function adminFetchFile(url: string, init: RequestInit = {}): Promise<{ blob: Blob; fileName: string | null }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new AdminApiError("Tu sesión expiró. Vuelve a iniciar sesión.", 401);

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, { ...init, headers, cache: "no-store" });
  if (!response.ok) {
    const json = await response.json().catch(() => null);
    throw new AdminApiError(json?.error || "No se pudo completar la acción", response.status);
  }
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const fileName = /filename="([^"]+)"/.exec(disposition)?.[1] ?? null;
  return { blob: await response.blob(), fileName };
}

/** Texto de error para mostrar en un aviso. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Error inesperado";
}
