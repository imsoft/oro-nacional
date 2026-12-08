// Entrar y salir de «Editar en la página» desde el navegador.
// Se navega con recarga completa para que el servidor pinte la página con
// los borradores y las marcas (Draft Mode solo cambia en la siguiente petición).
import { adminFetch } from "@/lib/admin/client";

/** Ruta con idioma: es sin prefijo, en con /en. */
export function localizedHref(path: string, locale: string): string {
  if (locale !== "en") return path;
  return path === "/" ? "/en" : `/en${path}`;
}

/** Activa el modo edición (el servidor verifica que sea admin) y abre la página. */
export async function enterEditMode(path = "/", locale = "es"): Promise<void> {
  await adminFetch("/api/admin/site-content/edit-mode", {
    method: "POST",
    body: JSON.stringify({ enabled: true }),
  });
  window.location.assign(localizedHref(path, locale));
}

/** Sale del modo edición y va a `dest` (con idioma). */
export async function exitEditMode(dest: string): Promise<void> {
  await fetch("/api/admin/site-content/edit-mode", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: false }),
  }).catch(() => null);
  window.location.assign(dest);
}
