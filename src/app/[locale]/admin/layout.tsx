import type { Metadata } from "next";
import AdminShell from "./admin-shell";
import { isDraftModeCookieOn } from "@/lib/site-content/server";

// El panel no se indexa; la verificación de sesión vive en AdminShell (cliente)
export const metadata: Metadata = {
  title: "Panel de administración | Oro Nacional",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Con la cookie de «Editar en la página», el panel muestra «Salir de la
  // edición» (aunque la sesión firmada ya haya vencido, para poder borrarla).
  // Solo cambia un botón: los borradores exigen la sesión firmada.
  const editing = await isDraftModeCookieOn();
  return <AdminShell editing={editing}>{children}</AdminShell>;
}
